# Hodoory staff scope and deduction approval — 2026-11-03

Employee, branch manager and HR are all subject to the same company attendance and payroll policy. Job title is separate from data-access role. HR reads every branch including financial details; managers read their assigned branch with peer salary/overtime details redacted; employees read themselves. Every staff role retains its personal attendance, requests and payroll view. Identity/settings/employee mutations remain CEO authority.

Deduction waiver permission defaults off. Branch manager/employee requests go to HR preliminary review and then CEO final approval. Preliminary review does not change payroll. HR's own request goes directly to CEO. CEO can explicitly grant/revoke direct waiver authority to individual HR/managers; managers remain branch-scoped. Only the CEO employee-save path can grant it. Server guards enforce current membership, scope, open month, unchanged deduction, single pending request and single final decision. Decisions create notices and audit/receipt entries. Direct waiver resolves pending requests for that record.

## Verification

- 135 full-suite checks passed before the additional hosted rollback regression; the focused SQL staff suite then passed all 10 tests. Typecheck and final static build passed.
- Dedicated production migration `staff_scopes_and_deduction_approval` applied successfully. Five checked-RPC rollback assertions passed on that project: role attendance parity, HR scope, denied unauthorized direct waiver, preliminary review without monetary effect, and CEO final effect. No test company or employee persisted.
- UI exercised using fictional SQL-generated snapshots in a temporary local-only route: manager personal clock and own payroll; HR preliminary review; CEO final approval; CEO employee form with HR role and unchecked direct-waiver permission. Temporary route and fixtures removed before final production build.
- Added a real 50-connection final-waiver approval contention case to the deployment gate: one acceptance, 49 expected already-decided rejections, one stored waiver effect. The gate also reruns the existing 2,000-company/130,000-employee progressive concurrency and eight earlier contention cases. Consult final workflow logs for execution result.
- Fixed a summary crash caused by calculating a branch peer's redacted salary. Regression verifies manager summary uses only visible personal payroll.

## Limits

No permanent per-person shift/exemption editor was added in this change. Existing company policy, per-record waiver and individual arrival/departure permissions remain. These tests do not certify hosted Free-plan capacity, real SMTP delivery, payment capture, camera/location hardware or mobile installation. The completed previous two-hour soak is documented separately and predates this feature. Security advisors retain the pre-existing extension/password-protection warnings; private tables intentionally deny direct client reads and writes.
