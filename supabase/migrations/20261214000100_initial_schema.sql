-- VEXORA LABS CRM — initial Supabase schema
-- Draft migration. Apply only after the dedicated project is created and reviewed.
-- Base currency: LKR. Amounts are numeric values; formatting belongs in the UI.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null,
  role text not null default 'CEO' check (role in ('CEO','ADMIN')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_code text not null unique,
  name text not null,
  customer_type text not null default 'INDIVIDUAL'
    check (customer_type in ('INDIVIDUAL','BUSINESS','RESELLER')),
  phone text,
  email text,
  company text,
  internet_provider text,
  internet_package text,
  telegram text,
  address text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customers_name_idx on public.customers (lower(name));
create index if not exists customers_phone_idx on public.customers (phone);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  division text not null default 'OTHER'
    check (division in ('VPN','DIGITAL','CLOTHING','OTHER')),
  category text,
  description text,
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),
  track_stock boolean not null default false,
  stock_quantity numeric(14,3) not null default 0 check (stock_quantity >= 0),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_prices (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  price_code text not null,
  label text not null,
  amount numeric(14,2) not null check (amount >= 0),
  currency_code char(3) not null default 'LKR' check (currency_code = 'LKR'),
  data_allowance text,
  validity_days integer check (validity_days is null or validity_days > 0),
  effective_from date not null default current_date,
  effective_until date,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (effective_until is null or effective_until >= effective_from),
  unique (product_id, price_code, effective_from)
);

create index if not exists product_prices_active_idx
  on public.product_prices (product_id, is_active, effective_from desc);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  order_date date not null default current_date,
  status text not null default 'CONFIRMED'
    check (status in ('DRAFT','PENDING','CONFIRMED','PARTIALLY_PAID','PAID','CANCELLED','REFUNDED')),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  currency_code char(3) not null default 'LKR' check (currency_code = 'LKR'),
  due_date date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_amount <= subtotal),
  check (total_amount = subtotal - discount_amount)
);

create index if not exists orders_date_idx on public.orders (order_date desc);
create index if not exists orders_customer_idx on public.orders (customer_id);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  price_id uuid references public.product_prices(id) on delete set null,
  item_name text not null,
  sku_snapshot text,
  division text not null default 'OTHER'
    check (division in ('VPN','DIGITAL','CLOTHING','OTHER')),
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create index if not exists order_items_order_idx on public.order_items (order_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  currency_code char(3) not null default 'LKR' check (currency_code = 'LKR'),
  payment_date date not null default current_date,
  payment_method text not null default 'OTHER'
    check (payment_method in ('CASH','BANK TRANSFER','CARD','ONLINE','OTHER')),
  reference text,
  status text not null default 'RECEIVED'
    check (status in ('PENDING','RECEIVED','FAILED','VOIDED')),
  notes text,
  received_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists payments_order_idx on public.payments (order_id);
create index if not exists payments_date_idx on public.payments (payment_date desc);

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  refund_date date not null default current_date,
  reason text,
  status text not null default 'COMPLETED'
    check (status in ('PENDING','COMPLETED','REJECTED')),
  processed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  order_item_id uuid references public.order_items(id) on delete set null,
  provider_order_id text not null unique,
  plan_name text not null,
  connection_type text,
  data_allowance text,
  internet_package text,
  start_date date not null default current_date,
  expiry_date date not null,
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE','PAUSED','CANCELLED','EXPIRED')),
  usage_url text,
  raw_import_text text,
  parser_version text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_customer_idx on public.subscriptions (customer_id);
create index if not exists subscriptions_expiry_idx on public.subscriptions (expiry_date);
create index if not exists subscriptions_status_idx on public.subscriptions (status);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_number text not null unique,
  expense_date date not null default current_date,
  category text not null
    check (category in ('SERVER','SOFTWARE','MARKETING','OPERATIONS','DELIVERY','OTHER')),
  division text not null default 'OTHER'
    check (division in ('VPN','DIGITAL','CLOTHING','OTHER')),
  description text not null,
  vendor text,
  payment_method text not null default 'OTHER'
    check (payment_method in ('CASH','BANK TRANSFER','CARD','ONLINE','OTHER')),
  amount numeric(14,2) not null check (amount > 0),
  currency_code char(3) not null default 'LKR' check (currency_code = 'LKR'),
  payment_status text not null default 'PAID'
    check (payment_status in ('UNPAID','PAID','PARTIALLY_PAID','VOIDED')),
  reference text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expenses_date_idx on public.expenses (expense_date desc);
create index if not exists expenses_division_idx on public.expenses (division, category);

-- Append-only financial event journal. Financial writes should be performed through
-- transactional RPC/Edge Function workflows, not as unrelated client-side inserts.
create table if not exists public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null
    check (event_type in ('SALE','PAYMENT_RECEIVED','REFUND','EXPENSE_PAID','EXPENSE_ACCRUED','ADJUSTMENT')),
  direction text not null check (direction in ('IN','OUT')),
  amount numeric(14,2) not null check (amount > 0),
  currency_code char(3) not null default 'LKR' check (currency_code = 'LKR'),
  occurred_on date not null default current_date,
  source_table text not null,
  source_id uuid not null,
  description text,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists financial_transactions_date_idx
  on public.financial_transactions (occurred_on desc);
create index if not exists financial_transactions_type_idx
  on public.financial_transactions (event_type, direction);

create table if not exists public.vpn_imports (
  id uuid primary key default gen_random_uuid(),
  provider_order_id text not null unique,
  raw_text text not null,
  parsed_payload jsonb not null,
  parser_version text not null,
  status text not null default 'PREVIEWED'
    check (status in ('PREVIEWED','CONFIRMED','REJECTED','FAILED')),
  subscription_id uuid references public.subscriptions(id) on delete set null,
  imported_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  module text not null,
  record_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_logs_created_idx on public.activity_logs (created_at desc);
create index if not exists activity_logs_actor_idx on public.activity_logs (actor_id, created_at desc);

create table if not exists public.business_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Shared-workspace access: both approved CEO accounts can access the same business data.
-- No anonymous access. Profile records are provisioned by a trusted owner workflow.
alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.products enable row level security;
alter table public.product_prices enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.subscriptions enable row level security;
alter table public.expenses enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.vpn_imports enable row level security;
alter table public.activity_logs enable row level security;
alter table public.business_settings enable row level security;

create policy "profiles_read_self" on public.profiles
  for select to authenticated using (id = (select auth.uid()) and is_active = true);

-- Shared workspace: only users with an active profile may read/write business records.
-- Profile RLS restricts the subquery to the caller's own profile.
create policy "customers_shared_access" on public.customers
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "products_shared_access" on public.products
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "product_prices_shared_access" on public.product_prices
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "orders_shared_access" on public.orders
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "order_items_shared_access" on public.order_items
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "payments_shared_access" on public.payments
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "refunds_shared_access" on public.refunds
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "subscriptions_shared_access" on public.subscriptions
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "expenses_shared_access" on public.expenses
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "financial_transactions_read" on public.financial_transactions
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "vpn_imports_shared_access" on public.vpn_imports
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "activity_logs_read" on public.activity_logs
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

create policy "activity_logs_insert" on public.activity_logs
  for insert to authenticated
  with check (actor_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true
  ));

create policy "business_settings_shared_access" on public.business_settings
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active = true));

-- Explicit grants: new Supabase projects no longer expose new public tables by default.
grant select on public.profiles to authenticated;
grant select, insert, update, delete on
  public.customers, public.products, public.product_prices, public.orders,
  public.order_items, public.payments, public.refunds, public.subscriptions,
  public.expenses, public.vpn_imports, public.business_settings
to authenticated;
grant select, insert on public.activity_logs to authenticated;
grant select on public.financial_transactions to authenticated;

-- Starter catalogue. Canva unit_cost intentionally remains NULL until the real cost is supplied.
insert into public.products (sku, name, division, category, description)
values
  ('VPN-SG', 'Singapore VPN', 'VPN', 'VPN Package', 'Singapore server VPN subscriptions; 30-day validity'),
  ('DIG-CANVA', 'Canva Access', 'DIGITAL', 'Digital Service', 'Canva access')
on conflict (sku) do nothing;

insert into public.product_prices (product_id, price_code, label, amount, data_allowance, validity_days)
select p.id, v.price_code, v.label, v.amount, v.data_allowance, v.validity_days
from public.products p
cross join (values
  ('VPN-100','100 GB',160::numeric,'100 GB',30),
  ('VPN-150','150 GB',200::numeric,'150 GB',30),
  ('VPN-200','200 GB',260::numeric,'200 GB',30),
  ('VPN-250','250 GB',300::numeric,'250 GB',30),
  ('VPN-300','300 GB',360::numeric,'300 GB',30),
  ('VPN-400','400 GB',400::numeric,'400 GB',30),
  ('VPN-500','500 GB',500::numeric,'500 GB',30),
  ('VPN-UNL','Unlimited',700::numeric,'Unlimited',30)
) as v(price_code,label,amount,data_allowance,validity_days)
where p.sku = 'VPN-SG'
on conflict (product_id, price_code, effective_from) do nothing;

insert into public.product_prices (product_id, price_code, label, amount)
select p.id, 'CANVA-300', 'Canva Access', 300
from public.products p
where p.sku = 'DIG-CANVA'
on conflict (product_id, price_code, effective_from) do nothing;
