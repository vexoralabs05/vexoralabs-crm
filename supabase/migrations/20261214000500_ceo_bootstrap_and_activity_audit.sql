-- VEXORA LABS CRM: allowlisted CEO profile bootstrap + immutable operational audit trail
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.bootstrap_vexora_ceo_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := case lower(coalesce(new.email,''))
    when 'shenolperera5@gmail.com' then 'Shenol Perera'
    when 'thenulvidusitha10@gmail.com' then 'Thenul Vidusitha'
    else null
  end;

  if v_name is not null then
    insert into public.profiles(id,display_name,role,is_active)
    values(new.id,v_name,'CEO',true)
    on conflict (id) do update
      set display_name=excluded.display_name,
          role='CEO',
          is_active=true,
          updated_at=now();
  end if;
  return new;
end;
$$;

revoke all on function private.bootstrap_vexora_ceo_profile() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_vexora_profile on auth.users;
create trigger on_auth_user_created_vexora_profile
after insert on auth.users
for each row execute function private.bootstrap_vexora_ceo_profile();

create or replace function public.capture_vexora_activity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row jsonb;
  v_id uuid;
  v_name text;
  v_amount text;
  v_status text;
  v_module text := tg_table_name;
  v_action text := tg_op;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  begin
    v_id := nullif(v_row->>'id','')::uuid;
  exception when others then v_id := null;
  end;

  v_name := coalesce(
    v_row->>'name', v_row->>'item_name', v_row->>'order_number',
    v_row->>'expense_number', v_row->>'provider_order_id',
    v_row->>'setting_key', v_row->>'description'
  );
  v_amount := coalesce(v_row->>'total_amount',v_row->>'amount',v_row->>'selling_price');
  v_status := coalesce(v_row->>'status',v_row->>'payment_status');

  insert into public.activity_logs(actor_id,action,module,record_id,details)
  values(
    auth.uid(),
    v_action,
    upper(replace(v_module,'_',' ')),
    v_id,
    jsonb_strip_nulls(jsonb_build_object(
      'record_name',v_name,
      'amount',v_amount,
      'status',v_status,
      'division',v_row->>'division',
      'source_table',tg_table_name
    ))
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.capture_vexora_activity() from public, anon;
grant execute on function public.capture_vexora_activity() to authenticated;

drop trigger if exists audit_customers on public.customers;
create trigger audit_customers after insert or update or delete on public.customers
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_products on public.products;
create trigger audit_products after insert or update or delete on public.products
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_product_prices on public.product_prices;
create trigger audit_product_prices after insert or update or delete on public.product_prices
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_orders on public.orders;
create trigger audit_orders after insert or update or delete on public.orders
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_order_items on public.order_items;
create trigger audit_order_items after insert or update or delete on public.order_items
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_payments on public.payments;
create trigger audit_payments after insert or update or delete on public.payments
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_refunds on public.refunds;
create trigger audit_refunds after insert or update or delete on public.refunds
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_expenses on public.expenses;
create trigger audit_expenses after insert or update or delete on public.expenses
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_subscriptions on public.subscriptions;
create trigger audit_subscriptions after insert or update or delete on public.subscriptions
for each row execute function public.capture_vexora_activity();
drop trigger if exists audit_business_settings on public.business_settings;
create trigger audit_business_settings after insert or update or delete on public.business_settings
for each row execute function public.capture_vexora_activity();

-- Default workspace values are editable from Settings.
insert into public.business_settings(setting_key,setting_value)
values
  ('company_name','"VEXORA LABS"'::jsonb),
  ('timezone','"Asia/Colombo"'::jsonb),
  ('currency','"LKR"'::jsonb)
on conflict(setting_key) do nothing;
