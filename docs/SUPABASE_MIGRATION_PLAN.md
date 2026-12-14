# VEXORA LABS CRM — Supabase-first migration plan

## Decisions
- Product: VEXORA LABS Business Management & Finance OS
- Currency: LKR (store amounts as numeric/decimal values, never formatted strings)
- Repository: `vexoralabs05/vexoralabs-crm`
- Implementation branch: `feature/supabase-first`
- Database: a new, dedicated Supabase project (not the Invitations project)
- Hosting target: GitHub-connected Cloudflare Pages (deployment configuration to be finalized after frontend migration)
- Admins: Shenol and Thenul, both CEO-level accounts. Do not commit passwords or service-role keys.

## Existing repository audit
The current default branch is a public repository with these root files:
- `Code.gs`: active Google Apps Script backend; creates Google Sheets and implements bootstrap/login/session/workspace sync.
- `Index.html`, `Stylesheet.html`, `JavaScript.html`: current CRM interface and client logic.
- `index.html` and `assets/`: static UI copy/reference.
- `backend/Code.gs`: legacy Google Sheets schema-only reference.

The current UI already contains dashboard, analytics, customers, subscriptions, sales/invoices, products, expenses, finance, activity log, settings/backup, product CRUD, sales/payment flows and a VPN paste parser.

### Migration issues to fix
1. Authentication and persistence currently depend on Google Apps Script `google.script.run`; unauthenticated fallback stores the full workspace in browser `localStorage`.
2. The current workspace save serializes entire collections and replaces sheet rows, rather than using relational records.
3. VPN import extracts order ID, customer, data allowance, internet package, expiry and usage URL, but creates a subscription with price 0 and does not create a sale/payment/ledger transaction.
4. VPN parser must support pasted panel templates, preview extracted fields, validate required fields and duplicate order IDs, and require admin confirmation for ambiguous/missing fields.
5. Product seed data currently has VPN tiers matching the supplied LKR chart, plus Canva Access at Rs. 300. Treat price lists as editable product price records, not hard-coded UI constants.
6. Financial reporting must distinguish revenue (sales), cash collected (payments), receivables, refunds, expenses, cost of goods/services and net profit. Do not equate revenue with cash received or cash balance with accounting profit.
7. Existing auth users/roles and data are Google Sheets-specific. No automatic data migration is assumed; preserve export/backup before retiring Apps Script.

## Target architecture
- React + Vite + TypeScript frontend.
- Supabase Auth for individual admin sessions.
- PostgreSQL relational schema with RLS enabled on every exposed table.
- Supabase Data API accessed using the publishable key only; never expose service-role/secret keys in the browser.
- Supabase Edge Function for privileged admin invitation/account provisioning and any server-only operations.
- Cloudflare Pages for frontend hosting; secrets configured as deployment environment variables.
- LKR as the default display/accounting currency. Keep a currency_code field on financial records to allow later multi-currency expansion without converting historic values silently.

## Proposed data model
- `profiles`: Auth user profile, display name, active flag and role.
- `customers`: contact and customer profile.
- `products`: product/service catalogue, division, SKU, active flag, cost tracking.
- `product_prices`: effective-dated selling prices/package variants, including VPN data tiers and Canva.
- `orders`: order header, customer, status, dates, totals and creator.
- `order_items`: immutable sold item snapshots (name, SKU, division, quantity, unit price, unit cost, line total).
- `payments`: actual cash receipts, method, reference and received date.
- `refunds`: refunds linked to orders/payments.
- `subscriptions`: VPN service/order identifiers, plan, data, ISP package, start/expiry, usage URL and status.
- `expenses`: operating costs, category, division, vendor, date, amount and payment status.
- `financial_transactions`: append-only ledger events for sales, receipts, refunds, expenses and adjustments; source references and actor.
- `activity_logs`: auditable admin actions.
- `business_settings`: business name, base currency, locale and preferences.

## Financial rules
- Sales revenue is calculated from completed/confirmed order items, net of discounts and excluding cancelled orders.
- Cash collected is calculated from successful payment records, not the paid field on an invoice.
- Accounts receivable = order balance due.
- Expense totals use approved/paid expense records according to the selected report basis.
- Gross profit = net sales revenue minus item-level cost of goods/services.
- Operating profit = gross profit minus operating expenses.
- Cash movement = receipts minus refunds minus cash-paid expenses.
- Never double-count an order as both revenue and a payment.
- Record financial events append-only; corrections use reversal/adjustment records rather than silently editing history.

## Access model
- Two named CEO users: Shenol and Thenul.
- Both can manage customers, products, prices, sales, payments, VPN subscriptions, expenses and reports.
- No public registration.
- Admin users are provisioned by a trusted Edge Function or Supabase Auth admin workflow; never accept role values from user-editable metadata.
- RLS policies must verify an active profile associated with `auth.uid()`. All business records are restricted to authenticated active users.
- Record actor IDs on financial and audit events.

## VPN paste-import workflow
1. Paste raw panel text.
2. Parse order ID, customer name, package, connection/device type, data allowance, expiry date and HTTPS usage URL.
3. Show editable preview before writing.
4. Resolve existing customer by exact normalized name/phone where available; otherwise create a customer only after confirmation.
5. Detect duplicate order/subscription IDs.
6. Match the extracted package/data to a configured product price. Do not guess the price if no unambiguous match exists.
7. On confirmation, create order + order item + subscription; create payment/ledger receipt only when payment is confirmed.
8. Preserve raw import text and parser version for audit/troubleshooting; avoid logging full usage URLs in general activity logs.

## Initial catalogue
VPN Singapore, 30-day validity, LKR:
- 100 GB — Rs. 160
- 150 GB — Rs. 200
- 200 GB — Rs. 260
- 250 GB — Rs. 300
- 300 GB — Rs. 360
- 400 GB — Rs. 400
- 500 GB — Rs. 500
- Unlimited — Rs. 700
Canva Access — Rs. 300 (cost not yet supplied; profit must remain unknown until cost is entered).

## Delivery phases
1. Establish the dedicated Supabase project and environment secrets.
2. Commit reviewed SQL migrations, indexes, constraints, RLS policies and seed catalogue.
3. Replace Apps Script auth/data adapter with Supabase Auth and typed data access.
4. Convert existing UI to React/Vite while preserving and improving workflows.
5. Add VPN parser preview and transactional order/subscription/payment writes.
6. Build accurate finance ledger, dashboards and period-based reports.
7. Test RLS as anonymous, Shenol, Thenul and unauthorized users; test duplicate imports, partial payments, refunds, expenses and timezone/expiry edge cases.
8. Configure Cloudflare Pages and production environment variables; deploy only after tests pass.

## Current blockers
- Supabase organization was identified as **VEXORA LABS** (organization ID: `akzxgmblnlhbbiydfekj`). Project creation must be confirmed for this organization before creating the dedicated database.
- Need the exact Cloudflare Pages project/domain target before production deployment.
- Existing spreadsheet data migration is not included until a backup/export and field mapping are reviewed.
