# Third security and contention review — 2026-11-02

## Confirmed privacy defects and fix

The Storage authorization function had an uploader-id shortcut. A former uploader could still satisfy it after their employee was disabled or their email changed and membership was removed. Support attachment authorization also accepted the ticket creator without requiring a current tenant membership. These are authorization defects demonstrated with fictional fixtures; no actual customer exposure was observed, and there were no customer tenants/employees in the dedicated project.

Three pre-fix tests fail: disabled attendance uploader, removed membership after email change, and disabled support-ticket creator. After the first guard, further testing showed attendance history should follow the current employee binding rather than the original uploader's Auth identity: a replacement verified identity must see the same employee's history, and a former identity reassigned to another employee must not see the previous employee's photographs.

`supabase/media-revocation.sql` now requires:

- Current tenant role/membership for attendance media; own-media permission is tied to the current membership's employee id, not the old uploader id.
- Current company membership for a ticket creator's support attachment access. Active company owners and checked platform support assignment retain their intended access.
- Existing expiry, subscription, manager-branch and platform-owner rules continue to apply. No public endpoint or additional authorization grant was introduced.

Applied the reviewed guards to the dedicated project via native migrations. Six new regression groups pass, covering the three failures, foreign-company/support-assignment filtering, identity replacement/reassignment and the reproducible hosted rollback scenario. The hosted scenario passes ten explicit positive/negative permission checks; all synthetic identities, tickets, messages and media metadata roll back. No Storage object rows/files were inserted on the hosted service.

Raw hosted aggregate: `qa-round3-hosted-media-results.json`. Local before/after test execution confirmed failure before the guard and success afterwards. Local unit tests use a Storage table stub with real RLS checks; the native smoke test exercises the actual checked authorization function, not a live signed-URL HTTP download.

## Signed-link limit

The fix governs new RLS-authorized reads and new signed-link requests. It does not revoke copies already downloaded or retroactively invalidate an already issued bearer signed URL before its configured expiration. Current client attendance/support preview links are short-lived (60 seconds); branding links use 300 seconds. Do not describe this as instantaneous revocation of every old download link.

## Larger actual database concurrency

The isolated GitHub PostgreSQL fixture was expanded from 20 to 40 companies, from 1,300 to 2,600 employee rows, and to 100 concurrent connections. Five stages execute 400 independently keyed monetary writes each, for 2,000 total. Distinct backend counts verify actual simultaneous connections rather than serialized management requests.

| Connections | Distinct backends | Successful writes | p95 |
|---|---|---|---|
| 5 | 5 | 400/400 | 12.64ms |
| 10 | 10 | 400/400 | 23.18ms |
| 25 | 25 | 400/400 | 68.51ms |
| 50 | 50 | 400/400 | 304.21ms |
| 100 | 100 | 400/400 | 643.57ms |

All contention cases pass: 100 identical simultaneous submissions create one monetary effect; conflicting payload/nonces are rejected; the last active seat is allocated once; a payroll-close race preserves its snapshot (the adjustment-after-close ordering rejected with MONTH_CLOSED in this run); 50 attendance attempts with one photo metadata id create one record and 49 expected rejections.

Raw aggregate: `qa-round3-concurrency-results.json`. PostgreSQL 18.6 ran on a disposable loopback-only GitHub runner and the cluster was removed. Identity claims, Storage and Realtime remain local SQL stubs; there were no real image uploads, device capture, cloud JWT issuance, payment calls or email sends. Runner latency is not a benchmark for Supabase Free, and this is not a full penetration test.

## Verification and remaining findings

95 automated tests, typecheck and static export pass locally. The deployment workflow requires the real-concurrency job to pass before deployment. Hosted cleanup verification: Auth users=1, synthetic QA identities=0, companies=0, employees=0, media metadata=0; the original platform owner remains. Recent two-hour worker sample had zero failures. The previously authorized Hotmail deletion remains completed; no new customer account was created.

Supabase advisors still report the previously documented `pg_net` extension placement warning and disabled leaked-password protection. Private tables intentionally have RLS without direct client policies because access is through checked RPCs; no direct grants were added to silence those informational notices.

- [Password security](https://supabase.com/docs/guides/auth/password-security): leaked-password protection is available on Pro and above. No paid upgrade or Auth-setting change was made without user authorization.
- [Extension placement advisory](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public): no unsupported extension catalog edit or risky relocation was attempted.

Real cloud authenticated burst traffic, full photo transfer, dense workforce archives, mailbox delivery and device notification/install acceptance remain open gates. Web camera/GPS checks and fresh-upload metadata are not cryptographic proof that an image or location cannot be spoofed. This review reduces demonstrated risks; it cannot establish that no vulnerabilities exist.

## Release

GitHub Actions [run 41518783889](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/41518783889) succeeded for source commit `3aee842afb07353b0cd09998f4afd7299f1b1ec1`. Concurrency job 125529099000 and deployment job 125529302447 passed, including 95 tests, typecheck, static build, verified TLS upload and matching public HTTPS release marker. The hosted permission guard was applied and its ten-check rollback scenario passed independently.
