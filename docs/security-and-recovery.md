# Hodoory security and recovery review — 2026-11-09

## Verified production configuration

- Canonical Standard/Premium amounts are calculated in PostgreSQL: 69900/99900 EGP minor units. Browser values are not price authority.
- The active checkout/enrollment handlers use the stored attempt for the provider intention. Exact order, integration, mode, currency and amount must match before activation. Provider callbacks require HMAC verification.
- Active deployed checkout/enrollment/webhook handlers were retrieved and compared with the repository source; enrollment shared files differ only in final newlines.
- 48 private business tables have RLS enabled. No anonymous execute grants on the audited core business/billing RPCs. All four production Storage buckets are private.
- Dependency audit of production dependencies returned zero known advisories at the time of review. This is a point-in-time dependency scan, not a penetration-test certificate.
- Browser headers include CSP, nosniff, SAMEORIGIN, Referrer-Policy and Permissions-Policy. CSP still permits inline scripts for the current static Next.js export; removing this needs build-generated script hashes and a separate compatibility test.

## Remaining settings and scope limits

- Supabase organization is on Free. The security advisor reports leaked-password protection disabled. Its managed HIBP protection requires Pro or above; no paid upgrade was made.
- The pg_net extension is recorded in public and is not relocatable; its implementation functions are in net. Do not drop/reinstall it blindly: workers depend on it. The advisor warning remains open.
- Connector database access does not expose managed-backup history, SMTP configuration, or Auth password/rate-limit settings. Those settings have not been certified by this review. No additional Google sign-in is required for repository work.
- External production inbox delivery has NOT been verified. The attempted third-party temporary-mail approach was rejected before any account or message was created. Never replace this with another external recipient without resolving that restriction.
- Real payment and physical mobile GPS tests remain deferred by the owner.

## Regression coverage

- The browser pricing tests change the displayed price to 1, inject forged amount/currency/price fields into actual enrollment HTTP requests, and verify the original server amount and stored ledger plan.
- They run the real local Auth, Edge handlers, SQL and order binding. Only the remote payment-provider boundary is synthetic; the actual Paymob service receives no request or charge.
- A forged 1 EGP final callback is rejected without creating trial claims or confirming the account. Unit coverage also exercises 2 EGP, swapped-tier prices, fractional amounts, excess amounts, replay and reversals.
- The restore drill exports the real disposable Supabase PostgreSQL database with pg_dump and captures actual Storage object bytes separately. It encrypts the package with AES-256-GCM and checks that altered ciphertext fails authentication.
- Restoration targets a separate empty database in the same disposable cluster. Row counts/content digests, private-table RLS and public routine grants are compared. A Storage sentinel is actually removed, restored from the encrypted package and verified by SHA-256.
- Same-cluster recovery depends on the existing roles/extensions. It does not demonstrate region-loss recovery, production backups or a working offsite schedule. No customer backups, Auth links, encryption keys or raw database dumps are uploaded as CI artifacts.

## Production backup acceptance criteria

A successful CI drill alone does not enable live backups. Before claiming production backup coverage:

1. Select a private offsite destination outside public web hosting directories, configure separate backup credentials and encryption-key storage, and define retention/RPO/RTO.
2. Export schema/data plus the required Auth state using supported tools. Back up actual Storage files and metadata separately; database backups alone do not contain their bytes.
3. Save functions, migrations, Auth/SMTP settings and secret references. Do not place secrets in Git or public artifacts.
4. Monitor completion, archive age and size. Alert on missing, corrupt or failed backups.
5. Rehearse recovery into a separate project with the required roles/extensions/settings, then test actual login, tenant isolation, files and payroll there. Never overwrite production as a test.
6. Verify deletion/retention behavior for attendance photos and HR documents independently.

References:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection
- https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public
