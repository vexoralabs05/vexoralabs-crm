# VEXORA LABS CRM

VEXORA LABS Business Management & Finance OS. This branch is the Supabase-first rebuild of the former Google Apps Script / Google Sheets CRM.

## Stack
- React + Vite + TypeScript
- Supabase Auth + PostgreSQL
- Row Level Security on all public application tables
- LKR as the base currency
- Cloudflare Pages deployment target (configure after CI passes)

## Supabase project
- Project: `vexora-labs-crm`
- Region: `ap-southeast-1` (Singapore)
- Project ref: `wytjckywezidzlzemgys`
- API URL: `https://wytjckywezidzlzemgys.supabase.co`

The browser app uses a Supabase publishable key only. Never expose a service-role or secret key in client code, `.env`, or GitHub.

## Local development
1. Install Node.js 20 or later.
2. Clone this repository and check out `feature/supabase-first`.
3. Run `npm install`.
4. Copy `.env.example` to `.env.local`.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` using the project's API URL and publishable key from Supabase Project Settings → API Keys.
6. Run `npm run dev`.
7. Run `npm run build` before deploying.

## Database
The initial schema is in `supabase/migrations/20261214000100_initial_schema.sql`. It has been applied to the dedicated Supabase project. Generated TypeScript database types are in `src/types/database.ts`.

Tables cover profiles, customers, products, product prices, orders, order items, payments, refunds, VPN subscriptions, expenses, financial transactions, VPN imports, activity logs and business settings.

## First two CEO accounts
Public sign-up is intentionally not part of the app. Create the two users from Supabase Dashboard → Authentication → Users → Add user. Use each person's real email and a unique password; do not reuse passwords shared in earlier messages.

Then run this in the Supabase SQL Editor, replacing the two email placeholders with the exact emails used above:

```sql
insert into public.profiles (id, display_name, role, is_active)
select id, 'Shenol', 'CEO', true
from auth.users
where lower(email) = lower('SHENOL_EMAIL')
on conflict (id) do update
set display_name = excluded.display_name, role = 'CEO', is_active = true;

insert into public.profiles (id, display_name, role, is_active)
select id, 'Thenul', 'CEO', true
from auth.users
where lower(email) = lower('THENUL_EMAIL')
on conflict (id) do update
set display_name = excluded.display_name, role = 'CEO', is_active = true;
```

The profile table has no client-side insert/update policy. Provisioning it from the trusted Supabase SQL Editor prevents a user from granting themselves CEO access. Both CEO users share the same business workspace.

## Deployment
Use Cloudflare Pages with:
- Build command: `npm run build`
- Build output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

Do not deploy the legacy Apps Script HTML as the production frontend. Legacy root files and `assets/` are retained temporarily as migration reference only.

## Current implementation status
- [x] Dedicated Supabase project created.
- [x] Initial relational schema, RLS and starter VPN/Canva catalogue applied.
- [x] Generated TypeScript database types.
- [x] React/Vite frontend scaffold and Supabase email/password login.
- [x] Live dashboard totals and initial product catalogue view.
- [ ] Provision the two CEO Auth users and profile rows.
- [x] Transactional RPC workflows for orders, payments, refunds and expenses.\n- [x] Customer, sales and expense entry screens.
- [x] VPN paste parser, duplicate checks, package-price matching and optional payment confirmation.
- [ ] Build finance reports and test financial reconciliation.
- [x] Supabase security lint: no current security findings after moving privileged implementations into the unexposed private schema.\n- [x] GitHub Actions TypeScript/Vite build check.\n- [ ] Complete RLS runtime tests and Cloudflare Pages deployment.
