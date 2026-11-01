# Dedicated Supabase deployment checkpoint

Target: HR System connection / Transition organization (Free) / transition-attend-saas.
Project reference: pemnpcomfhlbflxkaiur. Region: eu-west-1.
No requests were made against the old Supabase connection.

## Applied and verified
- attend_platform, attend_storage and attend_foreign_key_indexes migrations applied successfully.
- 20 private application tables, all with RLS enabled and direct client table grants revoked.
- Three private image buckets. Uploaded attendance files expire in access checks after 72 hours; physical deletion requires the maintenance worker schedule below.
- Deployed attendance-media (JWT required, plus verified getUser), maintenance and push-dispatch (independent secret authentication), billing-checkout (JWT required) and billing-webhook.
- Billing functions deliberately refuse payment processing until a provider is configured.
- Hosted transaction smoke test: own-company RPC works; cross-company access denied; direct authenticated table reads denied; service RPC denied to browser role; Standard theme limit enforced; expired tenant returns no employee rows. Test company/auth rows rolled back, no customer fixtures retained.
- 24 local tests and TypeScript passed. Static export built with the new project's publishable key only. No service-role key was downloaded or embedded.
- Security advisor: informational RLS-enabled/no-policy notices only, expected for private RPC-only tables; no warning/error findings. See https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy .
- Performance advisor: missing foreign-key indexes corrected; remaining unused-index notices are expected on an empty project. See https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index .

## Not yet configured / not claimed live
- GitHub connection returned zero accessible repositories. No source has been pushed.
- Hostinger domain and upload destination have not been identified. No frontend has been published.
- Project Auth has zero real users. Eyad platform-owner role has not been assigned; requires his verified application user ID, not a guessed email.
- Auth site URL, callback/recovery URLs and production SMTP require the final public origin.
- APP_ORIGINS, MAINTENANCE_SECRET and VAPID keys/subject require secure Dashboard secret entry. Current integration exposes no secret-setting or Auth-settings tool. No secrets should be sent in chat.
- Cron has not been scheduled. Image cleanup and push delivery are NOT operational until secure worker secrets and schedules are configured and tested.
- No end-to-end real-user Auth, real object deletion, signed-in photo upload, mobile device or capacity load tests have been completed.
- Payment provider, Standard/Premium prices, currency and period remain undecided. No automatic paid subscription onboarding is active.

## Reproduce source / configure
Apply schema.sql, then storage.sql, then performance.sql on a fresh dedicated project, or replay hosted migration history. Do not reapply create statements to the existing project.
Use the CLI-generated migration filenames when preparing local migration history; no handwritten timestamp filenames are included.
The public frontend env includes only this new project's URL and publishable key; runtime/private secrets are excluded.
Run node scripts/hosted-probe.mjs for unauthenticated HTTP checks using local frontend env.
