# Vexora Labs CRM

A Vite/React/TypeScript browser app backed by Supabase Auth, PostgreSQL row-level security, RPCs and Edge Functions. Production is deployed to Cloudflare Pages from `main`. The legacy Apps Script files are not the active application; do not deploy them.

## Develop and verify

- Use Node.js 22 (current supported patch) and npm with the committed lockfile.
- Copy `.env.example` to `.env.local`; use **only** the project URL and publishable key for the browser. Never expose a service-role key, password or access token.
- Run `npm ci`, `npm test`, `npm run build`, and `npm run dev`.
- Use a separate non-production Supabase project with synthetic fixtures for write tests.

## Releases and recovery

Review a PR and a successful build before merging. The production workflow must test and build the checked-out revision before deploying. A frontend rollback uses the last known-good deployment in Cloudflare Pages; do not roll back database changes blindly. Confirm that that frontend is compatible with the current database schema.

Database migrations and Edge Functions are reviewed separately. See [the release runbook](docs/RELEASE_RUNBOOK.md) and [owner bootstrap guide](docs/CEO_ACCOUNT_BOOTSTRAP.md). Never run historical bootstrap migrations blindly on a populated project.

Do not add customer information, subscription URLs, finance records, real credentials, or production screenshots to this repository.
