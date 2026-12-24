-- Additive transactional sale entry and catalog editing. No existing rows changed.
create table private.crm_sale_requests (
 request_key text primary key,
 actor_id uuid not null,
 request_digest text not null,
 order_id uuid references public.orders(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table private.crm_sale_requests enable row level security;
revoke all on private.crm_sale_requests from public,anon,authenticated,service_role;
create function private.crm_create_customer_sale(p_order_number text,p_customer_name text,p_phone text,p_email text,p_items jsonb,p_discount_amount numeric,p_payment_amount numeric,p_payment_method text,p_payment_reference text,p_order_date date,p_payment_date date)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_customer uuid; v_order uuid; v_hash text; v_existing private.crm_sale_requests%rowtype; v_paid_date date:=coalesce(p_payment_date,(now() at time zone 'Asia/Colombo')::date);
begin
 if v_actor is null or not private.has_admin_permission('sales_orders','create') or not private.has_admin_permission('customers','create') then
  raise exception 'Sales and Customers create permission required' using errcode='42501';end if;
 if nullif(btrim(p_order_number),'') is null or length(p_order_number)>100 or nullif(btrim(p_customer_name),'') is null or length(p_customer_name)>200 or length(coalesce(p_phone,''))>100 or length(coalesce(p_email,''))>320 then raise exception 'Invalid customer or order details';end if;
 if coalesce(p_payment_amount,0)>0 and v_paid_date>(now() at time zone 'Asia/Colombo')::date then raise exception 'Payment date cannot be in the future';end if;
 v_hash:=encode(sha256(convert_to(jsonb_build_array(btrim(p_customer_name),nullif(btrim(p_phone),''),nullif(btrim(p_email),''),p_items,p_discount_amount,p_payment_amount,p_payment_method,p_payment_reference,p_order_date,v_paid_date)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('crm-sale-request:'||btrim(p_order_number),0));
 select * into v_existing from private.crm_sale_requests where request_key=btrim(p_order_number);
 if found then
  if v_existing.actor_id<>v_actor or v_existing.request_digest<>v_hash or v_existing.order_id is null then raise exception 'Sale request already used. Refresh sales before making another submission.' using errcode='23505';end if;
  return v_existing.order_id;
 end if;
 -- Existing differently-created order numbers fail before inserting a customer.
 if exists(select 1 from public.orders where order_number=btrim(p_order_number)) then raise exception 'Order number already exists' using errcode='23505';end if;
 insert into public.customers(customer_code,name,phone,email,created_by)
 values('CUS-'||replace(gen_random_uuid()::text,'-',''),btrim(p_customer_name),nullif(btrim(p_phone),''),nullif(btrim(p_email),''),v_actor)
 returning id into v_customer;
 -- Existing sale RPC retains the canonical payment, order, journal and audit behavior.
 v_order:=public.create_order_with_items(btrim(p_order_number),v_customer,p_items,p_discount_amount,p_payment_amount,p_payment_method,p_payment_reference,p_order_date);
 if coalesce(p_payment_amount,0)>0 then
  update public.payments set payment_date=v_paid_date where order_id=v_order and status='RECEIVED';
  update public.financial_transactions f set occurred_on=v_paid_date where f.event_type='PAYMENT_RECEIVED' and f.source_table='payments' and f.source_id in(select id from public.payments where order_id=v_order and status='RECEIVED');
 end if;
 insert into private.crm_sale_requests(request_key,actor_id,request_digest,order_id) values(btrim(p_order_number),v_actor,v_hash,v_order);
 return v_order;
end $$;
create function public.crm_create_customer_sale(p_order_number text,p_customer_name text,p_phone text,p_email text,p_items jsonb,p_discount_amount numeric,p_payment_amount numeric,p_payment_method text,p_payment_reference text,p_order_date date,p_payment_date date)
returns uuid language sql security invoker set search_path='' as $$ select private.crm_create_customer_sale($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11); $$;
revoke all on function private.crm_create_customer_sale(text,text,text,text,jsonb,numeric,numeric,text,text,date,date),public.crm_create_customer_sale(text,text,text,text,jsonb,numeric,numeric,text,text,date,date) from public,anon,authenticated;
grant execute on function private.crm_create_customer_sale(text,text,text,text,jsonb,numeric,numeric,text,text,date,date),public.crm_create_customer_sale(text,text,text,text,jsonb,numeric,numeric,text,text,date,date) to authenticated;

-- Invoker transaction retains existing product and price grants and RLS. Existing price snapshots are immutable.
create function public.crm_save_catalog_product(p_product_id uuid,p_expected_updated_at timestamptz,p_name text,p_sku text,p_division text,p_description text,p_unit_cost numeric,p_tiers jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_old public.products%rowtype; v_tier record; v_price public.product_prices%rowtype; v_today date:=(now() at time zone 'Asia/Colombo')::date; v_actor uuid:=auth.uid();
begin
 if v_actor is null or not private.has_admin_permission('products',case when p_product_id is null then 'create' else 'update' end) then raise exception 'Product permission required' using errcode='42501';end if;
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
   update public.product_prices set is_active=false,effective_until=greatest(v_today,effective_from) where id=v_tier.id;
   if not found then raise exception 'Tier update not authorized' using errcode='42501';end if;
  end if;
  if coalesce(v_tier.retire,false) then
   if v_tier.id is null then raise exception 'Cannot retire a new tier';end if;
   continue;
  end if;
  if nullif(btrim(v_tier.label),'') is null or v_tier.amount is null or v_tier.amount<0 or v_tier.amount<>round(v_tier.amount,2) or (v_tier.validity_days is not null and v_tier.validity_days<=0) then raise exception 'Invalid price tier';end if;
  if upper(btrim(p_sku))='VPN-SG' and nullif(btrim(v_tier.data_allowance),'') is null then raise exception 'VPN import tiers require a data allowance';end if;
  insert into public.product_prices(product_id,price_code,label,amount,data_allowance,validity_days,effective_from,created_by)
  values(v_id,upper(btrim(p_sku))||'-'||gen_random_uuid()::text,btrim(v_tier.label),v_tier.amount,nullif(btrim(v_tier.data_allowance),''),v_tier.validity_days,v_today,v_actor);
 end loop;
 return v_id;
end $$;
revoke all on function public.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb) from public,anon,authenticated;
grant execute on function public.crm_save_catalog_product(uuid,timestamptz,text,text,text,text,numeric,jsonb) to authenticated;
notify pgrst,'reload schema';
