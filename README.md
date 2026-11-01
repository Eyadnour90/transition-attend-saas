# Hodoory | حضوري

Current implementation and external activation requirements: [HODOORY-STATUS.md](docs/HODOORY-STATUS.md).

# Transition Attend SaaS — local checkpoint 0.1.0

Independent Next.js 16 static-export application; Supabase backend, GitHub source and Hostinger static hosting targets. This is NOT a deployed production service.

**Never use the existing connected Supabase account/project.** The user requires a NEW dedicated account/project for this SaaS. No existing credentials, project IDs, Auth users or runtime configuration have been copied.

Commands: `npm ci`, `npm run dev:next`, `npm test`, `npm run build`, `npm run package:hostinger`.

`/review/` is a separate fictional session-scoped workspace with no Supabase calls. `/` is the actual app, with sign-in disabled until the new project's public URL/key are configured. Review role controls never appear in the actual app.

All operational tables are in the non-exposed `attend_private` schema with RLS and revoked direct client grants. Restricted public invoker RPCs call authorization-checked private definer functions. Tenant-row locks enforce caps, transactional receipts prevent duplicate monetary effects, and platform-owner access comes from a trusted server table, never user-editable metadata. Service-role keys never enter the browser bundle.

Photo objects expire after 72 hours and are deleted through Storage API, while attendance records remain. The service worker caches no employee data.

See docs/STATUS.md, docs/CONNECT-NEW-PROJECT.md and docs/LOAD-TEST.md for verified scope, pending items and connection steps.
