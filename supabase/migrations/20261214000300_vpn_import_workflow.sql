-- VEXORA LABS CRM: import VPN panel orders atomically
create or replace function public.import_vpn_sale(
  p_provider_order_id text,
  p_customer_name text,
  p_package_name text,
  p_connection_type text,
  p_data_allowance text,
  p_expiry_date date,
  p_usage_url text,
  p_raw_text text,
  p_payment_received boolean default false,
  p_payment_method text default 'OTHER'
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_customer_id uuid;
  v_product_id uuid;
  v_price_id uuid;
  v_product_name text;
  v_sku text;
  v_division text;
  v_unit_cost numeric(14,2);
  v_price numeric(14,2);
  v_order_id uuid;
  v_order_item_id uuid;
  v_subscription_id uuid;
  v_payment_id uuid;
  v_expiry date := p_expiry_date;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then raise exception 'Active CRM profile required' using errcode = '42501'; end if;

  if coalesce(trim(p_provider_order_id),'') = '' or coalesce(trim(p_customer_name),'') = ''
    or coalesce(trim(p_package_name),'') = '' or coalesce(trim(p_data_allowance),'') = ''
    or v_expiry is null or coalesce(trim(p_usage_url),'') = '' then
    raise exception 'Required VPN order fields are missing';
  end if;
  if p_usage_url !~* '^https://' then raise exception 'Usage URL must use HTTPS'; end if;
  if length(p_usage_url) > 2048 or length(coalesce(p_raw_text,'')) > 20000 then
    raise exception 'VPN import content exceeds the allowed size';
  end if;

  if exists(select 1 from public.subscriptions s where s.provider_order_id = trim(p_provider_order_id))
    or exists(select 1 from public.vpn_imports i where i.provider_order_id = trim(p_provider_order_id))
    or exists(select 1 from public.orders o where o.order_number = trim(p_provider_order_id)) then
    raise exception 'Duplicate VPN provider order ID: %', trim(p_provider_order_id) using errcode = '23505';
  end if;

  select p.id, p.name, p.sku, p.division, p.unit_cost, pp.id, pp.amount
    into v_product_id, v_product_name, v_sku, v_division, v_unit_cost, v_price_id, v_price
  from public.products p
  join public.product_prices pp on pp.product_id = p.id
  where p.sku = 'VPN-SG'
    and p.is_active = true
    and pp.is_active = true
    and lower(trim(pp.data_allowance)) = lower(trim(p_data_allowance))
    and pp.effective_from <= current_date
    and (pp.effective_until is null or pp.effective_until >= current_date)
  order by pp.effective_from desc
  limit 1;

  if v_product_id is null then
    raise exception 'No active VPN price matches data allowance %. Configure the package price first.', trim(p_data_allowance);
  end if;

  select c.id into v_customer_id from public.customers c
  where lower(trim(c.name)) = lower(trim(p_customer_name))
  order by c.created_at asc limit 1;

  if v_customer_id is null then
    insert into public.customers(customer_code,name,customer_type,created_by)
    values('CUS-' || upper(substr(gen_random_uuid()::text,1,8)),trim(p_customer_name),'INDIVIDUAL',v_actor)
    returning id into v_customer_id;
  end if;

  insert into public.orders(
    order_number,customer_id,order_date,status,subtotal,discount_amount,total_amount,currency_code,created_by,notes
  ) values(
    trim(p_provider_order_id),v_customer_id,current_date,
    case when coalesce(p_payment_received,false) then 'PAID' else 'CONFIRMED' end,
    v_price,0,v_price,'LKR',v_actor,'Imported from VPN provider panel'
  ) returning id into v_order_id;

  insert into public.order_items(
    order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,unit_cost,line_total
  ) values(
    v_order_id,v_product_id,v_price_id,v_product_name || ' · ' || trim(p_data_allowance),
    v_sku,v_division,1,v_price,v_unit_cost,v_price
  ) returning id into v_order_item_id;

  insert into public.subscriptions(
    customer_id,order_item_id,provider_order_id,plan_name,connection_type,data_allowance,
    internet_package,start_date,expiry_date,selling_price,status,usage_url,raw_import_text,
    parser_version,created_by
  ) values(
    v_customer_id,v_order_item_id,trim(p_provider_order_id),trim(p_package_name),
    nullif(trim(coalesce(p_connection_type,'')),''),trim(p_data_allowance),
    trim(p_package_name),current_date,v_expiry,v_price,
    case when v_expiry < current_date then 'EXPIRED' else 'ACTIVE' end,
    trim(p_usage_url),p_raw_text,'v1',v_actor
  ) returning id into v_subscription_id;

  insert into public.vpn_imports(provider_order_id,raw_text,parsed_payload,parser_version,status,subscription_id,imported_by)
  values(
    trim(p_provider_order_id),coalesce(p_raw_text,''),
    jsonb_build_object(
      'order_id',trim(p_provider_order_id),'customer',trim(p_customer_name),
      'package',trim(p_package_name),'connection_type',p_connection_type,
      'data_allowance',trim(p_data_allowance),'expiry_date',v_expiry,'usage_url',trim(p_usage_url)
    ),
    'v1','CONFIRMED',v_subscription_id,v_actor
  );

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('SALE:' || v_order_id::text,'SALE','IN',v_price,'LKR',current_date,'orders',v_order_id,
    'VPN sale ' || trim(p_provider_order_id),v_actor);

  if coalesce(p_payment_received,false) then
    insert into public.payments(order_id,amount,currency_code,payment_date,payment_method,status,received_by,notes)
    values(v_order_id,v_price,'LKR',current_date,coalesce(p_payment_method,'OTHER'),'RECEIVED',v_actor,'Payment confirmed during VPN import')
    returning id into v_payment_id;
    insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
    values('PAYMENT_RECEIVED:' || v_payment_id::text,'PAYMENT_RECEIVED','IN',v_price,'LKR',current_date,
      'payments',v_payment_id,'Payment received for VPN order ' || trim(p_provider_order_id),v_actor);
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'IMPORT_VPN_ORDER','VPN',v_subscription_id,jsonb_build_object(
    'provider_order_id',trim(p_provider_order_id),'data_allowance',trim(p_data_allowance),
    'amount',v_price,'payment_received',coalesce(p_payment_received,false)
  ));

  return v_subscription_id;
end;
$$;

revoke all on function public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) from public, anon;
grant execute on function public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) to authenticated;
revoke insert, update, delete on public.subscriptions, public.vpn_imports from authenticated;
grant select on public.subscriptions, public.vpn_imports to authenticated;
