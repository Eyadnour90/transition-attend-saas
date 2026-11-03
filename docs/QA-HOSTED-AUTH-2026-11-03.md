# Hosted authenticated QA and worker repairs

This audit used the dedicated HR System project only. Nine explicitly fictional Auth accounts were seeded with temporary in-memory passwords and confirmed email flags. Real password sign-in, signed HTTPS RPCs, token refresh, Realtime and Storage were then exercised. This is **not signup/email-delivery verification** and is not a Supabase Free capacity certificate.

## Confirmed repairs

1. **Maintenance failed on active companies.** A PL/pgSQL record named `e` collided with the reminder query's table alias `e`. The real hosted `daily.reconcile` returned `42702: column reference e.id is ambiguous`. The alias is now distinct. Regression runs maintenance on owner, manager, HR and employee, including repeated execution. The scheduled job subsequently succeeded on the hosted fixtures.
2. **Backfilled absence used today's policy for past dates.** A second regression, run with only the alias repaired, reproduced the historical-policy mismatch. Reconciliation now selects the effective policy for each date; current records are not rewritten.
3. **Expired trial photo upload was blocked too late.** The Edge Function incorrectly allowed paid grace for a trial, uploaded the file, then SQL rejected registration and the catch handler removed the file with a generic 400. Hosted baseline reproduced `400 MEDIA_UPLOAD_FAILED`. The server now rejects before upload with `403 SUBSCRIPTION_BLOCKED`, preserving paid three-day grace and expired-account support uploads. Hosted retest passed and temporary object count stayed clean.

The private SQL repair was applied as `maintenance_alias_and_historical_policy`. `attendance-media` is deployed at version 5 with JWT verification retained. Seven focused regressions and the complete **164-test** suite passed, as did typecheck and the static build. Two pre-existing advisor warnings remain: pg_net extension placement and leaked-password protection configuration; private tables retain deny-direct access.

## Actual hosted coverage

- Standard and Premium onboarding via authenticated HTTP, pending-verification gates, and fixture-only trial activation without payment.
- Employee, manager and HR claims, attendance/own payroll scope, manager peer salary redaction, HR full-roster visibility and cross-company denial.
- HR preliminary deduction approval preserves money; CEO final approval changes it; explicit CEO delegation and revocation work against signed-in HR.
- Exact-nonce bonus replay creates one effect; stale salary form is rejected.
- Disabling an employee revokes access using an already-issued signed session; reactivation restores personal scope. Wrong-password sign-in is rejected.
- Real token refresh and scoped workspace reads. Global logout completed for all nine fixture identities; local sessions cleared and their previous refresh tokens were rejected. Existing access JWTs are not claimed immediately invalid solely from logout.
- Private Realtime subscription and actual `changed` broadcast delivered to the allowed employee. Foreign-company subscription returned `CHANNEL_ERROR`.
- Seventy-two bounded owner/HR/employee workspace HTTP reads at concurrency 1, 3 and 6: zero unexpected errors. p95 approximately 4.94s, 4.58s and 4.89s in this executor/network, respectively. These two small company fixtures do not establish large-company capacity.
- Nine actual synthetic JPEG attendance uploads plus two support uploads succeeded. Anonymous/foreign image reads, Standard attendance uploads, employee logo uploads and fake JPEGs were rejected.
- The 11 files were assigned expired fixture timestamps, then the existing five-minute scheduled worker physically removed every object and metadata row. This accelerates the expiry condition; it is not a real 72-hour elapsed-time test.
- Two additional actual JPEG uploads completed check-in/out using explicitly synthetic in-range coordinates. Outside-radius attempt was rejected without consuming the photo; a used photo could not be reused. No physical camera or device GPS was used.
- Production manifest and all three install-icon PNGs returned 200 with expected MIME types/dimensions and permanent Hodoory app name. Native device installation was not performed.
- Seventeen real HTTP anonymous/unsigned-token guards passed, including billing writer/preparation/proof denial and invalid-HMAC rejection.

Aggregate credential-free evidence: `QA-LIVE-AUTH-2026-11-03.json`, `QA-LIVE-HTTP-2026-11-03.json` and `QA-LIVE-PWA-2026-11-03.json`.

## Sustained audit and limits

Run 41724115944 completed rounds 1–6 and entered the two-hour workload on commit 20cc8c2e909703c0a806db19d3d229f1712ba458. It predates the repairs discovered during hosted testing and must not be used as proof of the repaired source. The next seven-round run includes the new regressions and must be inspected to completion before claiming a new two-hour pass.

Live Paymob transaction creation remains blocked by the documented provider Integration-ID 404. No real collection, automatic recurring billing, Apple Pay or provider callback completion was tested. SMTP delivery and reset-link consumption/expiry, protected UI journeys through secure browser sign-in, actual mobile installation, native camera/GPS and closed-app push remain unverified in this environment. Browser credential entry is limited to the secure handoff; no browser token injection or authentication bypass was used.

## Cleanup

Physical deletion of all 13 uploaded files was verified (11 initial files plus two clock photos). The guarded native fixture-deletion request was aborted before a confirmed result; independent verification still found two marked QA companies, eight employee rows and nine fictional Auth accounts alongside the original real account. These business/Auth fixtures remain pending explicit cleanup confirmation. No alternate deletion route was attempted. Scheduled maintenance is healthy after the repair; latest inspected run at 2026-11-03T22:20:00Z succeeded. The database must not be described as empty.
