# Owner account security and guarded catalogue operations

## Activating two-step verification (each protected owner)

1. Sign into the CRM with your own existing account.
2. Open **Settings → Two-step verification → Set up authenticator**.
3. Scan the locally displayed QR code using your own authenticator app. Enter its current six-digit code in the CRM.
4. Confirm that the setup is verified. Sign out and sign in again to check that the authenticator challenge works. Keep another authenticated session available until that check succeeds.
5. Add a backup authenticator on a device you control. Supabase application Auth does not provide recovery codes; use an additional independently available TOTP factor. Never share QR codes, setup keys, verification codes or session tokens.

Unenrolled protected owners retain existing access so they can activate protection themselves. After a protected owner verifies a factor, CRM database authorization requires a valid live session with AAL2 and a signed AAL2 claim. This is staged enforcement, not automatic enrollment. The prior two protected identities remain bound by database ID. If all authenticators are lost, contact the project owner privately for a verified recovery procedure; never remove another owner's MFA without their explicit confirmation.

TOTP is available on the current Free plan. Supabase's provider-managed leaked-password protection is a paid Pro-and-above feature. No upgrade has been made. Existing employee password strength checks still apply.

## Catalog and sensitive fields

New sales derive stored unit cost from the current catalog on the server. Historical item cost snapshots remain unchanged. Product management uses guarded atomic save/version and archive/restore RPCs. Sales-only views receive an explicit selling-data projection without internal cost columns. CEO reports retrieve historical costs through a protected scoped RPC. Customer creation metadata is server-controlled; existing metadata is preserved.

The VPN parser has one current import route; the retired legacy route cannot be executed by clients, and the current route recognizes the Sri Lankan IP add-on from both the package field and provider template line.

## Deployment order

Deploy the MFA-compatible authorization guard only after verifying current protected owner enrollment status (or the compatible challenge UI is already deployed). Add guarded cost and catalog RPCs and immutable customer metadata first. Build and release compatible frontend projections and archive RPC. Only after verifying the production assets, apply the final catalog DML and cost SELECT restrictions. Do not edit data to reconcile historical records automatically. Tests use synthetic fixtures and explicit rollback.
