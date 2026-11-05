# Employee schedule exceptions

Both plans retain company-wide start/end/working days in Settings → Company policy. The new Special working hours sidebar page lists exceptions only, with a short explanation and the company's default hours. It supports selecting several active employees, one recurring weekday/time pattern, a future effective date and optional end date, and a dated return to company defaults. Existing/future rows are edited with captured optimistic revisions. These are work-hour exceptions, not exemptions from deductions, leave or overtime rules.

Owners manage schedules. HR can receive a separate `canManageSchedules` permission, independent of employee-file and waiver permissions. Branch managers read their team's schedules; employee self-service shows their own hours and profile label. HR cannot edit the CEO's schedule. Role checks, subscription checks, dates, duplicate weekdays, zero-length shifts and boundary overlaps are enforced in PostgreSQL. Clients cannot directly read/write the private schedule table.

New captures merge the employee's time/weekday exception with the company policy version for that date. Existing records keep their captured policy, including after a later schedule change. Approved leave counts actual employee working days; permissions deduct the exact hours against the applicable employee schedule. The same rules run in the guided local demo.

Overnight schedules carry an explicit marker and belong to their start date. Photo checkout after midnight, including month end, updates that start-date record. The workspace returns the active attendance separately so a prior-month open shift remains visible. Absence maintenance waits until the actual next-day end; reminders are evaluated around each employee's shift start/end and deduplicated by the start date. Company policy itself continues to require a same-day default shift; only the employee exception supports overnight hours.

Validation uses isolated fixtures and injected clocks: both plans, batch atomicity, grant/revoke, branch and tenant isolation, version conflicts, temporary expiry/return, policy snapshots, leave/permission balances, decimal SQL/JS parity, night reminders and month-boundary photo command routing. These tests do not claim real device camera/GPS/push or Supabase plan capacity testing.

Apply `supabase/employee-schedules.sql` after employee-files. No payment settings, existing attendance or tenant data are deleted or rewritten.
