# Authenticated Free-tier capacity test plan — still pending

Functional scale has now reached 100 companies / 6,500 staff locally and in a hosted rollback transaction. Public anonymous pressure reached concurrency 20. Neither is a real authenticated concurrency benchmark; see `QA-100-COMPANIES-2026-11-02.md` for executed evidence, timings, the 55s batch timeout and scope limits.

Next expanded round: complete local journeys reached 500 companies / 32,500 staff / 45,000 writes. Hosted bulk-volume stages passed 200 companies with 55,616 history rows and 500 with a sparser 14,816-row sample; both 500-company dense-history attempts exceeded their deadline. A pending-push partial index was measured and applied. See `QA-500-COMPANIES-2026-11-02.md`; do not relabel these SQL stages as authenticated concurrency certification.

Further round reached 1,000 companies / 65,000 staff / 90,000 local business writes. Hosted sparse-history bulk stages passed 750 and 1,000 companies. New integer-policy guards prevent saved settings from breaking later attendance, and automatic refresh invalidations are now bounded/coalesced. See `QA-1000-COMPANIES-2026-11-02.md`; dense archive and real authenticated concurrency remain open gates.

Real transaction concurrency subsequently passed on an isolated PostgreSQL GitHub runner: 5/10/25/50 distinct backends, 200 writes per stage plus five contention cases. This is actual DB concurrency but still uses synthetic SQL identity claims and local Storage/Realtime stubs. It does not close the Supabase authenticated HTTP/device capacity gate. See `QA-CONCURRENCY-ROUND2-2026-11-02.md`.

Third round: expanded to 40 companies / 2,600 employee rows and 5/10/25/50/100 actual database connections, 400 writes per stage (2,000 total). Fixed demonstrated media revocation/current-employee-binding authorization defects; 95 automated tests and ten hosted rollback permission checks passed. See `QA-SECURITY-ROUND3-2026-11-02.md` and its signed-URL limitation and remaining security/configuration gates.

Local PGlite tests verify rules/isolation, not hosted capacity. Use the NEW dedicated staging project with fictional tenants and separate employee tokens, never an existing operational system.

Stages: 100/300/500/1000 total staff across companies within 30/100 caps, plus 10/25/50/100 real check-in writes in one minute. Separate signup/email rate tests from existing sessions. Mix Standard manual writes, Premium photo + GPS commits, requests, payroll and support.

Measure p50/p95/p99 latency, unexpected error rates, duplicate effects, CPU/memory/connections, DB bytes, Storage bytes, egress, Edge calls and notification volume. Simulate twelve months of records and a rolling 72-hour picture window including cleanup delay. Deleted pictures do not refund consumed egress.

Proposed acceptance thresholds: p95 business writes <2s excluding device capture/upload/network, zero duplicate monetary events, <0.1% unexpected failures, zero cross-tenant disclosure. Agree final criteria after baseline. Select a safety margin below the last passing stage. Add quota early warnings at 60% and 75%, plus latency/error alerts.

Publish a safe onboarding cap only after actual measurement. Supabase compute changes can cause downtime; upgrade ahead of saturation outside attendance peaks.

Fourth round reached **2,000 companies / 130,000 staff** in complete local journeys: 180,000 business writes and 84,000 checks passed. Real isolated PostgreSQL concurrency reached **200 distinct connections**, 2,000 writes per stage, **12,000 total** with no unexpected failures; 84 representative browser page transitions and key forms were exercised. A residual platform-branding presentation defect was fixed. See `QA-2000-COMPANIES-2026-11-02.md` and its aggregate metrics JSON. This expands functional and isolated DB evidence; it does not certify Supabase Free capacity or real Auth/device/payment throughput.

Seven-method adversarial round: authorization matrix, 1,160 malformed monetary commands, structural image validation, acknowledgement-loss retries, stale employee forms, current Auth identity revocation, 10,000 oracle-checked attendance cases and 2,000 monthly ledgers. Five demonstrated application defects were fixed; thirteen real anonymous/unsigned-JWT HTTP probes and five hosted rollback checks passed. Actual concurrency again passed 12,000 writes through 200 connections, with eight contention cases. A sequential two-hour mixed-workload run is **in progress**, not yet certified: see `QA-SEVEN-ROUNDS-2026-11-02.md` for current run/job and acceptance criteria.
