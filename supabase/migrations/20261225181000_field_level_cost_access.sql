-- Cost columns are internal, not part of the sales catalogue or ordinary order-line API.
-- Keep existing row policies and use explicit column grants for direct reads.
revoke select on public.products,public.order_items from public,anon,authenticated;
revoke select(unit_cost) on public.products,public.order_items from public,anon,authenticated;
grant select(id,sku,name,division,category,description,track_stock,stock_quantity,is_active,created_by,created_at,updated_at)
 on public.products to authenticated;
grant select(id,order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,line_total,created_at)
 on public.order_items to authenticated;

-- Private, narrowly scoped cost readers; no unguarded elevated views or public definer.
create or replace function private.crm_catalog_costs(p_product_ids uuid[])
returns table(id uuid,unit_cost numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.has_admin_permission('products','view') then
   raise exception 'Product management view permission required' using errcode='42501';
 end if;
 if p_product_ids is null or cardinality(p_product_ids)>500 then
   raise exception 'Supply up to 500 product IDs' using errcode='22023';
 end if;
 return query select p.id,p.unit_cost from public.products p where p.id=any(p_product_ids);
end $$;
create or replace function private.crm_order_item_costs(p_item_ids uuid[])
returns table(id uuid,unit_cost numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_vexora_ceo() then
   raise exception 'Super Admin access required for order costs' using errcode='42501';
 end if;
 if p_item_ids is null or cardinality(p_item_ids)>500 then
   raise exception 'Supply up to 500 order item IDs' using errcode='22023';
 end if;
 return query select oi.id,oi.unit_cost from public.order_items oi where oi.id=any(p_item_ids);
end $$;
create or replace function public.crm_catalog_costs(p_product_ids uuid[])
returns table(id uuid,unit_cost numeric)
language sql stable security invoker set search_path='' as $$
 select * from private.crm_catalog_costs(p_product_ids)
$$;
create or replace function public.crm_order_item_costs(p_item_ids uuid[])
returns table(id uuid,unit_cost numeric)
language sql stable security invoker set search_path='' as $$
 select * from private.crm_order_item_costs(p_item_ids)
$$;
revoke all on function private.crm_catalog_costs(uuid[]),private.crm_order_item_costs(uuid[]),public.crm_catalog_costs(uuid[]),public.crm_order_item_costs(uuid[]) from public,anon,authenticated;
grant execute on function private.crm_catalog_costs(uuid[]),private.crm_order_item_costs(uuid[]),public.crm_catalog_costs(uuid[]),public.crm_order_item_costs(uuid[]) to authenticated;

-- Create sales using the server-side product cost snapshot, never accepting a
-- staff-supplied cost. CEO-only custom noncatalog lines can explicitly specify a cost.
CREATE OR REPLACE FUNCTION private.create_order_with_items(p_order_number text, p_customer_id uuid, p_items jsonb, p_discount_amount numeric DEFAULT 0, p_payment_amount numeric DEFAULT 0, p_payment_method text DEFAULT 'OTHER'::text, p_payment_reference text DEFAULT NULL::text, p_order_date date DEFAULT CURRENT_DATE)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_subtotal numeric(14,2);
  v_total numeric(14,2);
  v_order_id uuid;
  v_payment_id uuid;
  v_item_count integer;
begin
  if v_actor is null or not private.has_admin_permission('sales_orders','create') then raise exception 'Sales & Orders create permission required' using errcode = '42501'; end if;

  if p_order_number is null or length(trim(p_order_number)) = 0 then
    raise exception 'Order number is required';
  end if;
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'Order items must be a JSON array';
  end if;
  v_item_count := jsonb_array_length(p_items);
  if v_item_count = 0 then raise exception 'At least one order item is required'; end if;
  if coalesce(p_discount_amount,0) < 0 or coalesce(p_payment_amount,0) < 0 then
    raise exception 'Discount and payment cannot be negative';
  end if;

  select round(sum(x.quantity * x.unit_price),2)
    into v_subtotal
  from jsonb_to_recordset(p_items) as x(
    item_name text, quantity numeric, unit_price numeric
  )
  where x.quantity > 0 and x.unit_price >= 0 and x.item_name is not null;

  if v_subtotal is null then raise exception 'Order items are invalid'; end if;
  if p_discount_amount > v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
  v_total := v_subtotal - coalesce(p_discount_amount,0);
  if p_payment_amount > v_total then raise exception 'Payment exceeds order total'; end if;

  insert into public.orders (
    order_number, customer_id, order_date, status, subtotal,
    discount_amount, total_amount, currency_code, created_by
  ) values (
    trim(p_order_number), p_customer_id, coalesce(p_order_date,current_date),
    case when p_payment_amount = v_total and v_total > 0 then 'PAID'
         when p_payment_amount > 0 then 'PARTIALLY_PAID'
         else 'CONFIRMED' end,
    v_subtotal, coalesce(p_discount_amount,0), v_total, 'LKR', v_actor
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, product_id, price_id, item_name, sku_snapshot, division,
    quantity, unit_price, unit_cost, line_total
  )
  select
    v_order_id,
    nullif(x.product_id,'')::uuid,
    nullif(x.price_id,'')::uuid,
    x.item_name,
    x.sku_snapshot,
    coalesce(nullif(x.division,''),'OTHER'),
    x.quantity,
    x.unit_price,
    case when nullif(x.product_id,'') is not null then
      (select p.unit_cost from public.products p where p.id=nullif(x.product_id,'')::uuid)
      when private.is_vexora_ceo() then x.unit_cost else null end,
    round(x.quantity * x.unit_price,2)
  from jsonb_to_recordset(p_items) as x(
    product_id text, price_id text, item_name text, sku_snapshot text,
    division text, quantity numeric, unit_price numeric, unit_cost numeric
  );

  if v_total > 0 then
    insert into public.financial_transactions (
      event_key,event_type,direction,amount,currency_code,occurred_on,
      source_table,source_id,description,actor_id
    ) values (
      'SALE:' || v_order_id::text,'SALE','IN',v_total,'LKR',
      coalesce(p_order_date,current_date),'orders',v_order_id,
      'Sales revenue for order ' || trim(p_order_number),v_actor
    );
  end if;

  if coalesce(p_payment_amount,0) > 0 then
    insert into public.payments (
      order_id,amount,currency_code,payment_date,payment_method,
      reference,status,received_by
    ) values (
      v_order_id,p_payment_amount,'LKR',coalesce(p_order_date,current_date),
      coalesce(p_payment_method,'OTHER'),p_payment_reference,'RECEIVED',v_actor
    ) returning id into v_payment_id;

    insert into public.financial_transactions (
      event_key,event_type,direction,amount,currency_code,occurred_on,
      source_table,source_id,description,actor_id
    ) values (
      'PAYMENT_RECEIVED:' || v_payment_id::text,'PAYMENT_RECEIVED','IN',
      p_payment_amount,'LKR',coalesce(p_order_date,current_date),
      'payments',v_payment_id,'Payment received for order ' || trim(p_order_number),v_actor
    );
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values (v_actor,'CREATE','SALES',v_order_id,jsonb_build_object(
    'order_number',trim(p_order_number),'total_amount',v_total,'payment_amount',coalesce(p_payment_amount,0)
  ));

  return v_order_id;
end;
$function$;


-- Customers may edit contact/business fields, but identity, creation metadata,
-- month and update timestamps are server-controlled. Existing legacy null creator
-- values are intentionally preserved; no backfill or record rewrite.
revoke insert,update on public.customers from public,anon,authenticated;
revoke insert(id,created_at,created_by,updated_at,month_key),update(id,created_at,created_by,updated_at,month_key)
 on public.customers from public,anon,authenticated;
grant insert(customer_code,name,customer_type,phone,email,company,internet_provider,internet_package,telegram,address,notes),
 update(customer_code,name,customer_type,phone,email,company,internet_provider,internet_package,telegram,address,notes)
 on public.customers to authenticated;
create or replace function private.crm_enforce_customer_metadata()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
   if auth.uid() is not null then
     new.id:=gen_random_uuid();
     new.created_at:=clock_timestamp();
     new.created_by:=auth.uid();
   end if;
   new.updated_at:=new.created_at;
   new.month_key:=to_char(new.created_at at time zone 'Asia/Colombo','YYYY-MM');
 else
   if new.id is distinct from old.id or new.created_at is distinct from old.created_at
      or new.created_by is distinct from old.created_by or new.month_key is distinct from old.month_key then
     raise exception 'Customer creation metadata is immutable' using errcode='42501';
   end if;
   new.updated_at:=clock_timestamp();
 end if;
 return new;
end $$;
revoke all on function private.crm_enforce_customer_metadata() from public,anon,authenticated;
create trigger aaa_crm_customer_metadata before insert or update on public.customers
 for each row execute function private.crm_enforce_customer_metadata();

notify pgrst,'reload schema';
