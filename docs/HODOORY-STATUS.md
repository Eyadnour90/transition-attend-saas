# Hodoory checkpoint — 2026-11-01

Source: Eyadnour90/transition-attend-saas. Backend: dedicated HR System connection, project pemnpcomfhlbflxkaiur. No old Supabase account operations.

## Delivered
- Hostinger frontend at https://app.hodoory.com, initially uploaded manually, now automatically deployed from main with GitHub Actions. Repository FTP secrets stay inside the upload step. Verified FTPS uses the provider certificate identity hstgr.io on the exact hPanel IP; no plaintext fallback or remote pruning. See HOSTINGER-AUTODEPLOY.md.
- Approved landing layout: introduction on the left and both plan cards on the right at desktop sizes; compact stacked mobile layout. Self-hosted El Messiri Arabic font throughout the app, with bold headings and unchanged Latin glyph fonts. Tour errors render directly above the tour button.
- Temporary Hodoory / حضوري brand; Developed by Transition retained. Company-owner branding permissions unchanged.
- Bilingual neutral/gold two-card pricing page: Standard EGP 699/month (30 employees, one branch, manual attendance, two colors); Premium EGP 999/month (100 employees, five branches, photo/GPS, eight colors).
- Registration and billing profile: name, email, password confirmation, company, phone, address, city, postal code, country, payment preference and explicit recurring/manual consent. Card numbers/CVC never enter Hodoory forms or database. Profile RPC whitelists fields.
- 15-day trial activation surface is service-only and one per verified user/tenant. It requires a provider-verified card setup reference. No trial can be activated by a browser or restarted. Trial access stops at day 15; paid renewal grace remains three days.
- Empty temporary sandbox, server token, ten-minute server expiry, permanent keyed-hash IP claim. Refresh does not restart a tour; public reset/role-switch removed. Direct /review access requires a valid session.
- Server-side setup gate before attendance, requests, adjustments and payroll close. Saving branding does not complete policy setup.
- Company-local date rollover; automatic logo URL renewal. Private Realtime invalidation for support/workspace and platform company list, with scoped topic authorization and checked RPC reloads.
- Support image upload/view, private access checks and 72-hour expiration, including expired-subscription support conversations.
- Temporary PNG installation icons (192,512,maskable,Apple), manifest and notification brand updated.
- Cron installed: maintenance every five minutes; push dispatcher every minute. Worker credentials and IP pepper generated in Vault without downloading secrets. VAPID keys generated server-side, stored in the private worker table; browser receives only public key through public-config Edge function.
- Actual scheduled workers returned HTTP 200. Storage API self-test uploaded and physically deleted a disposable one-pixel PNG successfully. No real customer photographs were used.
- Eyad completed email verification and password setup for eyad.nour.1@gmail.com. Operator assigned the exact verified Auth UUID as the sole active platform_owner; checked identity RPC returns platform_owner. No editable metadata grants operator rights.

## Validation
- Approved UI release b0378537267accca827b4ebf8b01245c8750b562 deployed successfully in GitHub run 41358166785 (53 static files; matching public HTTPS release marker). Live browser at app.hodoory.com confirmed the new layout/font, entered the empty tour and resumed it from the pricing button with a decreasing countdown (9:25 to 9:01, never reset). Arabic headings inside the workspace use the same self-hosted font. The real browser test consumed its own cloud-browser network tour; only the separate disposable database HTTP-probe claim was removed.
- 2026-11-02 (Cairo): verified desktop side-by-side layout, Arabic webfont load, both language toggles, 390px mobile layout and tour error placement above its button. Live public-route tour probes returned start 200/600 seconds, check 200 with decreasing remaining time, genuine repeat 409. No production customer tour existed before these tests.
- Automatic deployment run 41354905831 succeeded: tests, typecheck, static build, encrypted upload and public HTTPS release marker matched commit 9bbb36da1e6b8f86543e13018c4a9cb87bc49f92. This verifies frontend publishing, not pending billing/Auth/device end-to-end features.
- 29 local tests including tour infrastructure/reuse error separation, managed IP parsing and server IP-only worker input, alongside exact trial-expiry boundary, TypeScript and production static build. Hosted support smoke also verified unknown billing fields are discarded, attachment send/view, and expiry.
- Hosted rollback smoke tests: profile validation/privileges, card-verification gate, exact fifteen-day trial, idempotent trial activation, mandatory policy setup, branding cannot bypass setup, no trial grace extension, ten-minute tour, repeat-IP rejection, expiry, foreign Realtime topic denial. Test users/companies and IP fixtures rolled back.
- HTTP authorization probes protect workspace/media/maintenance/push; no browser worker/secret access.
- Browser inspected Arabic/English pricing, Premium registration form and a 390-pixel mobile frame. Real iOS/Android camera/GPS/install/background-push still require HTTPS deployment and actual devices.

## Concrete external blockers
1. Payment provider: merchant account not connected. Recurring billing, zero/nominal card verification, Apple Pay, signed callbacks and cancellation require the merchant's enabled product specifications and credentials. Existing billing functions deliberately return 503. Do not claim live cards, Apple Pay, automatic charges or completed card verification. Never activate a paid subscription from a browser redirect or invent a successful payment. Trial UI/DB are prepared, but public trial enrollment remains pending this integration.
2. Tour ingress now uses CF-Connecting-IP on the dedicated managed Supabase route, without trusting JSON IPs or X-Forwarded-For. Live HTTP probes verified a new 600-second token, continued original countdown with a forged X-Forwarded-For, and HTTP 409 only for an actual second start. Forged CF-Connecting-IP requests were rejected by Cloudflare before reaching the function. The single disposable database-egress probe claim was removed by its exact token hash; no customer claim was reset. This is route-specific empirical validation with Cloudflare header documentation, not a guarantee for other hosts or future provider routing. IP-only limits affect shared networks and can be evaded with a different public IP/VPN. No live company data is exposed to the tour. Failed infrastructure calls return 503 rather than a used-IP error; active stored tokens resume without extending expiry.
3. HTTPS frontend origin https://app.hodoory.com is now deployed and release-verified. Auth site/callback/recovery URLs and invitation/recovery activation still need configuration/validation. Currently only hodoory.com/app.hodoory.com and local development origins are allowed by Edge CORS.
4. Owner activation completed: verified exact Auth UUID is the sole active platform_owner. No auto-admin based on user_metadata or unverified email.
5. Browser/device end-to-end registration, notifications, permission prompts and real-user attendance, plus Free-tier capacity test, are not complete.

## Observed advisor notices
- Expected INFO: RLS enabled with no direct policies on RPC-only private tables: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy
- pg_net extension is non-relocatable and installed in public by the extension mechanism. Advisor warns extension_in_public. No anonymous table/worker access was added. Review extension placement before production; do not alter pg_extension internals.
- Auth leaked-password protection remains disabled in project settings: https://supabase.com/docs/guides/auth/password-security

## Apply source on a new project
Base schema.sql, storage.sql, performance.sql, then the infrastructure extension/Vault setup portion of worker-infrastructure.sql, hodoory.sql, media-variable-fix.sql, deploy Edge functions, then the cron scheduling portion. New local migration filenames must be created by the Supabase CLI. Do not replay CREATE statements on this already migrated project.

## Auto-review outcome
An initial combined migration was rejected for broad access-boundary changes. It was not applied. Safer reviewed migrations removed anonymous private-schema usage and automatic owner-bootstrap triggers, kept worker operations service-only, and were applied independently. No approval remains pending for that rejected version.

### Workspace readability — 2026-11-02
- Increased workspace body, table, button and form text to a readable 14–16px scale; secondary labels generally 12–14px with darker gray and more line spacing.
- Kept approved heading sizes and public subscription layout. Screen-only rules preserve print layouts.
- Visually checked Arabic/English desktop, employee form/table and 390px mobile viewport; mobile workspace has no horizontal overflow. Used fictional local-only review data.
- Production build passed; temporary local QA route removed and absent from exported routes. Hostinger deployment verification follows the workflow release marker.

### Platform owner portal — 2026-11-02
- Platform owners now land on two choices: searchable company workspace folders (Realtime updates plus visible-tab polling) and a private empty presentation workspace at /owner-demo/.
- Opening customer workspaces retains checked RPC authorization and existing access audit. Added a dashboard return link inside owner access.
- Private presentation validates the confirmed current Auth user and server-side platform_owner role, rechecks every minute and on token refresh, and closes on sign-out. It uses a separate user-scoped sessionStorage key, local-only review commands, no public-tour IP claim or ten-minute countdown, and an empty-demo reset button.
- Fixed callback initialization to await the SDK session before attempting a second PKCE exchange, and reject missing sessions.
- 33 tests passed, including rejection of customers/support, unconfirmed/invalid sessions, metadata spoofing, identity outages and role revocation. Desktop/mobile visual checks used fictional local QA fixtures; removed QA route before production export.
- Owner activation completed after Eyad verified his email and set his password; the exact verified UUID is now the sole active platform_owner.

### Company employee portal — 2026-11-02
- Company admins now have a copyable /company/?id=<tenant UUID> link above employee management. Static export works without per-company builds, DNS or a server runtime.
- Public sign-in page shows the company's name, theme and a short-lived signed logo URL, with sign-in / activate-account tabs and scoped password recovery. Activation collects listed email, name, password and confirmation. It requires verified email ownership before membership is created.
- Employee entry derives tenant, role and branch exclusively from the admin-managed active employee record. Unlisted/inactive/unconfirmed identities are rejected, role metadata is ignored, repeated activation is idempotent, and subsequent admin changes are enforced by existing RPC checks plus periodic entry revalidation.
- Added the service-only branding/eligibility gateway (300 requests per managed ingress IP/minute, no roster exposure), authenticated employee routes/claim RPCs, private RLS rate table, and a company-portal Edge function. No browser gets worker credentials or direct table permissions.
- Signup/recovery retain existing approved Supabase callback URLs; callback returns to the remembered company or the server-verified matching company/chooser. Password entry and saving happen on the company page. Auth sessions persist and refresh; installed-app root reuses the last company when signed out.
- 41 tests passed, including 8 new tenant-entry/privacy/role/revocation/rate tests. Hosted HTTP branding/eligibility returned 200, and a rollback-only synthetic Auth identity obtained employee (never forged owner metadata) access through the real RPC. No real customer emails were sent in QA.
- Browser QA checked Arabic/English sign-in, four-field activation, scoped recovery, and a 390px mobile frame with no horizontal overflow. Local mock QA files are removed before final export; live company fixture is cleaned after release verification.
- Combined migration requests expired without applying; smaller company_portal_gateway and company_employee_activation migrations then applied successfully through the same native tool. No expired request was bypassed.
- Actual mailbox delivery and a complete employee email-confirmation/password-reset flow still require a real listed employee test. SMTP/templates are configured in the provider dashboard by Eyad, outside these source changes.
- Release verification: GitHub Actions run 41425693977 succeeded (41 tests, typecheck, static build, verified Hostinger upload). Live browser loaded the real /company/ page and its company branding from the deployed gateway. Saved Hodoory-Company-Signin.jpg; the temporary company fixture was removed after guards confirmed no members, real employees, records, tickets or audit activity had been added. Synthetic Auth test user was absent after rollback.

### Visible app controls — 2026-11-02
- Added a shared bilingual page toolbar across company login, employee/admin workspace, platform home/list, pricing/login, recovery and fallback screens: Back, Refresh, Install app, Notifications and authenticated Sign out with a circled open-door icon. Root/transient screens have safe home/retry behavior; company recovery Back returns to company sign-in. Dialogs have a labelled Back/close control.
- Workspace Back tracks prior tabs, settings sections and support conversations, closing a dialog first; it does not send employees to another company. Platform company folders return to the platform home.
- Install event capture lives at the root so late-mounted toolbars retain the native prompt. Already-installed state is explicit; unsupported/prompt-dismissed browsers receive browser/iPhone instructions. Company installation remembers its validated company for the existing installed-app start route.
- Notifications remain per verified signed-in account; the visible button opens notices and the existing server-backed subscription action. Preserved unread indicator; permission requests occur during the user gesture, with unsupported/denied guidance and duplicate-click protection. No permission is requested automatically or for demo users. Real-device install and push delivery still need device QA.
- Refresh re-reads the selected company/month without unmounting the page, resetting its filters or clearing draft inputs. Reads have a ten-second abort/deadline and retain existing data on errors; latest-request sequencing ignores older results and invalidates reads at sign-out/unmount. Realtime/polling use the same guarded refresh; no writes/payment operations are automatically retried.
- 44 tests passed, including stalled-read timeout/abort, genuine error propagation, late-response ordering and sign-out invalidation. Typecheck and static build passed. Local desktop/390px browser checks verified visible labels, settings Back, notices modal, and a draft remaining present after Refresh. Temporary QA route/frame removed before the production export. No Supabase schema/data or old account changes.
- Production verification: final GitHub Actions run 41430689693 / job 125228438712 succeeded for commit 9e5ead0aa52ade0f911c95dd83eb34dc37dc8a9b (44 tests, typecheck, static build and verified Hostinger upload with matching HTTPS release marker). Live public browser confirmed visible Back/Refresh/Install/Notifications and sign-in Back returning to plans; workspace labels/sign-out icon and non-destructive Refresh were checked in local review QA. Public plans refresh reloads the current published build; open authentication forms instead check connectivity without clearing fields.
