# Employee creation documents and archive

Both plans offer an optional “Add employee files” button at the top of Add employee. Users may select up to 20 PDFs, each at most 2 MB, set titles/categories/expiry dates, and remove selections before saving. Saving without files remains valid. A direct Employee documents button opens the documents tab from either the employee list or archive.

One Save action first commits the employee and extended profile, then uploads the selected documents. This is intentionally not represented as a distributed atomic transaction: if a file fails, the form states that the employee is already saved, freezes the committed details, and retries only the remaining documents. Stable employee/document UUIDs and server-verified content hashes prevent duplicates after lost acknowledgements. The Save handler locks the selection before validation and blocks saving while file validation is pending. Closing after partial success leaves the employee and any completed documents accessible in their file.

Archive requires a nonempty termination reason and an up-to-date employee snapshot. It sets active=false and records actor/date/reason, retaining the employee identity, attendance, payroll, profile and private documents. It immediately denies that employee access through the existing live role checks. Normal employee editing cannot reactivate an archived employee. Owner records are protected; delegated HR file managers can archive employees/managers but not the CEO or other HR users. Read-only HR and managers cannot archive. Termination reasons are omitted from manager workspace/file responses.

Regression coverage includes preservation of frozen payroll and documents in both plans, revoked access, owner/tenant/permission/stale guards, idempotent archive receipts, upload content-mismatch checks, and real-browser creation with/without documents, removal of selected files, a narrow Arabic form, archive navigation/document download, and retry after a lost successful upload response.

Deployment uses the normal SQL-concurrency, browser, unit, typecheck, build and verified TLS publishing pipeline. No production customer records are migrated or archived automatically.

## Published validation — 2026-11-10

Production frontend release: `f7be1363eec9b69f07b4adbf58ace20adc2ec828`. Main workflow [42830808094](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/42830808094) passed SQL concurrency, all 35 real browser scenarios, all 416 unit/database tests, typecheck, static build, verified TLS upload of 100 files and public release verification. The employee-documents Edge Function is ACTIVE at version 3. Production schema guards and the non-public archive helper ACL were verified. No existing employee was automatically archived.

The earlier base implementation had independently passed and published in run 42826563361. Follow-up run 42827364518 was cancelled during prolonged Ubuntu dependency downloads, then replaced by the successful complete run above. Browser provisioning now has a six-minute bound. Production workflow concurrency still queues ordinary pushes; an explicit `[restart-qa]` commit marker permits intentionally replacing a stalled QA run. No required application checks were bypassed.

Security advisor results remained unchanged (48 intentionally private RLS tables without direct-read policies, and the pre-existing pg_net placement / leaked-password-protection warnings). This feature validation does not change the separately documented payment, production-backup or physical-device release gates.
