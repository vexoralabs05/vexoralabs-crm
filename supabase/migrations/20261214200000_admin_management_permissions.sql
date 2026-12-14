-- VEXORA CRM: CEO-managed admin accounts and module-level permissions
create table if not exists public.admin_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint admin_permissions_object check (jsonb_typeof(permissions) = 'object')
);

alter table public.admin_permissions enable row level security;
revoke all on public.admin_permissions from public, anon, authenticated;
grant all on public.admin_permissions to service_role;

create or replace function private.has_admin_permission(p_module text, p_action text default 'view')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_vexora_ceo() then true
    else exists (
      select 1
      from public.profiles p
      join public.admin_permissions ap on ap.user_id = p.id
      where p.id = (select auth.uid())
        and p.role = 'ADMIN'
        and p.is_active = true
        and coalesce((ap.permissions -> p_module ->> p_action)::boolean, false)
    )
  end;
$$;
revoke all on function private.has_admin_permission(text,text) from public, anon;
grant execute on function private.has_admin_permission(text,text) to authenticated;

-- Profiles remain self-readable for staff. Only the two allowlisted CEOs can list all profiles.
drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles
for select to authenticated
using (id = (select auth.uid()) and is_active = true);
drop policy if exists profiles_ceo_read_all on public.profiles;
create policy profiles_ceo_read_all on public.profiles
for select to authenticated
using (private.is_vexora_ceo());

-- Customers
drop policy if exists customers_shared_access on public.customers;
create policy customers_admin_select on public.customers for select to authenticated
using (private.has_admin_permission('customers','view'));
create policy customers_admin_insert on public.customers for insert to authenticated
with check (private.has_admin_permission('customers','create'));
create policy customers_admin_update on public.customers for update to authenticated
using (private.has_admin_permission('customers','update'))
with check (private.has_admin_permission('customers','update'));
create policy customers_admin_delete on public.customers for delete to authenticated
using (private.has_admin_permission('customers','delete'));

-- Sales and order line items
drop policy if exists orders_active_read on public.orders;
drop policy if exists orders_active_insert on public.orders;
drop policy if exists orders_ceo_update on public.orders;
drop policy if exists orders_ceo_delete on public.orders;
create policy orders_admin_select on public.orders for select to authenticated
using (private.has_admin_permission('sales_orders','view'));
create policy orders_admin_insert on public.orders for insert to authenticated
with check (private.has_admin_permission('sales_orders','create'));
create policy orders_admin_update on public.orders for update to authenticated
using (private.has_admin_permission('sales_orders','update'))
with check (private.has_admin_permission('sales_orders','update'));
create policy orders_admin_delete on public.orders for delete to authenticated
using (private.has_admin_permission('sales_orders','delete'));

drop policy if exists order_items_active_read on public.order_items;
drop policy if exists order_items_active_insert on public.order_items;
drop policy if exists order_items_ceo_update on public.order_items;
drop policy if exists order_items_ceo_delete on public.order_items;
create policy order_items_admin_select on public.order_items for select to authenticated
using (private.has_admin_permission('sales_orders','view'));
create policy order_items_admin_insert on public.order_items for insert to authenticated
with check (private.has_admin_permission('sales_orders','create'));
create policy order_items_admin_update on public.order_items for update to authenticated
using (private.has_admin_permission('sales_orders','update'))
with check (private.has_admin_permission('sales_orders','update'));
create policy order_items_admin_delete on public.order_items for delete to authenticated
using (private.has_admin_permission('sales_orders','delete'));

-- Products and prices
drop policy if exists products_active_read on public.products;
drop policy if exists products_ceo_write on public.products;
drop policy if exists products_ceo_update on public.products;
drop policy if exists products_ceo_delete on public.products;
create policy products_admin_select on public.products for select to authenticated
using (private.has_admin_permission('products','view'));
create policy products_admin_insert on public.products for insert to authenticated
with check (private.has_admin_permission('products','create'));
create policy products_admin_update on public.products for update to authenticated
using (private.has_admin_permission('products','update'))
with check (private.has_admin_permission('products','update'));
create policy products_admin_delete on public.products for delete to authenticated
using (private.has_admin_permission('products','delete'));

drop policy if exists product_prices_active_read on public.product_prices;
drop policy if exists product_prices_ceo_write on public.product_prices;
drop policy if exists product_prices_ceo_update on public.product_prices;
drop policy if exists product_prices_ceo_delete on public.product_prices;
create policy product_prices_admin_select on public.product_prices for select to authenticated
using (private.has_admin_permission('products','view'));
create policy product_prices_admin_insert on public.product_prices for insert to authenticated
with check (private.has_admin_permission('products','create'));
create policy product_prices_admin_update on public.product_prices for update to authenticated
using (private.has_admin_permission('products','update'))
with check (private.has_admin_permission('products','update'));
create policy product_prices_admin_delete on public.product_prices for delete to authenticated
using (private.has_admin_permission('products','delete'));

-- VPN subscriptions and imports
drop policy if exists subscriptions_shared_access on public.subscriptions;
create policy subscriptions_admin_select on public.subscriptions for select to authenticated
using (private.has_admin_permission('vpn_subscriptions','view'));
create policy subscriptions_admin_insert on public.subscriptions for insert to authenticated
with check (private.has_admin_permission('vpn_subscriptions','create'));
create policy subscriptions_admin_update on public.subscriptions for update to authenticated
using (private.has_admin_permission('vpn_subscriptions','update'))
with check (private.has_admin_permission('vpn_subscriptions','update'));
create policy subscriptions_admin_delete on public.subscriptions for delete to authenticated
using (private.has_admin_permission('vpn_subscriptions','delete'));

drop policy if exists vpn_imports_shared_access on public.vpn_imports;
create policy vpn_imports_admin_select on public.vpn_imports for select to authenticated
using (private.has_admin_permission('vpn_subscriptions','view'));
create policy vpn_imports_admin_insert on public.vpn_imports for insert to authenticated
with check (private.has_admin_permission('vpn_subscriptions','create'));
create policy vpn_imports_admin_update on public.vpn_imports for update to authenticated
using (private.has_admin_permission('vpn_subscriptions','update'))
with check (private.has_admin_permission('vpn_subscriptions','update'));
create policy vpn_imports_admin_delete on public.vpn_imports for delete to authenticated
using (private.has_admin_permission('vpn_subscriptions','delete'));

-- Finance and expenses
drop policy if exists expenses_ceo_all on public.expenses;
create policy expenses_admin_select on public.expenses for select to authenticated
using (private.has_admin_permission('expenses','view'));
create policy expenses_admin_insert on public.expenses for insert to authenticated
with check (private.has_admin_permission('expenses','create'));
create policy expenses_admin_update on public.expenses for update to authenticated
using (private.has_admin_permission('expenses','update'))
with check (private.has_admin_permission('expenses','update'));
create policy expenses_admin_delete on public.expenses for delete to authenticated
using (private.has_admin_permission('expenses','delete'));

drop policy if exists payments_ceo_all on public.payments;
create policy payments_admin_select on public.payments for select to authenticated
using (private.has_admin_permission('finance','view'));
create policy payments_admin_insert on public.payments for insert to authenticated
with check (private.has_admin_permission('finance','create'));
create policy payments_admin_update on public.payments for update to authenticated
using (private.has_admin_permission('finance','update'))
with check (private.has_admin_permission('finance','update'));
create policy payments_admin_delete on public.payments for delete to authenticated
using (private.has_admin_permission('finance','delete'));

drop policy if exists refunds_ceo_all on public.refunds;
create policy refunds_admin_select on public.refunds for select to authenticated
using (private.has_admin_permission('finance','view'));
create policy refunds_admin_insert on public.refunds for insert to authenticated
with check (private.has_admin_permission('finance','create'));
create policy refunds_admin_update on public.refunds for update to authenticated
using (private.has_admin_permission('finance','update'))
with check (private.has_admin_permission('finance','update'));
create policy refunds_admin_delete on public.refunds for delete to authenticated
using (private.has_admin_permission('finance','delete'));

drop policy if exists financial_transactions_ceo_read on public.financial_transactions;
create policy financial_transactions_admin_select on public.financial_transactions for select to authenticated
using (private.has_admin_permission('finance','view'));

-- Canva customer records
drop policy if exists canva_customers_active_read on public.canva_customers;
drop policy if exists canva_customers_ceo_delete on public.canva_customers;
drop policy if exists canva_customers_ceo_insert on public.canva_customers;
drop policy if exists canva_customers_ceo_update on public.canva_customers;
create policy canva_customers_admin_select on public.canva_customers for select to authenticated
using (private.has_admin_permission('canva_customers','view'));
create policy canva_customers_admin_insert on public.canva_customers for insert to authenticated
with check (private.has_admin_permission('canva_customers','create'));
create policy canva_customers_admin_update on public.canva_customers for update to authenticated
using (private.has_admin_permission('canva_customers','update'))
with check (private.has_admin_permission('canva_customers','update'));
create policy canva_customers_admin_delete on public.canva_customers for delete to authenticated
using (private.has_admin_permission('canva_customers','delete'));

-- Activity log visibility is permission-controlled; event inserts remain tied to the signed-in actor.
drop policy if exists activity_logs_read on public.activity_logs;
create policy activity_logs_admin_select on public.activity_logs for select to authenticated
using (private.has_admin_permission('activity_logs','view'));

-- Business settings remain CEO-only. No ADMIN permission can grant this capability.
drop policy if exists business_settings_ceo_only on public.business_settings;
create policy business_settings_ceo_only on public.business_settings for all to authenticated
using (private.is_vexora_ceo()) with check (private.is_vexora_ceo());

comment on table public.admin_permissions is 'CEO-managed module/action permissions for VEXORA CRM ADMIN accounts. Writes are service-role only.';
