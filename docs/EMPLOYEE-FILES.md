# Employee files

Available on Standard and Premium, in Employees → Open file, and My file.

Sections: employment/contract, personal/emergency contact, pay/bank/insurance, private PDF documents, and a bounded change history. Extended data is fetched on demand; personal/banking data is excluded from the general workspace and audit projection. Employee edits, including salary/title/branch changes made using the original form, create separate history events. Profile edits use optimistic revisions and the existing idempotent command delivery pipeline.

Only the owner/platform owner may grant `canManageEmployeeFiles` to an HR employee. It defaults off and is independent of deduction waivers. Delegated HR can add employee/manager records, edit their basic data and manage extended files/documents. They cannot promote users, alter waiver delegation, change an existing login email, or edit the CEO core record. Basic changes to another HR record remain owner-only. HR extended-file access remains company-wide. Branch managers get team employment data only; self-service users get their own full file without internal HR notes. All checks occur in PostgreSQL as well as the UI.

Documents: PDF only, 2 MiB/file, 20 reservations/documents per employee, 100 MiB total reserved/stored per tenant, same limits on both plans. No direct client Storage grants. The checked employee-documents Edge Function authenticates the user and reserves scoped metadata, validates byte signature and body size, uploads through Storage, then commits metadata. Downloads use 60-second attachment links. This is not a malware-scanning or legally accredited e-signature service.

Documents are retained separately from the 72-hour attendance/support image lifecycle. An explicit deletion marks access revoked before physical Storage removal. Metadata cleanup follows physical deletion. Maintenance reclaims abandoned pending uploads after 15 minutes and retries interrupted deletions; ready records are excluded. Ambiguous completion errors must not delete an already committed object.

Apply `supabase/employee-files.sql` after staff-permissions and onboarding-local-date. Deploy employee-documents and the updated maintenance function before releasing the frontend. `tests/helpers/schema-bootstrap.mjs` includes the migration for all current-schema tests and the isolated PostgreSQL concurrency workflow.

QA: authorization/projection, both plans, HR grant/revoke and escalation attempts, cross-tenant and deactivated identities, revision conflicts and duplicate employee numbers, salary/title history, file finalization/deletion lifecycle, public/private grants, upload limits and failure cleanup are exercised with synthetic isolated fixtures. No live test company is required.
