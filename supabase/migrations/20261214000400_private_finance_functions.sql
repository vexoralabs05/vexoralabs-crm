-- Keep SECURITY DEFINER implementations outside the exposed Data API schema.
-- Public RPC wrappers are SECURITY INVOKER and call the private implementations.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

alter function public.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) set schema private;
alter function public.record_order_payment(uuid,numeric,text,text,date) set schema private;
alter function public.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) set schema private;
alter function public.mark_expense_paid(uuid,text,text,date) set schema private;
alter function public.create_refund(uuid,numeric,text,uuid,date) set schema private;
alter function public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) set schema private;

grant execute on function private.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) to authenticated;
grant execute on function private.record_order_payment(uuid,numeric,text,text,date) to authenticated;
grant execute on function private.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) to authenticated;
grant execute on function private.mark_expense_paid(uuid,text,text,date) to authenticated;
grant execute on function private.create_refund(uuid,numeric,text,uuid,date) to authenticated;
grant execute on function private.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) to authenticated;

create or replace function public.create_order_with_items(
  p_order_number text,p_customer_id uuid,p_items jsonb,p_discount_amount numeric default 0,
  p_payment_amount numeric default 0,p_payment_method text default 'OTHER',
  p_payment_reference text default null,p_order_date date default current_date
) returns uuid language sql security invoker set search_path = ''
as $$ select private.create_order_with_items($1,$2,$3,$4,$5,$6,$7,$8); $$;

create or replace function public.record_order_payment(
  p_order_id uuid,p_amount numeric,p_payment_method text default 'OTHER',
  p_reference text default null,p_payment_date date default current_date
) returns uuid language sql security invoker set search_path = ''
as $$ select private.record_order_payment($1,$2,$3,$4,$5); $$;

create or replace function public.create_expense(
  p_expense_number text,p_category text,p_division text,p_description text,p_amount numeric,
  p_expense_date date default current_date,p_vendor text default null,
  p_payment_method text default 'OTHER',p_is_paid boolean default true,
  p_reference text default null,p_notes text default null
) returns uuid language sql security invoker set search_path = ''
as $$ select private.create_expense($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11); $$;

create or replace function public.mark_expense_paid(
  p_expense_id uuid,p_payment_method text default 'OTHER',
  p_reference text default null,p_payment_date date default current_date
) returns void language sql security invoker set search_path = ''
as $$ select private.mark_expense_paid($1,$2,$3,$4); $$;

create or replace function public.create_refund(
  p_order_id uuid,p_amount numeric,p_reason text default null,
  p_payment_id uuid default null,p_refund_date date default current_date
) returns uuid language sql security invoker set search_path = ''
as $$ select private.create_refund($1,$2,$3,$4,$5); $$;

create or replace function public.import_vpn_sale(
  p_provider_order_id text,p_customer_name text,p_package_name text,p_connection_type text,
  p_data_allowance text,p_expiry_date date,p_usage_url text,p_raw_text text,
  p_payment_received boolean default false,p_payment_method text default 'OTHER'
) returns uuid language sql security invoker set search_path = ''
as $$ select private.import_vpn_sale($1,$2,$3,$4,$5,$6,$7,$8,$9,$10); $$;

revoke all on function public.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) from public, anon;
revoke all on function public.record_order_payment(uuid,numeric,text,text,date) from public, anon;
revoke all on function public.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) from public, anon;
revoke all on function public.mark_expense_paid(uuid,text,text,date) from public, anon;
revoke all on function public.create_refund(uuid,numeric,text,uuid,date) from public, anon;
revoke all on function public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) from public, anon;
grant execute on function public.create_order_with_items(text,uuid,jsonb,numeric,numeric,text,text,date) to authenticated;
grant execute on function public.record_order_payment(uuid,numeric,text,text,date) to authenticated;
grant execute on function public.create_expense(text,text,text,text,numeric,date,text,text,boolean,text,text) to authenticated;
grant execute on function public.mark_expense_paid(uuid,text,text,date) to authenticated;
grant execute on function public.create_refund(uuid,numeric,text,uuid,date) to authenticated;
grant execute on function public.import_vpn_sale(text,text,text,text,text,date,text,text,boolean,text) to authenticated;
