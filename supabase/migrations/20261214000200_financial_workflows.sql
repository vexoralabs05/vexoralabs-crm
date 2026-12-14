-- VEXORA LABS CRM: transactional financial workflows
-- Use these SECURITY DEFINER RPCs for financial writes so the business rows and
-- append-only financial journal are committed atomically.

create or replace function public.create_order_with_items(
  p_order_number text,
  p_customer_id uuid,
  p_items jsonb,
  p_discount_amount numeric default 0,
  p_payment_amount numeric default 0,
  p_payment_method text default 'OTHER',
  p_payment_reference text default null,
  p_order_date date default current_date
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_subtotal numeric(14,2);
  v_total numeric(14,2);
  v_order_id uuid;
  v_payment_id uuid;
  v_item_count integer;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then
    raise exception 'Active CRM profile required' using errcode = '42501';
  end if;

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
    x.unit_cost,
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
$$;

create or replace function public.record_order_payment(
  p_order_id uuid,
  p_amount numeric,
  p_payment_method text default 'OTHER',
  p_reference text default null,
  p_payment_date date default current_date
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
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then raise exception 'Active CRM profile required' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment must be greater than zero'; end if;

  select total_amount into v_total from public.orders
  where id = p_order_id and status <> 'CANCELLED' for update;
  if not found then raise exception 'Order not found or cancelled'; end if;

  select coalesce(sum(amount),0) into v_paid from public.payments
  where order_id = p_order_id and status = 'RECEIVED';
  select coalesce(sum(amount),0) into v_refunded from public.refunds
  where order_id = p_order_id and status = 'COMPLETED';
  if p_amount > greatest(v_total - v_paid + v_refunded,0) then
    raise exception 'Payment exceeds outstanding balance';
  end if;

  insert into public.payments(order_id,amount,currency_code,payment_date,payment_method,reference,status,received_by)
  values(p_order_id,p_amount,'LKR',coalesce(p_payment_date,current_date),coalesce(p_payment_method,'OTHER'),p_reference,'RECEIVED',v_actor)
  returning id into v_payment_id;

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('PAYMENT_RECEIVED:' || v_payment_id::text,'PAYMENT_RECEIVED','IN',p_amount,'LKR',
    coalesce(p_payment_date,current_date),'payments',v_payment_id,'Payment received for order ' || p_order_id::text,v_actor);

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

create or replace function public.create_expense(
  p_expense_number text,
  p_category text,
  p_division text,
  p_description text,
  p_amount numeric,
  p_expense_date date default current_date,
  p_vendor text default null,
  p_payment_method text default 'OTHER',
  p_is_paid boolean default true,
  p_reference text default null,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_expense_id uuid;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then raise exception 'Active CRM profile required' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Expense must be greater than zero'; end if;

  insert into public.expenses(
    expense_number,expense_date,category,division,description,vendor,payment_method,
    amount,currency_code,payment_status,reference,notes,created_by
  ) values(
    trim(p_expense_number),coalesce(p_expense_date,current_date),p_category,p_division,
    trim(p_description),p_vendor,coalesce(p_payment_method,'OTHER'),p_amount,'LKR',
    case when p_is_paid then 'PAID' else 'UNPAID' end,p_reference,p_notes,v_actor
  ) returning id into v_expense_id;

  -- Accrual event is used for profit reporting; paid event is used for cash movement.
  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('EXPENSE_ACCRUED:' || v_expense_id::text,'EXPENSE_ACCRUED','OUT',p_amount,'LKR',
    coalesce(p_expense_date,current_date),'expenses',v_expense_id,trim(p_description),v_actor);

  if p_is_paid then
    insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
    values('EXPENSE_PAID:' || v_expense_id::text,'EXPENSE_PAID','OUT',p_amount,'LKR',
      coalesce(p_expense_date,current_date),'expenses',v_expense_id,trim(p_description),v_actor);
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CREATE','EXPENSES',v_expense_id,jsonb_build_object('amount',p_amount,'paid',p_is_paid));
  return v_expense_id;
end;
$$;

create or replace function public.mark_expense_paid(
  p_expense_id uuid,
  p_payment_method text default 'OTHER',
  p_reference text default null,
  p_payment_date date default current_date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_expense public.expenses%rowtype;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then raise exception 'Active CRM profile required' using errcode = '42501'; end if;

  select * into v_expense from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'Expense not found'; end if;
  if v_expense.payment_status = 'PAID' then raise exception 'Expense is already paid'; end if;
  if v_expense.payment_status = 'VOIDED' then raise exception 'Voided expense cannot be paid'; end if;

  update public.expenses set payment_status = 'PAID', payment_method = coalesce(p_payment_method,'OTHER'),
    reference = coalesce(p_reference,reference), updated_at = now()
  where id = p_expense_id;

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('EXPENSE_PAID:' || p_expense_id::text,'EXPENSE_PAID','OUT',v_expense.amount,'LKR',
    coalesce(p_payment_date,current_date),'expenses',p_expense_id,v_expense.description,v_actor);

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'MARK_PAID','EXPENSES',p_expense_id,jsonb_build_object('amount',v_expense.amount));
end;
$$;

create or replace function public.create_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default null,
  p_payment_id uuid default null,
  p_refund_date date default current_date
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
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.is_active = true
  ) then raise exception 'Active CRM profile required' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Refund must be greater than zero'; end if;

  select total_amount into v_order_total from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select coalesce(sum(amount),0) into v_total_paid from public.payments
    where order_id = p_order_id and status = 'RECEIVED';
  select coalesce(sum(amount),0) into v_already_refunded from public.refunds
    where order_id = p_order_id and status = 'COMPLETED';
  if p_amount > v_total_paid - v_already_refunded then
    raise exception 'Refund exceeds received payments less previous refunds';
  end if;

  insert into public.refunds(order_id,payment_id,amount,refund_date,reason,status,processed_by)
  values(p_order_id,p_payment_id,p_amount,coalesce(p_refund_date,current_date),p_reason,'COMPLETED',v_actor)
  returning id into v_refund_id;

  insert into public.financial_transactions(event_key,event_type,direction,amount,currency_code,occurred_on,source_table,source_id,description,actor_id)
  values('REFUND:' || v_refund_id::text,'REFUND','OUT',p_amount,'LKR',
    coalesce(p_refund_date,current_date),'refunds',v_refund_id,coalesce(p_reason,'Customer refund'),v_actor);

  if v_already_refunded + p_amount >= v_order_total then
    update public.orders set status = 'REFUNDED', updated_at = now() where id = p_order_id;
  end if;

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(v_actor,'CREATE_REFUND','FINANCE',v_refund_id,jsonb_build_object('order_id',p_order_id,'amount',p_amount));
  return v_refund_id;
end;
$$;

-- Financial rows are read-only to browser clients. Mutations must use the atomic RPCs.
revoke insert, update, delete on public.orders, public.order_items, public.payments,
  public.refunds, public.expenses, public.financial_transactions from authenticated;
grant select on public.orders, public.order_items, public.payments, public.refunds,
  public.expenses, public.financial_transactions to authenticated;

revoke all on function public.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) from public, anon;
revoke all on function public.record_order_payment(uuid,numeric,text,text,date) from public, anon;
revoke all on function public.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) from public, anon;
revoke all on function public.mark_expense_paid(uuid,text,text,date) from public, anon;
revoke all on function public.create_refund(uuid,numeric,text,uuid,date) from public, anon;
grant execute on function public.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) to authenticated;
grant execute on function public.record_order_payment(uuid,numeric,text,text,date) to authenticated;
grant execute on function public.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) to authenticated;
grant execute on function public.mark_expense_paid(uuid,text,text,date) to authenticated;
grant execute on function public.create_refund(uuid,numeric,text,uuid,date) to authenticated;
