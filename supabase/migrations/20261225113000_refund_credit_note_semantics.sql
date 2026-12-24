-- Credit-note semantics after 20261225101000: refunds reduce invoice receivable and
-- cash receipt by the same amount. Preserve original SALE and separate REFUND journal.
-- No historical record rewrite. The prior Phase A guards remain in both definitions.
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
  if p_amount > greatest(v_total - v_paid,0) then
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
  if v_paid >= v_total then
    update public.orders set status = 'PAID', updated_at = now() where id = p_order_id;
  elsif v_paid-v_refunded>0 then
    update public.orders set status='PARTIALLY_PAID',updated_at=now() where id=p_order_id;
  else
    update public.orders set status='CONFIRMED',updated_at=now() where id=p_order_id;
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
  if p_amount > least(v_total_paid,v_order_total) - v_already_refunded then
    raise exception 'Refund exceeds the remaining received and original invoice amount';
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
    when v_total_paid>=v_order_total and v_order_total>0 then 'PAID'
    when v_total_paid-v_already_refunded-p_amount>0 then 'PARTIALLY_PAID' else 'CONFIRMED' end,updated_at=now()
  where id=p_order_id;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CREATE_REFUND','FINANCE',v_refund_id,jsonb_build_object('order_id',p_order_id,'amount',p_amount));
  return v_refund_id;
end;
$$;



notify pgrst,'reload schema';
