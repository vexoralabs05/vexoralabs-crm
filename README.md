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
Public sign-up is intentionally not part of the app. Create/invite only these users from Supabase Dashboard → Authentication → Users → Add user:
- Shenol Perera — shenolperera5@gmail.com
- Thenul Vidusitha — thenulvidusitha10@gmail.com

A database trigger automatically creates an active CEO profile only when one of these exact allowlisted email addresses is inserted into Supabase Auth. No manual profile SQL is needed. Use unique passwords and invite links; never expose a service-role or secret key in the browser. Both CEO users share the same business workspace.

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
- [ ] Invite the two allowlisted CEO users through Supabase Auth.
- [x] Transactional RPC workflows for orders, payments, refunds and expenses.
- [x] Customer, sales and expense entry screens.
- [x] VPN paste parser, duplicate checks, package-price matching and optional payment confirmation.
- [x] Finance reporting, analytics, monthly sales/cash/expense charts, customer acquisition and VPN subscription metrics.
- [x] Searchable activity log with database audit triggers.
- [x] Business settings and approved CEO roster.
- [x] Supabase security and performance checks completed; no critical findings.
- [ ] Enable Supabase leaked-password protection in Authentication → Settings → Password Security.
- [x] GitHub Actions TypeScript/Vite build check.
- [ ] Complete RLS runtime tests and Cloudflare Pages deployment.


## Cloudflare Pages production deployment

The `Deploy CRM to Cloudflare Pages` workflow runs after every push to `main` and can also be started manually from GitHub Actions.

Before the first deployment:

1. Create a Cloudflare Pages project connected to this repository, or create an empty Pages project with the name you intend to use.
2. In GitHub → Settings → Secrets and variables → Actions, add these repository secrets:
   - `CLOUDFLARE_API_TOKEN`: API token with Cloudflare Pages edit permission for the target account.
   - `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID.
   - `VITE_SUPABASE_URL`: `https://wytjckywezidzlzemgys.supabase.co`.
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key from Project Settings → API Keys.
3. Add this repository Actions variable:
   - `CLOUDFLARE_PAGES_PROJECT`: exact Cloudflare Pages project name.
4. Run the workflow from GitHub Actions and verify the deployed URL, login, and financial workflows.

Only the Supabase publishable key belongs in the frontend build. Never add a Supabase service-role/secret key to Vite variables or expose it in browser code.
