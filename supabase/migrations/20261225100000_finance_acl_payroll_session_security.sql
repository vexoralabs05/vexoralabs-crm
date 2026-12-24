-- Phase A: DB authorization, payroll isolation, and live session enforcement.
-- Existing business records and protected Super Admin memberships are unchanged.
-- All hosted Supabase user JWTs carry session_id; validate it against auth.sessions.
create or replace function private.crm_session_active() returns boolean
language sql stable security definer set search_path=''
as $$
 select exists (
   select 1 from auth.sessions s join auth.users u on u.id=s.user_id
   where s.user_id=(select auth.uid())
     and s.id=case when (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       then (auth.jwt()->>'session_id')::uuid else null end
     and u.email_confirmed_at is not null
     and (s.not_after is null or s.not_after>now())
     and (u.banned_until is null or u.banned_until<=now())
 );
$$;
revoke all on function private.crm_session_active() from public,anon,authenticated;
grant execute on function private.crm_session_active() to authenticated;

create or replace function private.is_vexora_ceo() returns boolean
language sql stable security definer set search_path=''
as $$
 select (select private.crm_session_active()) and exists (
   select 1 from private.protected_super_admins a join public.profiles p on p.id=a.user_id
   where a.user_id=(select auth.uid()) and p.is_active and p.role='CEO'
 );
$$;

create or replace function private.has_admin_permission(p_module text,p_action text default 'view')
returns boolean language sql stable security definer set search_path=''
as $$
 select case
   when not private.crm_session_active() then false
   when private.is_vexora_ceo() then true
   else exists (
     select 1 from public.profiles p join public.admin_permissions ap on ap.user_id=p.id
     where p.id=(select auth.uid()) and p.role='ADMIN' and p.is_active
       and (ap.permissions -> p_module -> p_action)='true'::jsonb
   )
 end;
$$;

-- Existing recipient/roster membership check is deliberately session-independent.
-- Only the calling actor must have a valid live session.
create or replace function private.crm_chat_allowed() returns boolean
language sql stable security definer set search_path=''
as $$ select private.crm_session_active() and private.crm_chat_active(auth.uid()); $$;
create or replace function private.crm_chat_assert_active() returns void
language plpgsql stable security definer set search_path=''
as $$ begin
 if not private.crm_chat_allowed() then raise exception using errcode='42501',message='Chat is restricted to active CRM team members';end if;
end $$;

alter policy profiles_read_self on public.profiles
using ((id=(select auth.uid())) and is_active and (select private.crm_session_active()));

-- Payroll rows are CEO-only even for staff delegated normal expenses/finance view.
-- Prefix is reserved case-insensitively. Also protect explicitly labeled staff salary rows.
create or replace function private.crm_payroll_label(p_number text,p_description text) returns boolean
language sql immutable security invoker set search_path=''
as $$ select upper(btrim(coalesce(p_number,''))) like 'PAYROLL-%'
      or lower(btrim(coalesce(p_description,''))) like 'staff salary%'; $$;
revoke all on function private.crm_payroll_label(text,text) from public,anon,authenticated;
grant execute on function private.crm_payroll_label(text,text) to authenticated;

create or replace function private.crm_is_payroll_expense(p_expense_id uuid) returns boolean
language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.expenses e where e.id=p_expense_id and private.crm_payroll_label(e.expense_number,e.description));
$$;
revoke all on function private.crm_is_payroll_expense(uuid) from public,anon,authenticated;
grant execute on function private.crm_is_payroll_expense(uuid) to authenticated;

alter policy expenses_admin_select on public.expenses
using (private.has_admin_permission('expenses','view') and
   (private.is_vexora_ceo() or not private.crm_payroll_label(expense_number,description)));
alter policy expenses_admin_insert on public.expenses
with check (private.has_admin_permission('expenses','create') and
   (private.is_vexora_ceo() or not private.crm_payroll_label(expense_number,description)));
alter policy expenses_admin_update on public.expenses
using (private.has_admin_permission('expenses','update') and
   (private.is_vexora_ceo() or not private.crm_payroll_label(expense_number,description)))
with check (private.has_admin_permission('expenses','update') and
   (private.is_vexora_ceo() or not private.crm_payroll_label(expense_number,description)));
alter policy expenses_admin_delete on public.expenses
using (private.has_admin_permission('expenses','delete') and
   (private.is_vexora_ceo() or not private.crm_payroll_label(expense_number,description)));
alter policy financial_transactions_admin_select on public.financial_transactions
using (private.has_admin_permission('finance','view') and
   (private.is_vexora_ceo() or
      not (source_table='expenses' and (private.crm_is_payroll_expense(source_id)
       or private.crm_payroll_label('',description)))));

-- Prevent callers from bypassing public wrappers by enforcing permission in each
-- legacy SECURITY DEFINER implementation. Wrapper signatures and prior functionality remain.

CREATE OR REPLACE FUNCTION private.create_expense(p_expense_number text, p_category text, p_division text, p_description text, p_amount numeric, p_expense_date date DEFAULT CURRENT_DATE, p_vendor text DEFAULT NULL::text, p_payment_method text DEFAULT 'OTHER'::text, p_is_paid boolean DEFAULT true, p_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_expense_id uuid;
begin
  if v_actor is null or not private.has_admin_permission('expenses','create') then raise exception 'Expense create permission required' using errcode = '42501'; end if;
  if private.crm_payroll_label(p_expense_number,p_description) and not private.is_vexora_ceo() then raise exception 'Payroll is restricted to Super Admins' using errcode='42501'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION private.create_refund(p_order_id uuid, p_amount numeric, p_reason text DEFAULT NULL::text, p_payment_id uuid DEFAULT NULL::uuid, p_refund_date date DEFAULT CURRENT_DATE)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_total_paid numeric(14,2);
  v_already_refunded numeric(14,2);
  v_refund_id uuid;
  v_order_total numeric(14,2);
begin
  if v_actor is null or not private.has_admin_permission('finance','create') then raise exception 'Finance create permission required' using errcode = '42501'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION private.record_order_payment(p_order_id uuid, p_amount numeric, p_payment_method text DEFAULT 'OTHER'::text, p_reference text DEFAULT NULL::text, p_payment_date date DEFAULT CURRENT_DATE)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_total numeric(14,2);
  v_paid numeric(14,2);
  v_refunded numeric(14,2);
  v_payment_id uuid;
begin
  if v_actor is null or not private.has_admin_permission('finance','create') then raise exception 'Finance create permission required' using errcode = '42501'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION private.mark_expense_paid(p_expense_id uuid, p_payment_method text DEFAULT 'OTHER'::text, p_reference text DEFAULT NULL::text, p_payment_date date DEFAULT CURRENT_DATE)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_expense public.expenses%rowtype;
begin
  if v_actor is null or not private.has_admin_permission('expenses','update') then raise exception 'Expense update permission required' using errcode = '42501'; end if;

  select * into v_expense from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'Expense not found'; end if;
  if private.crm_payroll_label(v_expense.expense_number,v_expense.description) and not private.is_vexora_ceo() then raise exception 'Payroll is restricted to Super Admins' using errcode='42501'; end if;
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
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION private.import_vpn_sale(p_provider_order_id text, p_customer_name text, p_package_name text, p_connection_type text, p_data_allowance text, p_expiry_date date, p_usage_url text, p_raw_text text, p_payment_received boolean DEFAULT false, p_payment_method text DEFAULT 'OTHER'::text)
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
begin
  if v_actor is null or not private.has_admin_permission('vpn_subscriptions','create') then raise exception 'VPN Subscriptions create permission required' using errcode = '42501'; end if;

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
$function$;

-- Business data APIs never serve unauthenticated clients. Existing authenticated grants and RLS remain.
revoke all on public.activity_logs,public.admin_permissions,public.business_settings,
 public.canva_customer_renewals,public.canva_customers,public.crm_chat_messages,
 public.customers,public.expenses,public.financial_transactions,public.order_items,public.orders,
 public.payments,public.product_prices,public.products,public.profiles,public.refunds,
 public.subscriptions,public.vpn_imports from anon;
