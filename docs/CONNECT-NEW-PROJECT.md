# New project connection runbook

Do not deploy to the currently connected Supabase account.

1. User creates/signs into the NEW account and connects it. Confirm project ID, organization and Free plan against the user's intended dedicated project.
2. Inspect the new project's empty inventory and Auth settings, check current docs/changelog. Keep attend_private out of exposed schemas.
3. Use actual CLI --help. Generate files with `supabase migration new attend_platform` and `supabase migration new attend_storage`, then copy reviewed schema.sql/storage.sql into the CLI-generated filenames. No invented timestamped migrations are supplied here.
4. Apply only to that new project; run hosted security/performance advisors and real Auth tenant tests.
5. Confirm Eyad's verified auth user ID and register it in attend_private.platform_staff as the sole active platform_owner through trusted operator SQL. Never bootstrap from user-editable names/metadata.
6. Set .env.local from .env.example using only the new project's URL/publishable key. Configure HTTPS site URL, auth callback, recovery redirect and production email sender.
7. Edge-only secrets: APP_ORIGINS, MAINTENANCE_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT. Use Supabase runtime server keys. Never expose service-role keys in NEXT_PUBLIC variables or public_html.
8. Deploy attendance-media, maintenance, push-dispatch and eventually the approved payment provider. Billing stubs return 503 deliberately.
9. Configure cron every five minutes for maintenance/push, invoking via a Vault-held secret. Verify image expiry denies reads at 72 hours and cleanup actually removes objects through Storage API.
10. Complete signed payment webhooks, verified product/amount/currency checks, replay tests, owner-only checkout and grace/block/renewal tests.
11. Test real devices and Free-tier limits, connect dedicated GitHub source, build and upload out/ to Hostinger. Do not upload SQL, Edge secrets or source configuration to public_html.
