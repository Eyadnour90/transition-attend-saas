# حضوري | Hodoory

Egyptian HR, attendance and payroll SaaS. Live at **https://app.hodoory.com** (support desk: **https://support.hodoory.com**).

> **Working on this repo? Read [`CLAUDE.md`](CLAUDE.md) first.** It is the single source of truth for decisions,
> live configuration, and the work log (in Egyptian Arabic). This README is a short technical map.

## Stack
| Part | Where |
|---|---|
| Front end | Next.js 16 **static export** (`out/`), deployed to Hostinger by FTPS on every push to `main` (`.github/workflows/hostinger.yml`) |
| Back end | Supabase project `pemnpcomfhlbflxkaiur` (Postgres 17, Auth, Edge Functions, pg_cron) |
| Data | Private schema `attend_private` (RLS on, no direct client grants). Browsers call `public.*` RPCs that check access and call private `security definer` functions |
| Files | Cloudflare R2 (`supabase/functions/_shared/files.ts`), Supabase Storage as fallback for older files |
| Email | Resend (`supabase/functions/_shared/mail.ts`, queue `attend_private.mail_outbox`) |
| Payments | Paymob (Test mode until Paymob approves Live) |
| Backups | `.github/workflows/backup.yml`, daily encrypted `pg_dump` with an automatic restore test |

## Layout
- `app/` – routes (`/` app, `/company/?id=` employee sign-in, `/desk/` support desk, `/careers/`, `/billing/`, `/legal/` …) and CSS.
- `components/` – UI. `workspace.tsx` is the company workspace; shared forms and building blocks are in `workspace-parts.tsx`.
- `lib/` – logic without UI (payroll, attendance, reports, device import, end-of-service, help content, transport).
- `lib/transition/` – everything that exists only for **System Transition** (the agency's own company that moved from the old system). Nothing else calls the `transition-*` functions directly (`tests/transition-isolation.test.mjs`).
- `supabase/migrations/` – **the only database source.** Each file is exactly what was applied to production. See [`supabase/migrations/README.md`](supabase/migrations/README.md) for how to add one. The older `supabase/*.sql` files are history; never run them.
- `supabase/functions/` – Edge Functions (`config.toml` sets `verify_jwt` per function).
- `tests/` – Node tests (`*.test.mjs`, including a full database rebuild in PGlite compared with production function hashes) and real-browser tests (`tests/ui`, run in CI against a disposable local Supabase).
- `scripts/` – build/packaging, database rebuild, local UI stack (`qa-ui/`) and the live click-through (`qa-live/`).

## Commands
```bash
npm ci
npm run typecheck
npm test                              # unit + database rebuild tests
node scripts/build-hostinger.mjs      # production static build into out/
node scripts/db-rebuild.mjs           # rebuild the database from migrations (PGlite)
node scripts/db-rebuild.mjs --snapshot  # refresh supabase/production-functions.json after a migration
npm run dev:next                      # local dev server on :4173
```

## Workflows
- **Deploy Hodoory to Hostinger** – on push to `main`: SQL concurrency, browser suite, tests, typecheck, build, FTPS deploy.
- **Hodoory isolated browser tests** (`ui-e2e.yml`) – real browser against a disposable local Supabase.
- **Daily database backup** (`backup.yml`).
- **QA live click-through** (`qa-live.yml`, manual) – `run` creates a disposable QA company on production and opens every page for every role on app.hodoory.com; `cleanup` removes it (only with the owner's approval).

## Rules
- Never put secrets in the repo or ask for them in chat; they live in Supabase Edge Function Secrets / Vault or GitHub Secrets.
- Any production deletion needs the owner's approval first.
- Payment Live mode, Transition sync and the old system are not changed without an explicit instruction.
