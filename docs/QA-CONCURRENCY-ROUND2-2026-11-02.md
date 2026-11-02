# Round two: real database concurrency and test-account cleanup

## Cleanup status — not completed

Eyad authorized removal of the unconfirmed test account (unconfirmed Hotmail address). Read-only guards established: exact operator-verified identity, no verified email, no successful sign-in, no sessions, no memberships, no billing profile or platform role. The original confirmed platform owner is explicitly excluded.

The guarded native Supabase DELETE requested confirmation and expired. A second attempt was aborted before a success result. Independent read-only verification afterwards found the test account still present, Auth users=2, companies=0, original active platform_owner preserved. **Do not claim deletion or zero registered customer accounts.** No alternative API/browser/credential path was used to bypass the native confirmation. Do not retry the canceled operation without renewed user authorization and a completed native confirmation.

## Auth error fix

The public registration/sign-in form previously replaced every provider error with a generic credentials message. Added bilingual known-code handling for unconfirmed email, invalid credentials, rate limits, weak/mismatched passwords, invalid company details and connectivity failures. Unknown provider errors remain sanitized; raw SQL/internal details/credentials are never displayed. This does not confirm email, activate trials or configure payment processing. No emails were sent during tests.

89 automated tests, typecheck and static production build pass. Installed SDK error-code definitions were used. Shared local Supabase schema stubs are now reused by PGlite and the independent concurrency harness without changing production auth.

## Real PostgreSQL concurrency

The Work executor maps only UID/GID zero, so it cannot run PostgreSQL's required non-root process. The pinned embedded runtime was prepared, but local startup was not possible. No OS/root-check bypass was attempted. The benchmark instead runs on a disposable non-root GitHub Ubuntu runner, listening only on 127.0.0.1, using generated local test credentials and no Supabase/Hostinger secrets.

This uses actual distinct PostgreSQL backends and concurrent transactions, unlike management API request batches that serialized. Identity, Storage and Realtime are local SQL stubs; no real Auth HTTP sessions, binary photo uploads, device delivery or payment calls are exercised. GitHub runner timings do not predict Supabase Free performance.

Fixture: 20 companies / 1,300 employee rows. Complete current schema/migrations are loaded into the throwaway cluster. Each stage performs 200 independently keyed monetary writes across the companies:

| Simultaneous connections | Actual distinct backends | Passed writes | p50 | p95 |
|---|---|---|---|---|
| 5 | 5 | 200/200 | 4.91ms | 9.33ms |
| 10 | 10 | 200/200 | 9.89ms | 18.49ms |
| 25 | 25 | 200/200 | 25.67ms | 168.20ms |
| 50 | 50 | 200/200 | 64.86ms | 279.74ms |

Five contention cases passed:

- Fifty simultaneous identical requests with one nonce returned successfully with exactly one monetary effect.
- Two different monetary payloads sharing a nonce produced one success and one `IDEMPOTENCY_MISMATCH`.
- Two employee additions competing for the final active seat produced one success and one `PLAN_LIMIT`.
- Payroll close racing a bonus produced a frozen snapshot consistent with the actual ledger. In this run both commands succeeded with the adjustment included before closure; the harness also permits the expected `MONTH_CLOSED` ordering. Existing deterministic tests cover writes after closure.
- Twenty-five simultaneous attendance attempts sharing one photo metadata id produced one success, 24 expected rejections and one stored attendance record. No actual image was uploaded.

PostgreSQL 18.6; the disposable local cluster was removed at completion. All results, including exact scopes and timings, are retained in `qa-round2-concurrency-results.json`.

The `sql-concurrency` job is now a required predecessor of the existing Hostinger deployment job. It has read-only repository permissions and no deployment/database secrets. Runtime packages and transitive resolution are pinned in `scripts/qa-runtime/package-lock.json`; benchmark source is `scripts/qa-real-concurrency.mjs`. It rejects root execution, existing data directories and remote connections.

## Publication and limits

GitHub Actions [run 41513785756](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/41513785756) succeeded for `c796f50e9c52cabea235d6023329d2d8d1d1aafd`: concurrency job 125512002514, deploy job 125512196340. The latter passed 89 tests, typecheck, static build, verified TLS upload and matching public HTTPS release marker.

This is stronger transaction-race evidence, not a certificate for cloud concurrent capacity. Real Supabase authenticated clients, photo upload bandwidth, dense workforce history, Realtime fan-out, mailbox delivery and mobile notification/install acceptance remain open. The Hotmail deletion remains blocked on confirmation as described above.
