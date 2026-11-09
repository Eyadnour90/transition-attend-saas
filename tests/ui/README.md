# Real browser integration suite

`ui-e2e.yml` creates a disposable local Supabase stack on a GitHub runner, applies the production schema and builds the actual static Next.js application against loopback endpoints. Chromium uses the real company portal, GoTrue login, REST/RPC and Storage services. Business endpoints are never mocked. Public external browser requests are rejected.

Fixtures: 20 fictional companies, 120 confirmed local Auth accounts, 144 employees before UI mutations. Standard/Premium companies include owners, delegated HR, read-only HR, branch managers and employees. Confirmation is fixture setup, not a test of real email delivery. Trial activation is a local service fixture, not a payment. No hosted Supabase project is linked; no production tenants are modified.

The suite clicks through login/persistence/languages/mobile layout, employee creation, annual leave and global HR approval, partial missions, HR desk assignment/reply/closure, asset handover/return/PDF receipts, camera-photo attendance with simulated inside/outside GPS, all ordinary report cards, Excel/PDF downloads, Arabic Ask Hodoory, advance approval/disbursement, plan limits, expired subscriptions, inactive employees and cross-company read/write denials. Persistence is checked through authenticated RPCs as well as rendered results.

Cloudflare metadata does not exist in the local gateway. Preparation changes only the copied company-portal function's IP identity to a loopback constant. Production function source is unchanged; managed IP detection, public CDN, real payment/email/push delivery and physical camera/GPS accuracy are outside this suite. Local advances record fictional cash delivery only.

Credentials stay in runner temporary files and are masked. Browser traces are disabled to avoid retaining JWT network headers; fixtures and stack status are excluded from artifacts. Reports, screenshots and failure video are retained for 14 days in GitHub Actions. Stack containers and volumes are removed in the final cleanup step.

Run on GitHub using `qa/hodoory-ui-e2e`, workflow dispatch, or the reusable workflow. Local execution requires Docker, Node 22, Python 3, and the exact pinned packages in `scripts/qa-ui/package-lock.json`; follow the workflow steps. The production build helper must never be used for this loopback test build.

## Release-readiness extension

The suite now contains 32 scenarios: the original 16, ten additional customer journeys, two using WebKit with an iPhone viewport, two pricing-tamper cases, and two independent full-month accounting/export cases. WebKit emulation is not a physical iPhone, OS installation/uninstallation, or closed-app push-delivery test.

Additional journeys cover private PDF upload/download/delete, cross-company document denial, oversized and renamed non-PDF rejection, saved/unsaved/stale employee profiles, offline failure and retry, a real committed write whose HTTP response is deliberately dropped, confirmed employee activation through local Mailpit email, password recovery through the real Auth callback, subscriber company creation with failed payment-provider access, and clearing client/PWA state without losing server data. The interrupted-write test executes the real backend before dropping transport; it never returns a mocked successful business response.

Local email confirmation is enabled and messages are received only by the disposable Mailpit sink. A new confirmed subscriber fixture makes 121 pre-seeded Auth accounts; account activation creates another through the actual UI. Email rate limits are increased only in the disposable configuration to accommodate fixtures. Production SMTP deliverability is outside this local test.

Document downloads return authenticated PDF bytes with no-store headers, without exposing signed Storage URLs. The same function source runs locally and in production; no Storage URL adapter is needed. The browser checks actual bytes and denies a new download immediately after deletion.

A green suite supports a controlled HR pilot. It does not certify automated public paid onboarding: current application copy explicitly says Paymob Test mode and no automatic renewal. Live checkout/renewal/refund handling, external email delivery, actual-device closed-app push, and a verified production backup/restore procedure must be independently verified before claiming a complete public paid launch. These are release gates, not assertions that all of those services are broken.


The accounting cases exercise 31 actual checked attendance commands for Standard and Premium, six fixed lateness penalties, four approved overtime hours, a bonus and a decimal deduction. An independently computed net of 11974.75 must match frozen payroll and numeric Excel cells; closed-month mutations must fail. Downloaded Arabic PDFs are rendered with Poppler for visual review. These fixtures and trial activations exist only on the disposable loopback stack.
