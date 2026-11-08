# Real browser integration suite

`ui-e2e.yml` creates a disposable local Supabase stack on a GitHub runner, applies the production schema and builds the actual static Next.js application against loopback endpoints. Chromium uses the real company portal, GoTrue login, REST/RPC and Storage services. Business endpoints are never mocked. Public external browser requests are rejected.

Fixtures: 20 fictional companies, 120 confirmed local Auth accounts, 144 employees before UI mutations. Standard/Premium companies include owners, delegated HR, read-only HR, branch managers and employees. Confirmation is fixture setup, not a test of real email delivery. Trial activation is a local service fixture, not a payment. No hosted Supabase project is linked; no production tenants are modified.

The suite clicks through login/persistence/languages/mobile layout, employee creation, annual leave and global HR approval, partial missions, HR desk assignment/reply/closure, asset handover/return/PDF receipts, camera-photo attendance with simulated inside/outside GPS, all ordinary report cards, Excel/PDF downloads, Arabic Ask Hodoory, advance approval/disbursement, plan limits, expired subscriptions, inactive employees and cross-company read/write denials. Persistence is checked through authenticated RPCs as well as rendered results.

Cloudflare metadata does not exist in the local gateway. Preparation changes only the copied company-portal function's IP identity to a loopback constant. Production function source is unchanged; managed IP detection, public CDN, real payment/email/push delivery and physical camera/GPS accuracy are outside this suite. Local advances record fictional cash delivery only.

Credentials stay in runner temporary files and are masked. Browser traces are disabled to avoid retaining JWT network headers; fixtures and stack status are excluded from artifacts. Reports, screenshots and failure video are retained for 14 days in GitHub Actions. Stack containers and volumes are removed in the final cleanup step.

Run on GitHub using `qa/hodoory-ui-e2e`, workflow dispatch, or the reusable workflow. Local execution requires Docker, Node 22, Python 3, and the exact pinned packages in `scripts/qa-ui/package-lock.json`; follow the workflow steps. The production build helper must never be used for this loopback test build.
