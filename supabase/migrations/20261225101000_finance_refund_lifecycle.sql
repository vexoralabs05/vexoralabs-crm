-- Phase B: retain booked sale and refund history. Requires Phase A finance ACL guard first.
-- No existing orders, receipts, refunds or financial journal rows are rewritten.
create or replace function private.record_order_payment(
  p_order_id uuid,
  p_amount numeric,
  p_payment_method text default 'OTHER',
  p_reference text default null,
  p_payment_date date default (now() at time zone 'Asia/Colombo')::date
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14,2);
  v_paid numeric(14,2);
  v_refunded numeric(14,2);
  v_payment_id uuid;
  v_date date:=coalesce(p_payment_date,(now() at time zone 'Asia/Colombo')::date);
begin
  if v_actor is null or not private.has_admin_permission('finance','create') then raise exception 'Finance create permission required' using errcode='42501'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Payment must be positive with at most two decimal places';end if;
  if not isfinite(v_date) or v_date>(now() at time zone 'Asia/Colombo')::date then raise exception 'Enter an actual receipt date no later than today';end if;

  select total_amount into v_total from public.orders
  where id = p_order_id and status not in ('CANCELLED','REFUNDED','DRAFT','VOIDED') for update;
  if not found then raise exception 'Order cannot receive another payment'; end if;

  select coalesce(sum(amount),0) into v_paid from public.payments
  where order_id = p_order_id and status = 'RECEIVED';
  select coalesce(sum(amount),0) into v_refunded from public.refunds
  where order_id = p_order_id and status = 'COMPLETED';
  if p_amount > greatest(v_total - v_paid + v_refunded,0) then
    raise exception 'Payment exceeds outstanding balance';
  end if;

  insert into public.payments(order_id,amount,currency_code,payment_date,payment_method,reference,status,received_by)
  values(p_order_id,p_amount,'LKR',v_date,coalesce(p_payment_method,'OTHER'),p_reference,'RECEIVED',v_actor)
  returning id into v_payment_id;

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('PAYMENT_RECEIVED:' || v_payment_id::text,'PAYMENT_RECEIVED','IN',p_amount,'LKR',
    v_date,'payments',v_payment_id,'Payment received for order ' || p_order_id::text,v_actor);

  select coalesce(sum(amount),0) into v_paid from public.payments
  where order_id = p_order_id and status = 'RECEIVED';
  if v_paid - v_refunded >= v_total then
    update public.orders set status = 'PAID', updated_at = now() where id = p_order_id;
  else
    update public.orders set status = 'PARTIALLY_PAID', updated_at = now() where id = p_order_id;
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'PAYMENT_RECEIVED','FINANCE',v_payment_id,jsonb_build_object('order_id',p_order_id,'amount',p_amount));
  return v_payment_id;
end;
$$;


create or replace function private.create_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default null,
  p_payment_id uuid default null,
  p_refund_date date default (now() at time zone 'Asia/Colombo')::date
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_total_paid numeric(14,2);
  v_already_refunded numeric(14,2);
  v_refund_id uuid;
  v_order_total numeric(14,2);
  v_status text; v_date date:=coalesce(p_refund_date,(now() at time zone 'Asia/Colombo')::date);
  v_payment public.payments%rowtype; v_linked_refunds numeric(14,2); v_first_payment date;
begin
  if v_actor is null or not private.has_admin_permission('finance','create') then raise exception 'Finance create permission required' using errcode='42501'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount <= 0 or p_amount<>round(p_amount,2) then raise exception 'Refund must be a positive amount with at most two decimal places'; end if;
  if not isfinite(v_date) or v_date>(now() at time zone 'Asia/Colombo')::date then raise exception 'Enter an actual refund date no later than today';end if;

  select total_amount,status into v_order_total,v_status from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_status in ('CANCELLED','REFUNDED','DRAFT','VOIDED') then raise exception 'This order is not eligible for another refund';end if;
  select coalesce(sum(amount),0),min(payment_date) into v_total_paid,v_first_payment from public.payments
    where order_id = p_order_id and status = 'RECEIVED';
  select coalesce(sum(amount),0) into v_already_refunded from public.refunds
    where order_id = p_order_id and status = 'COMPLETED';
  if p_amount > v_total_paid - v_already_refunded then
    raise exception 'Refund exceeds received payments less previous refunds';
  end if;

  if v_first_payment is null or v_date<v_first_payment then raise exception 'Refund date cannot precede recorded receipts';end if;
  if p_payment_id is not null then
    select * into v_payment from public.payments where id=p_payment_id and order_id=p_order_id and status='RECEIVED' for update;
    if not found then raise exception 'Refund payment must be a received payment belonging to this order';end if;
    if v_date<v_payment.payment_date then raise exception 'Refund date cannot precede its linked payment';end if;
    select coalesce(sum(amount),0) into v_linked_refunds from public.refunds where payment_id=p_payment_id and status='COMPLETED';
    if p_amount>v_payment.amount-v_linked_refunds then raise exception 'Refund exceeds remaining amount of the linked payment';end if;
  end if;
  insert into public.refunds(order_id,payment_id,amount,refund_date,reason,status,processed_by)
  values(p_order_id,p_payment_id,p_amount,v_date,p_reason,'COMPLETED',v_actor)
  returning id into v_refund_id;

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('REFUND:' || v_refund_id::text,'REFUND','OUT',p_amount,'LKR',
    v_date,'refunds',v_refund_id,coalesce(p_reason,'Customer refund'),v_actor);

  update public.orders set status=case when v_already_refunded+p_amount>=v_order_total then 'REFUNDED'
    when v_total_paid-v_already_refunded-p_amount>=v_order_total and v_order_total>0 then 'PAID'
    when v_total_paid-v_already_refunded-p_amount>0 then 'PARTIALLY_PAID' else 'CONFIRMED' end,updated_at=now()
  where id=p_order_id;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CREATE_REFUND','FINANCE',v_refund_id,jsonb_build_object('order_id',p_order_id,'amount',p_amount));
  return v_refund_id;
end;
$$;


create or replace function private.cancel_order(p_order_id uuid,p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid:=auth.uid();
  v_order public.orders%rowtype;
begin
  if v_actor is null or not private.is_vexora_ceo() then
    raise exception 'Super Admin access required' using errcode='42501';
  end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Sale not found'; end if;
  if v_order.status in ('CANCELLED','REFUNDED') then raise exception 'Sale is already closed'; end if;
  if exists(select 1 from public.payments where order_id=p_order_id and status='RECEIVED') or exists(select 1 from public.refunds where order_id=p_order_id and status='COMPLETED') then
    raise exception 'A paid or refunded sale cannot be voided. Record the actual refund instead; do not remove booked history.';
  end if;
  if exists(select 1 from public.order_items oi join public.subscriptions s on s.order_item_id=oi.id where oi.order_id=p_order_id) then
    raise exception 'This sale has a linked VPN subscription. Cancel/manage the subscription before cancelling the sale.';
  end if;
  update public.orders set status='CANCELLED',notes=concat_ws(E'\n',nullif(notes,''),case when nullif(trim(p_reason),'') is not null then 'Cancellation reason: '||trim(p_reason) end),updated_at=now()
  where id=p_order_id;
  delete from public.financial_transactions where event_key='SALE:'||p_order_id::text;
  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CANCEL','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,'reason',p_reason,'total_amount',v_order.total_amount));
end;
$$;


create or replace function private.edit_order_with_items(
 p_order_id uuid,p_customer_id uuid,p_order_date date,p_items jsonb,
 p_discount_amount numeric default 0,p_due_date date default null,p_notes text default null,
 p_payment_amount numeric default 0,p_payment_method text default 'OTHER',
 p_payment_reference text default null,p_payment_date date default (now() at time zone 'Asia/Colombo')::date
) returns void language plpgsql security definer set search_path=''
as $$
declare
 v_actor uuid:=auth.uid();v_order public.orders%rowtype;
 v_subtotal numeric(14,2);v_total numeric(14,2);v_received numeric(14,2);v_refunded numeric(14,2);
 v_payment_id uuid;
 v_payment_day date:=coalesce(p_payment_date,(now() at time zone 'Asia/Colombo')::date);
begin
 if v_actor is null or not private.is_vexora_ceo() then raise exception 'Super Admin access required' using errcode='42501';end if;
 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Sale not found';end if;
 if v_order.status in ('CANCELLED','REFUNDED') then raise exception 'Closed sales cannot be edited';end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'At least one sale item is required';end if;
 if exists(select 1 from public.order_items oi join public.subscriptions s on s.order_item_id=oi.id where oi.order_id=p_order_id) then
  raise exception 'This sale has linked VPN subscriptions. Update its customer/date/notes separately or manage the subscription first.';
 end if;
 select round(sum(x.quantity*x.unit_price),2) into v_subtotal from jsonb_to_recordset(p_items) as x(item_name text,quantity numeric,unit_price numeric)
 where x.quantity>0 and x.unit_price>=0 and x.item_name is not null;
 if v_subtotal is null or coalesce(p_discount_amount,0)<0 or p_discount_amount>v_subtotal then raise exception 'Invalid sale items or discount amount';end if;
 v_total:=v_subtotal-coalesce(p_discount_amount,0);
 select coalesce(sum(amount),0) into v_received from public.payments where order_id=p_order_id and status='RECEIVED';
 select coalesce(sum(amount),0) into v_refunded from public.refunds where order_id=p_order_id and status='COMPLETED';
 if v_refunded>0 then raise exception 'Orders with recorded refunds cannot be structurally edited; record additional payments separately.';end if;
 if v_total<greatest(v_received-v_refunded,0) then raise exception 'New total cannot be less than net payments already received. Record a refund first.';end if;
 if coalesce(p_payment_amount,0)<0 or p_payment_amount>greatest(v_total-v_received+v_refunded,0) then raise exception 'Additional payment exceeds the outstanding balance';end if;

 delete from public.order_items where order_id=p_order_id;
 insert into public.order_items(order_id,product_id,price_id,item_name,sku_snapshot,division,quantity,unit_price,unit_cost,line_total)
 select p_order_id,nullif(x.product_id,'')::uuid,nullif(x.price_id,'')::uuid,x.item_name,x.sku_snapshot,
  coalesce(nullif(x.division,''),'OTHER'),x.quantity,x.unit_price,x.unit_cost,round(x.quantity*x.unit_price,2)
 from jsonb_to_recordset(p_items) as x(product_id text,price_id text,item_name text,sku_snapshot text,division text,quantity numeric,unit_price numeric,unit_cost numeric);

 if p_payment_amount>0 then
  if not isfinite(v_payment_day) or v_payment_day>(now() at time zone 'Asia/Colombo')::date then raise exception 'Enter an actual receipt date no later than today';end if;
  insert into public.payments(order_id,amount,currency_code,payment_date,payment_method,reference,status,received_by)
  values(p_order_id,p_payment_amount,'LKR',v_payment_day,coalesce(p_payment_method,'OTHER'),p_payment_reference,'RECEIVED',v_actor)
  returning id into v_payment_id;
  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('PAYMENT_RECEIVED:'||v_payment_id::text,'PAYMENT_RECEIVED','IN',p_payment_amount,'LKR',v_payment_day,
   'payments',v_payment_id,'Additional payment for order '||v_order.order_number,v_actor);
 end if;

 update public.orders set customer_id=p_customer_id,order_date=coalesce(p_order_date,current_date),subtotal=v_subtotal,
  discount_amount=coalesce(p_discount_amount,0),total_amount=v_total,due_date=p_due_date,notes=p_notes,
  status=case when v_refunded>=v_total and v_refunded>0 then 'REFUNDED'
   when v_received+coalesce(p_payment_amount,0)-v_refunded>=v_total and v_total>0 then 'PAID'
   when v_received+coalesce(p_payment_amount,0)>v_refunded then 'PARTIALLY_PAID' else 'CONFIRMED' end,
  month_key=to_char(coalesce(p_order_date,current_date),'YYYY-MM'),updated_at=now() where id=p_order_id;

 if v_total>0 then
  update public.financial_transactions set amount=v_total,occurred_on=coalesce(p_order_date,current_date),description='Updated sales revenue for order '||v_order.order_number
  where event_key='SALE:'||p_order_id::text;
  if not found then insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
   values('SALE:'||p_order_id::text,'SALE','IN',v_total,'LKR',coalesce(p_order_date,current_date),'orders',p_order_id,'Updated sales revenue for order '||v_order.order_number,v_actor);end if;
 else delete from public.financial_transactions where event_key='SALE:'||p_order_id::text;end if;
 insert into public.activity_logs(actor_id,action,module,record_id,details)
 values(v_actor,'UPDATE','SALES',p_order_id,jsonb_build_object('order_number',v_order.order_number,'old_total',v_order.total_amount,'new_total',v_total,'additional_payment',coalesce(p_payment_amount,0)));
end;$$;


-- Preserve invoker delegation and grant ACLs; omitted dates use Sri Lanka calendar.
create or replace function public.record_order_payment(
 p_order_id uuid,p_amount numeric,p_payment_method text default 'OTHER',
 p_reference text default null,p_payment_date date default (now() at time zone 'Asia/Colombo')::date
) returns uuid language sql security invoker set search_path=''
as $$ select private.record_order_payment($1,$2,$3,$4,$5); $$;
create or replace function public.create_refund(
 p_order_id uuid,p_amount numeric,p_reason text default null,
 p_payment_id uuid default null,p_refund_date date default (now() at time zone 'Asia/Colombo')::date
) returns uuid language sql security invoker set search_path=''
as $$ select private.create_refund($1,$2,$3,$4,$5); $$;
create or replace function public.edit_order_with_items(
 p_order_id uuid,p_customer_id uuid,p_order_date date,p_items jsonb,
 p_discount_amount numeric default 0,p_due_date date default null,p_notes text default null,
 p_payment_amount numeric default 0,p_payment_method text default 'OTHER',
 p_payment_reference text default null,p_payment_date date default (now() at time zone 'Asia/Colombo')::date
) returns void language sql security invoker set search_path=''
as $$ select private.edit_order_with_items($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11); $$;
notify pgrst,'reload schema';
