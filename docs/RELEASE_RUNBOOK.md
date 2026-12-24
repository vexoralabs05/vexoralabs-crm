# Release and recovery checklist

## Before production

1. Record the current frontend commit and deployment ID; confirm database backup/restore capability and check current migration history. Export metadata only for comparison; never commit customer data.
2. Compare recorded migration names and schema signatures with Git. Production contains manually applied historical migrations whose remote timestamps differ from source filenames. Reconcile deliberately; never infer equivalence from timestamp alone or run an unconditional `supabase db push`.
3. Apply new reviewed, additive migrations in a separate staging project first; test protected owner access, employee with no access, read-only access, scoped mutations, denied cross-account access, and business invariants using synthetic records. Test rollback explicitly. Preserve current owner bindings and financial history.
4. Verify the build, automated tests, dependency audit, and production environment configuration. Ensure Cloudflare Pages secrets include the publishable key and project URL only; privileged credentials remain server-side.
5. Apply backward-compatible migrations to production and verify existing counts/invariants. Deploy compatible Edge Functions, then merge/deploy the reviewed frontend. For changes that are not backward-compatible, plan a maintenance window and obtain approval.
6. Open the live site and confirm asset revision, headers, sign-in for authorized accounts, navigation and the changed workflow. Confirm ordinary staff cannot access privileged endpoints. Don't use actual customers or publish private test messages.

## If a release fails

- Stop subsequent rollout steps. Record the failing step, revision, migration names and sanitized diagnostic logs.
- For a frontend-only failure, restore the last known-good Cloudflare Pages deployment if it is compatible with the current schema. Otherwise deploy a reviewed forward fix.
- For database problems, prefer an explicit additive repair; do not delete business data, drop relations or restore over live records without reviewing the impact and receiving authorization. Confirm backup coverage and recovery point.
- For suspected credential exposure, restrict access, preserve relevant incident evidence, and arrange credential rotation with the owner; do not log secrets.
- Monitor error rate, API latency, connection utilization, memory, disk and database health. Missing CPU samples indicate incomplete observability, not necessarily resource exhaustion. Verify any alert against the actual project metrics.

## Ongoing controls

- Restrict main branch writes and require PR review/build checks where repository permissions allow; document any unavailable settings.
- Keep staff permissions least-privileged, owner identities protected, and test onboarding with synthetic accounts in staging.
- Owner MFA enrollment requires the owner's cooperation; do not enforce mandatory MFA ahead of successful enrollment of both owners.
- Review dependency advisories regularly, retention jobs, and restore readiness. Keep the legacy Apps Script deployment disabled/retired after verifying whether it still exists.
