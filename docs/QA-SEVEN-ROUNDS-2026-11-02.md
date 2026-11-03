# Hodoory seven-round adversarial audit — 2026-11-02

**Status: all seven rounds passed; final two-hour evidence retrieved on 2026-11-03.** No result below claims zero vulnerabilities or Supabase Free capacity. All business identities/tenants used for destructive and concurrent tests were fictional, in disposable databases or rollback-only transactions.

## Execution status

| Round | Executed coverage | Result |
| --- | --- | --- |
| 1. Authorization | Direct reads against every private table; privileged service wrapper denial; forged foreign employee/branch IDs; receipt replay by another actor; manager branch/payroll restrictions; forged metadata and Realtime topics; existing media revocation suite | Passed |
| 2. Adversarial input | 1,160 invalid monetary commands; malformed dates/times/JSON; literal HTML/SQL-looking strings and forbidden extra properties; real tiny JPEG/PNG/WebP samples versus SVG/HTML, fake headers, truncation, invalid dimensions and size limits | Passed after image hardening |
| 3. Failure recovery | Lost acknowledgement after actual local DB commit, retry after simulated reload, offline-before-commit, blocked browser storage, refresh failure after commit, rejected-write behavior and actor-separated pending nonces | Passed after delivery fix |
| 4. Conflicting operations | Real PostgreSQL at 5/10/25/50/100/200 distinct connections, 2,000 writes per stage, eight contention scenarios including stale employee forms, 50 concurrent approvals and overlapping leave decisions | Passed after stale-form protection |
| 5. Current identity | Changed Auth email, removal of email confirmation, role downgrade/deactivation against an already-known user identity, revoked support access; plus existing company-entry/platform tests | Passed after current-identity guard |
| 6. Independent accounting | 10,000 deterministic attendance cases compared against an integer-rational oracle and the actual SQL calculation; 2,000 random monthly payroll ledgers and frozen snapshots; negative half-cent rounding | Passed after decimal fixes |
| 7. Sustained workload | 7,200 real wall-clock seconds; 20-worker bursts of 100 mixed operations every ten seconds, about ten operations/second average; half reads, other operations bonus, requests, attendance and local support | Passed — 72,000 operations, 7,200.00048 seconds, zero unexpected failures |

The completed isolated audit run is **41528556278**, job **125563066540**, branch `qa/seven-round-audit`, source commit `efdc8fe76c99ddf0ea995c4e2d3a51201c496f31`. Its workflow executes all seven rounds sequentially. Run **41527327249** was superseded after repairing test-runtime shutdown; do not use the cancelled run as the final soak result.

## Demonstrated defects fixed

1. **Successful write followed by failed refresh looked like a failed save.** The modal could remain open, allowing a second monetary submission with a new nonce. Committed writes now close their form immediately; refresh failure is reported as saved-but-not-refreshed. The UI explicitly asks for Refresh without resubmitting. Pending command identities retain an in-memory fallback if browser storage is blocked; persistent retry identity continues to survive a simulated reload when storage is available.
2. **Old employee forms could overwrite newer data.** A salary change or an approved leave balance could be reset by a previously opened form. Employee edit forms now include the original employee snapshot. SQL compares it under the existing tenant lock and rejects stale changes with `STALE_EMPLOYEE`. Receipt replay precedes this guard so lost acknowledgements remain recoverable. Older clients which omit the optional guard retain their previous behavior; the deployed new UI sends it for edits. This is conflict protection, not an authorization substitute.
3. **Current Auth identity was not rechecked for tenant membership.** Existing membership could survive a changed Auth email or removal of confirmation. Tenant role checks now require a currently confirmed user whose email matches the invited employee record. Platform roles also require current confirmation. Product role/deactivation and media permission checks continue to apply at read/write time.
4. **Image validation trusted short magic prefixes.** Header-only JPEG/PNG/WebP input could pass. The upload path now checks bounded dimensions and structural markers/chunks; PNG chunk CRCs and WebP length/frame consistency are validated. Compressed inputs are capped at 4,096 pixels per axis and 16 million pixels, in addition to existing byte limits. Animated WebP is rejected. The server still does not perform a complete image decode or face/liveness attestation; structural validation does not prove a fresh human selfie.
5. **Intermediate rounding differed by a cent at some boundaries.** The independent oracle first failed JavaScript case 431, and subsequently SQL case 3329. Client attendance arithmetic now uses exact decimal rationals. SQL multiplies exact values before the final division and rounds once. Randomized comparisons now agree; negative half-cent rounding also matches PostgreSQL. Production had zero attendance records before applying the change, so there was no historical ledger to recalculate.

## Actual concurrency evidence

Production-gate run **41528572113**, SQL job **125562569143** passed with 2,000 seeded companies / 130,000 employee rows and **12,000 successful writes**, zero unexpected stage failures. Distinct backend counts exactly matched requested concurrency. p95 at 200 connections was **803.66 ms** on the isolated runner, not live network latency.

Eight contention cases passed:

- 200 same-nonce submissions returned successfully with one monetary effect.
- A conflicting payload sharing a nonce was rejected.
- Two additions competing for one active employee seat yielded one acceptance and one plan-limit rejection.
- Payroll close versus an adjustment produced a consistent frozen ledger.
- 100 submissions sharing one photo metadata ID yielded one attendance record and 99 expected rejections. No camera image was uploaded in this case.
- Two stale employee forms yielded one acceptance and one stale-form rejection.
- 50 approvals of one leave request yielded one approval and one balance debit, with 49 expected rejections.
- Two overlapping leave approvals yielded one acceptance and one overlap rejection.

See `QA-SEVEN-CONCURRENCY-2026-11-02.json` for aggregate metrics. Test fixtures and cluster were removed after the short concurrency run.

## Hosted and HTTP verification

Two dedicated-project migrations were applied: `current_identity_and_stale_employee_guards` and `exact_decimal_attendance_accounting`. The updated `attendance-media` Edge Function is active at version 4, with JWT verification retained. Five new hosted rollback checks passed for stale edits, preserved salary, changed/unconfirmed identities and decimal calculation.

Thirteen bounded real HTTP probes passed: anonymous workspace/identity/commands/service wrappers/media/checkout, unsigned-JWT workspace/media/Auth, unauthorized maintenance/push and unconfigured webhook. Auth rejected the unsigned token with HTTP 403 and `bad_jwt`; REST/Edge guards used 401. The webhook remains deliberately unavailable (503); this is not a payment integration success. Raw aggregate statuses: `QA-SEVEN-HTTP-2026-11-02.json`. No real account, signed session, payment or image was created by these probes.

After the rollback scenario, production still had **one confirmed platform owner/Auth user and zero companies, employees and attendance records**. No old Supabase project was used.

## Test-runtime issue found during publication

The initial main deployment gate failed while the disposable PostgreSQL server was stopping (`57P01`, connection terminated by administrator); the frontend deployment correctly did not run. The pg pool's end acknowledgement can precede its final socket-removal event. The QA harness now tracks public connect/remove events and drains actual clients before server shutdown, records background errors, and prints failure diagnostics before cleanup. Two focused regression tests reproduce the early-end case. The corrected gate completed successfully. This was a QA-runtime lifecycle issue, not evidence of a production account/data failure.

The final production gate passed **123 tests**, typecheck, the static build and verified FTPS/HTTPS publication. Deployment job **125563194500**, run **41528572113**, confirmed the release at `https://app.hodoory.com`. Local typecheck/build also passed.

## Long-run acceptance and remaining limits

Round 7 must not be marked passed until the final log contains `passed: true`, `soak.completed: true`, `soak.elapsedSeconds >= 7200`, zero unexpected failures and `localClusterRemoved: true`. Read/write receipt counts must agree and no duplicate employee/day records may exist. The test records per-minute p95, database bytes, backend count and **Node harness RSS**, not PostgreSQL server memory. A 500 MB database guard stops runaway growth.

The fixture contains 2,000 companies; sustained writes exclude the company whose payroll was deliberately closed during the contention tests. Initial 130,000 employee rows may include an extra inactive/active-seat replacement row after testing seat competition. Synthetic SQL identities, Auth/Storage/Realtime stubs and local photo metadata are explicit: this does not measure real Supabase Auth concurrency, photo transfer/deletion throughput, SMTP delivery, payment, GPS, camera permissions or mobile PWA behavior. Real password-reset token reuse/expiry and mailbox delivery remain unverified. Already-issued signed media URLs remain valid for their short lifetime; new-read permission checks do not retroactively revoke those bearer URLs. Supabase JWTs can remain valid until expiry after logout; this round does not add an `auth.sessions` revocation check or claim immediate invalidation of every signed-out token. Current product membership/role/identity revocation was tested independently.

Security advisors still report private RLS-enabled tables without direct policies (intentional deny-direct access), `pg_net` in public, and disabled leaked-password protection. No unchecked grants or extension catalog edits were made. Remediation references: [private-table RLS](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [extension schema](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public), [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

The final log reported `passed: true`, `soak.completed: true`, `elapsedSeconds: 7200.000482654`, 36,000 writes, 36,000 reads, zero unexpected failures and `localClusterRemoved: true`. It contains 120 samples; the final sample at 7,145 seconds recorded p95 46.08 ms and database size 212,309,695 bytes. Full aggregate evidence is in `QA-SEVEN-SOAK-2026-11-02.json`. This completed soak used the source commit above, before the subsequent HR/waiver feature; the new feature has separate functional and concurrency validation. These are isolated runner results, not certification of hosted Supabase Free capacity.
