-- VEXORA CRM: monthly reporting, Canva renewal ledger and CEO-only financial controls
insert into public.profiles(id,display_name,role,is_active)
select u.id, case lower(u.email) when 'shenolperera5@gmail.com' then 'Shenol Perera' else 'Thenul Vidusitha' end, 'CEO', true
from auth.users u
where lower(u.email) in ('shenolperera5@gmail.com','thenulvidusitha10@gmail.com')
on conflict (id) do update set display_name=excluded.display_name, role='CEO', is_active=true, updated_at=now();

create or replace function private.is_vexora_ceo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
      and p.role = 'CEO'
      and lower(coalesce(auth.jwt()->>'email','')) in ('shenolperera5@gmail.com','thenulvidusitha10@gmail.com')
  );
$$;
revoke all on function private.is_vexora_ceo() from public, anon;
grant execute on function private.is_vexora_ceo() to authenticated;

alter table public.orders add column if not exists month_key text;
alter table public.expenses add column if not exists month_key text;
alter table public.customers add column if not exists month_key text;
update public.orders set month_key=to_char(order_date,'YYYY-MM') where month_key is null;
update public.expenses set month_key=to_char(expense_date,'YYYY-MM') where month_key is null;
update public.customers set month_key=to_char(created_at at time zone 'Asia/Colombo','YYYY-MM') where month_key is null;
alter table public.orders alter column month_key set not null;
alter table public.expenses alter column month_key set not null;
alter table public.customers alter column month_key set not null;
create or replace function private.assign_vexora_month_key()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='orders' then new.month_key:=to_char(new.order_date,'YYYY-MM');
  elsif tg_table_name='expenses' then new.month_key:=to_char(new.expense_date,'YYYY-MM');
  elsif tg_table_name='customers' then new.month_key:=to_char(new.created_at at time zone 'Asia/Colombo','YYYY-MM');
  end if;
  return new;
end; $$;
revoke all on function private.assign_vexora_month_key() from public,anon,authenticated;
drop trigger if exists assign_month_key_orders on public.orders;
create trigger assign_month_key_orders before insert or update of order_date on public.orders for each row execute function private.assign_vexora_month_key();
drop trigger if exists assign_month_key_expenses on public.expenses;
create trigger assign_month_key_expenses before insert or update of expense_date on public.expenses for each row execute function private.assign_vexora_month_key();
drop trigger if exists assign_month_key_customers on public.customers;
create trigger assign_month_key_customers before insert or update of created_at on public.customers for each row execute function private.assign_vexora_month_key();
create index if not exists orders_month_key_idx on public.orders(month_key);
create index if not exists expenses_month_key_idx on public.expenses(month_key);
create index if not exists customers_month_key_idx on public.customers(month_key);

create table if not exists public.canva_customers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  email text not null,
  phone text,
  purchase_date date not null default current_date,
  expiry_date date not null,
  renewal_status text not null default 'Active' check (renewal_status in ('Active','Expiring Soon','Expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists canva_customers_expiry_idx on public.canva_customers(expiry_date);
create index if not exists canva_customers_email_idx on public.canva_customers(lower(email));
create or replace view public.canva_customer_renewals with (security_invoker=true) as
select id,order_id,customer_id,customer_name,email,phone,purchase_date,expiry_date,
  case when expiry_date < current_date then 'Expired' when expiry_date <= current_date + 7 then 'Expiring Soon' else 'Active' end as renewal_status,
  created_at,updated_at
from public.canva_customers;
alter table public.canva_customers enable row level security;
drop policy if exists canva_customers_ceo_all on public.canva_customers;
create policy canva_customers_ceo_all on public.canva_customers for all to authenticated
using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());

create or replace function private.capture_canva_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers%rowtype;
  v_product_name text;
  v_order_date date;
begin
  if new.division <> 'DIGITAL' then return new; end if;
  if position('CANVA' in upper(coalesce(new.item_name,'') || ' ' || coalesce(new.sku_snapshot,''))) = 0 then return new; end if;
  select c.* into v_customer
  from public.orders o join public.customers c on c.id=o.customer_id
  where o.id=new.order_id;
  if v_customer.id is null or nullif(trim(v_customer.email),'') is null then return new; end if;
  select order_date into v_order_date from public.orders where id=new.order_id;
  insert into public.canva_customers(order_id,customer_id,customer_name,email,phone,purchase_date,expiry_date,renewal_status)
  values(new.order_id,v_customer.id,v_customer.name,v_customer.email,v_customer.phone,coalesce(v_order_date,current_date),coalesce(v_order_date,current_date)+30,'Active')
  on conflict(order_id) do update set customer_id=excluded.customer_id,customer_name=excluded.customer_name,email=excluded.email,phone=excluded.phone,purchase_date=excluded.purchase_date,expiry_date=excluded.expiry_date,renewal_status='Active',updated_at=now();
  return new;
end;
$$;
revoke all on function private.capture_canva_customer() from public, anon, authenticated;
drop trigger if exists capture_canva_customer_after_order_item on public.order_items;
create trigger capture_canva_customer_after_order_item after insert on public.order_items
for each row execute function private.capture_canva_customer();

-- Remove broad shared-write policies and replace them with role-aware policies.
drop policy if exists business_settings_shared_access on public.business_settings;
create policy business_settings_ceo_only on public.business_settings for all to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());

drop policy if exists products_shared_access on public.products;
create policy products_active_read on public.products for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy products_ceo_write on public.products for insert to authenticated with check (private.is_vexora_ceo());
create policy products_ceo_update on public.products for update to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
create policy products_ceo_delete on public.products for delete to authenticated using (private.is_vexora_ceo());

drop policy if exists product_prices_shared_access on public.product_prices;
create policy product_prices_active_read on public.product_prices for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy product_prices_ceo_write on public.product_prices for insert to authenticated with check (private.is_vexora_ceo());
create policy product_prices_ceo_update on public.product_prices for update to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
create policy product_prices_ceo_delete on public.product_prices for delete to authenticated using (private.is_vexora_ceo());

drop policy if exists expenses_shared_access on public.expenses;
create policy expenses_ceo_all on public.expenses for all to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
drop policy if exists financial_transactions_read on public.financial_transactions;
create policy financial_transactions_ceo_read on public.financial_transactions for select to authenticated using (private.is_vexora_ceo());
drop policy if exists payments_shared_access on public.payments;
create policy payments_ceo_all on public.payments for all to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
drop policy if exists refunds_shared_access on public.refunds;
create policy refunds_ceo_all on public.refunds for all to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());

drop policy if exists orders_shared_access on public.orders;
create policy orders_active_read on public.orders for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy orders_active_insert on public.orders for insert to authenticated with check (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy orders_ceo_update on public.orders for update to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
create policy orders_ceo_delete on public.orders for delete to authenticated using (private.is_vexora_ceo());

drop policy if exists order_items_shared_access on public.order_items;
create policy order_items_active_read on public.order_items for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy order_items_active_insert on public.order_items for insert to authenticated with check (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true));
create policy order_items_ceo_update on public.order_items for update to authenticated using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());
create policy order_items_ceo_delete on public.order_items for delete to authenticated using (private.is_vexora_ceo());
