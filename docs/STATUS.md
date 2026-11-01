# Current checkpoint: Hodoory 0.2.0

Read [HODOORY-STATUS.md](HODOORY-STATUS.md) for current functionality, tests and blockers. The following is historical.

# Implementation checkpoint 0.1.0

Supabase deployment update: see DEPLOYMENT-2026-11-01.md. Dedicated new project schema, storage policies and five Edge functions are now deployed; frontend hosting, operational secrets/cron, real-user Auth and payments remain incomplete. The lists below describe the original local checkpoint.

## Implemented locally
- Independent Next.js static export, metallic-gold liquid-glass design, Arabic/English RTL/LTR.
- Owner-only name/logo/theme configuration; Standard gold/blue, Premium eight colors.
- Standard 30 active employees/one branch/manual entry; Premium 100/five/photo + GPS API flow.
- Configurable same-day schedules, weekdays, grace, tier/minute/fixed deductions, divisor, absence, overtime toggle/rate/approval.
- Employees, verified-account linking, branch managers, scoped attendance, leave/permission/correction requests and decisions, balances, day/cash bonuses and deductions, waivers.
- Monthly payroll, frozen closed-month totals, reasoned reopen, CSV escaping and browser print/PDF.
- Bilingual handbook and acknowledgment; audit events.
- Support text chat, platform owner access, support staff registration, inbox and assignment.
- Three-day grace and server-side lockout with owner renewal button and employee contact-admin screen.
- Relational private schema, RLS, checked RPC, transactional idempotency and tenant limits.
- Private image Storage policy and upload worker; Storage API 72-hour cleanup worker.
- PWA manifest/service worker; push subscription, dispatcher, attendance/renewal reminder jobs.
- Auth confirmation and password recovery flows.

## Verification
Production static export and TypeScript passed. 24 domain/PostgreSQL-compatible PGlite tests passed, including actual private Storage RLS filtering. Browser review passed for desktop/mobile rendering, language switch, owner-only identity settings, employee leave submission, owner approval and balance update, support text send, and disabled real login before connection.

## Still required before production
- Connect NEW dedicated Supabase account/project, apply schema/storage policies and test hosted Auth/RLS/Storage, run security/performance advisors.
- Choose payment provider, plan prices, currency and billing period. Billing checkout/webhook intentionally fail closed until signed provider verification is implemented.
- Configure email, redirects, VAPID, worker secrets, cron and allowed origins; test deployed Edge functions and actual 72-hour object deletion.
- Real iPhone/Android/desktop install/push/camera/GPS tests and finalized raster PWA icons.
- Actual Free-tier hosted load tests; no hosted capacity number has been measured.
- Dedicated GitHub repository and final Hostinger deployment.
- Final privacy/terms, post-cancellation retention and support-attachment retention.

## Deliberate remaining scope
- Chat text works; screenshot attachments still need upload/view UI and retention selection.
- Owner-configured balances work; automatic monthly accrual/carryover/leave types are not implemented.
- Same-day intervals only; overnight/split shifts need additional policy and tests.
- Standard entry is manual; automatic device integration/import is not included.
- Offline attendance and face recognition/liveness are not included.
- Usage dashboard requires hosted telemetry; never display invented capacity data.
- Downgrade is rejected when caps are exceeded; employee/branch selection/archive workflow remains to complete.
