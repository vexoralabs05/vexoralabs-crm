-- Catalog mutations use guarded atomic RPCs. No historical business rows are modified.
create function private.crm_save_catalog_product(p_product_id uuid,p_expected_updated_at timestamptz,p_name text,p_sku text,p_division text,p_description text,p_unit_cost numeric,p_tiers jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_old public.products%rowtype; v_tier record; v_price public.product_prices%rowtype; v_today date:=(now() at time zone 'Asia/Colombo')::date; v_actor uuid:=auth.uid();
begin
 if v_actor is null or not private.has_admin_permission('products',case when p_product_id is null then 'create' else 'update' end) then raise exception 'Product permission required' using errcode='42501';end if;
 if not (private.has_admin_permission('products','view') or private.has_admin_permission('sales_orders','view') or private.has_admin_permission('vpn_subscriptions','view')) then raise exception 'Product view permission required' using errcode='42501';end if;
 if nullif(btrim(p_name),'') is null or nullif(btrim(p_sku),'') is null or length(p_name)>200 or length(p_sku)>100 or p_division not in ('VPN','DIGITAL','CLOTHING','OTHER') or (p_unit_cost is not null and (p_unit_cost<0 or p_unit_cost<>round(p_unit_cost,2))) then raise exception 'Invalid product details';end if;
 if jsonb_typeof(p_tiers) is distinct from 'array' or jsonb_array_length(p_tiers)>100 then raise exception 'Invalid catalog tiers';end if;
 if p_product_id is null then
  insert into public.products(name,sku,division,description,unit_cost,created_by) values(btrim(p_name),upper(btrim(p_sku)),p_division,nullif(btrim(p_description),''),p_unit_cost,v_actor) returning id into v_id;
 else
  select * into v_old from public.products where id=p_product_id for update;
  if not found or p_expected_updated_at is distinct from v_old.updated_at then raise exception 'Product changed. Reload before editing.' using errcode='40001';end if;
  if v_old.sku='VPN-SG' and (upper(btrim(p_sku))<>'VPN-SG' or p_division<>'VPN') then raise exception 'The VPN importer requires the VPN-SG SKU and VPN division';end if;
  update public.products set name=btrim(p_name),sku=upper(btrim(p_sku)),division=p_division,description=nullif(btrim(p_description),''),unit_cost=p_unit_cost,updated_at=clock_timestamp() where id=p_product_id returning id into v_id;
  if v_id is null then raise exception 'Product update not authorized' using errcode='42501';end if;
 end if;
 for v_tier in select * from jsonb_to_recordset(p_tiers) as x(id uuid,label text,amount numeric,data_allowance text,validity_days integer,retire boolean)
 loop
  if v_tier.id is not null then
   select * into v_price from public.product_prices where id=v_tier.id and product_id=v_id and is_active for update;
   if not found then raise exception 'A tier changed. Reload before editing.' using errcode='40001';end if;
   if not coalesce(v_tier.retire,false) and v_price.label=btrim(v_tier.label) and v_price.amount=v_tier.amount and v_price.data_allowance is not distinct from nullif(btrim(v_tier.data_allowance),'') and v_price.validity_days is not distinct from v_tier.validity_days then continue;end if;
   if not private.has_admin_permission('products','update') then raise exception 'Product update permission required' using errcode='42501';end if;
   update public.product_prices set is_active=false,effective_until=greatest(v_today,effective_from) where id=v_tier.id;
   if not found then raise exception 'Tier update not authorized' using errcode='42501';end if;
  end if;
  if coalesce(v_tier.retire,false) then
   if v_tier.id is null then raise exception 'Cannot retire a new tier';end if;
   continue;
  end if;
  if nullif(btrim(v_tier.label),'') is null or v_tier.amount is null or v_tier.amount<0 or v_tier.amount<>round(v_tier.amount,2) or (v_tier.validity_days is not null and v_tier.validity_days<=0) then raise exception 'Invalid price tier';end if;
  if upper(btrim(p_sku))='VPN-SG' and nullif(btrim(v_tier.data_allowance),'') is null then raise exception 'VPN import tiers require a data allowance';end if;
  if not private.has_admin_permission('products','create') then raise exception 'Product create permission required to version or add price tiers' using errcode='42501';end if;
  insert into public.product_prices(product_id,price_code,label,amount,data_allowance,validity_days,effective_from,created_by)
  values(v_id,upper(btrim(p_sku))||'-'||gen_random_uuid()::text,btrim(v_tier.label),v_tier.amount,nullif(btrim(v_tier.data_allowance),''),v_tier.validity_days,v_today,v_actor);
 end loop;
 return v_id;
end $$;

create or replace function public.crm_save_catalog_product(p_product_id uuid,p_expected_updated_at timestamptz,p_name text,p_sku text,p_division text,p_description text,p_unit_cost numeric,p_tiers jsonb)
returns uuid language sql security invoker set search_path='' as $$ select private.crm_save_catalog_product($1,$2,$3,$4,$5,$6,$7,$8); $$;
create function private.crm_set_product_status(p_product_id uuid,p_expected_updated_at timestamptz,p_is_active boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_product public.products%rowtype;
begin
 if auth.uid() is null or not private.has_admin_permission('products','update') or not private.has_admin_permission('products','view') then raise exception 'Product view and update permission required' using errcode='42501';end if;
 if p_is_active is null then raise exception 'Product status required';end if;
 select * into v_product from public.products where id=p_product_id for update;
 if not found or p_expected_updated_at is distinct from v_product.updated_at then raise exception 'Product changed. Reload before editing.' using errcode='40001';end if;
 if v_product.is_active is distinct from p_is_active then
  update public.products set is_active=p_is_active,updated_at=clock_timestamp() where id=p_product_id;
 end if;
 return p_product_id;
end $$;
create function public.crm_set_product_status(p_product_id uuid,p_expected_updated_at timestamptz,p_is_active boolean)
returns uuid language sql security invoker set search_path='' as $$ select private.crm_set_product_status($1,$2,$3); $$;
revoke all on function private.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb),public.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb),private.crm_set_product_status(uuid,timestamptz,boolean),public.crm_set_product_status(uuid,timestamptz,boolean) from public,anon,authenticated;
grant execute on function private.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb),public.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb),private.crm_set_product_status(uuid,timestamptz,boolean),public.crm_set_product_status(uuid,timestamptz,boolean) to authenticated;
revoke insert,update,delete,truncate,references,trigger on public.products,public.product_prices from public,anon,authenticated;
-- No per-column grants may preserve alternate client mutation authority.
do $$ declare r record;begin
 for r in select table_name,column_name,privilege_type,grantee from information_schema.column_privileges where table_schema='public' and table_name in ('products','product_prices') and privilege_type in ('INSERT','UPDATE','REFERENCES') and grantee in ('PUBLIC','anon','authenticated')
 loop execute format('revoke %s (%I) on public.%I from %s',r.privilege_type,r.column_name,r.table_name,case when r.grantee='PUBLIC' then 'PUBLIC' else quote_ident(r.grantee) end);end loop;
end $$;

-- Both new and old provider import entrypoints use the one surcharge-aware implementation.
CREATE OR REPLACE FUNCTION private.import_vpn_sale_with_ip(p_provider_order_id text, p_customer_name text, p_package_name text, p_connection_type text, p_data_allowance text, p_expiry_date date, p_usage_url text, p_raw_text text, p_payment_received boolean DEFAULT false, p_payment_method text DEFAULT 'OTHER'::text, p_lk_ip boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_business_date date := (now() at time zone 'Asia/Colombo')::date;
  v_lk_ip boolean := coalesce(p_lk_ip,false) or coalesce(p_package_name,'') ~* '(^|[^[:alnum:]])sri[[:space:]]+lanka(n)?[[:space:]]+ip([^[:alnum:]]|$)' or coalesce(p_raw_text,'') ~* '(?n)^Package:[^\r\n]*sri[[:blank:]]+lanka(n)?[[:blank:]]+ip([^[:alnum:]]|$)';
  v_base_price numeric(14,2);
  v_ip_fee numeric(14,2) := case when v_lk_ip then 150 else 0 end;
begin
  if not private.has_admin_permission('vpn_subscriptions','create') then raise exception 'VPN Subscriptions create permission required' using errcode='42501';end if;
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
    and regexp_replace(
          regexp_replace(lower(trim(coalesce(pp.data_allowance,''))), '\s*gb\s*$', '', 'i'),
          '\s+', '', 'g'
        ) = regexp_replace(
          regexp_replace(lower(trim(coalesce(p_data_allowance,''))), '\s*gb\s*$', '', 'i'),
          '\s+', '', 'g'
        )
    and pp.effective_from <= v_business_date
    and (pp.effective_until is null or pp.effective_until >= v_business_date)
  order by pp.effective_from desc,pp.id
  limit 1;

  if v_product_id is null then
    raise exception 'No active VPN price matches data allowance %. Configure the package price first.', trim(p_data_allowance);
  end if;

  if exists(select 1 from public.product_prices q join public.product_prices selected on selected.id=v_price_id where q.product_id=v_product_id and q.id<>v_price_id and q.is_active and q.effective_from=selected.effective_from and (q.effective_until is null or q.effective_until>=v_business_date) and regexp_replace(regexp_replace(lower(trim(coalesce(q.data_allowance,''))), '\s*gb\s*$', '', 'i'),'\s+','','g')=regexp_replace(regexp_replace(lower(trim(coalesce(p_data_allowance,''))), '\s*gb\s*$', '', 'i'),'\s+','','g')) then raise exception 'Multiple active VPN prices match the same allowance and effective date. Resolve catalog tiers before importing.';end if;
  v_base_price:=v_price;
  v_price:=v_base_price+v_ip_fee;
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
    trim(p_provider_order_id),v_customer_id,v_business_date,
    case when coalesce(p_payment_received,false) then 'PAID' else 'CONFIRMED' end,
    v_price,0,v_price,'LKR',v_actor,'Imported from VPN provider panel'||case when v_lk_ip then ' · Sri Lankan IP add-on LKR 150' else '' end
  ) returning id into v_order_id;

  insert into public.order_items(
    order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,unit_cost,line_total
  ) values(
    v_order_id,v_product_id,v_price_id,v_product_name || ' · ' || trim(p_data_allowance)||case when v_lk_ip then ' [LK IP Included]' else '' end,
    v_sku,v_division,1,v_price,v_unit_cost,v_price
  ) returning id into v_order_item_id;

  insert into public.subscriptions(
    customer_id,order_item_id,provider_order_id,plan_name,connection_type,data_allowance,
    internet_package,start_date,expiry_date,selling_price,status,usage_url,raw_import_text,
    parser_version,created_by,notes
  ) values(
    v_customer_id,v_order_item_id,trim(p_provider_order_id),trim(p_package_name),
    nullif(trim(coalesce(p_connection_type,'')),''),trim(p_data_allowance),
    trim(p_package_name),v_business_date,v_expiry,v_price,
    case when v_expiry < v_business_date then 'EXPIRED' else 'ACTIVE' end,
    trim(p_usage_url),p_raw_text,'v1',v_actor,case when v_lk_ip then 'Sri Lankan IP add-on · LKR 150' else null end
  ) returning id into v_subscription_id;

  insert into public.vpn_imports(provider_order_id,raw_text,parsed_payload,parser_version,status,subscription_id,imported_by)
  values(
    trim(p_provider_order_id),coalesce(p_raw_text,''),
    jsonb_build_object(
      'order_id',trim(p_provider_order_id),'customer',trim(p_customer_name),
      'package',trim(p_package_name),'connection_type',p_connection_type,
      'data_allowance',trim(p_data_allowance),'expiry_date',v_expiry,'usage_url',trim(p_usage_url),'lk_ip_included',v_lk_ip,'lk_ip_surcharge',v_ip_fee,'base_price',v_base_price
    ),
    'v1','CONFIRMED',v_subscription_id,v_actor
  );

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('SALE:' || v_order_id::text,'SALE','IN',v_price,'LKR',v_business_date,'orders',v_order_id,
    'VPN sale ' || trim(p_provider_order_id),v_actor);

  if coalesce(p_payment_received,false) then
    insert into public.payments(order_id,amount,currency_code,payment_date,payment_method,status,received_by,notes)
    values(v_order_id,v_price,'LKR',v_business_date,coalesce(p_payment_method,'OTHER'),'RECEIVED',v_actor,'Payment confirmed during VPN import')
    returning id into v_payment_id;
    insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
    values('PAYMENT_RECEIVED:' || v_payment_id::text,'PAYMENT_RECEIVED','IN',v_price,'LKR',v_business_date,
      'payments',v_payment_id,'Payment received for VPN order ' || trim(p_provider_order_id),v_actor);
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'IMPORT_VPN_ORDER','VPN',v_subscription_id,jsonb_build_object(
    'provider_order_id',trim(p_provider_order_id),'data_allowance',trim(p_data_allowance),
    'amount',v_price,'base_price',v_base_price,'lk_ip_surcharge',v_ip_fee,'lk_ip_included',v_lk_ip,'payment_received',coalesce(p_payment_received,false)
  ));

  return v_subscription_id;
end;
$function$;

create or replace function private.import_vpn_sale(p_provider_order_id text,p_customer_name text,p_package_name text,p_connection_type text,p_data_allowance text,p_expiry_date date,p_usage_url text,p_raw_text text,p_payment_received boolean default false,p_payment_method text default 'OTHER')
returns uuid language sql security invoker set search_path='' as $$ select private.import_vpn_sale_with_ip($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false); $$;
create or replace function public.import_vpn_sale(p_provider_order_id text,p_customer_name text,p_package_name text,p_connection_type text,p_data_allowance text,p_expiry_date date,p_usage_url text,p_raw_text text,p_payment_received boolean default false,p_payment_method text default 'OTHER')
returns uuid language sql security invoker set search_path='' as $$ select private.import_vpn_sale_with_ip($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false); $$;
-- The old public/private names are not used by current clients. Wrapper remains for maintenance,
-- but authenticated callers have only the canonical import entrypoint.
revoke all on function private.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text),public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) from public,anon,authenticated;
notify pgrst,'reload schema';
