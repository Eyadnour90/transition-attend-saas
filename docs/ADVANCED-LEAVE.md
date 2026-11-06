# Extended leave on the existing base (Standard and Premium)

No new sidebar destination. Company Policy → Leave & permissions now includes a disclosure for independent leave types, annual carryover and optional monthly accrual. Defaults: no carryover and no monthly accrual. The existing annual allowance is still used; sick, casual/emergency and unpaid leave have independent annual allowances, with 0 disabling a type. Existing per-employee exceptions can override those type allowances. Company owners control policy; HR with the existing entitlement delegation can manage holidays, and the existing file/entitlement permissions protect employee overrides.

## Annual rules

The leave year is January–December. Carryover is optional for annual leave only; it can carry all remaining credit or apply a maximum. Without carryover, unused annual credit expires at year end. Sick, casual and unpaid allowances restart each January without carryover.

Monthly accrual is optional for annual leave only. With it enabled, new employees receive their joining-month credit, then the configured amount on the first of each month, capped at the annual allowance. With it disabled, the annual allowance is granted in full. A later switch to monthly accrual does not revoke an already granted full annual amount. Existing balances and already consumed/approved leave are preserved at activation; earlier months are not credited retrospectively. Balances are calculated from dated policies/openings and approved usage, so reading/retrying cannot double-credit a month and monthly ledger rows are not generated for every employee.

Initial activation and new employees receive private opening rows. Scheduled policy activation is seeded idempotently by the existing maintenance worker and on first workspace access. Annual manual balance changes use one adjustment per employee/year; salary/title edits do not reset leave. Dated policy versions and the existing policy effective date remain in use.

Pending requests reserve the relevant type/year balance. Cross-year requests charge the dates to the correct year. Next-year monthly credit cannot be borrowed before it vests. New requests for already ended years are rejected; previously submitted pending requests may still be reviewed. Every approval revalidates available balance. Old approved request quantities remain captured; historical employee/attendance/pay snapshots are not rewritten.

## Unpaid leave

Approving unpaid leave preserves annual balance and creates exact monthly payroll deductions for chargeable workdays, using the employee salary and policy day divisor at approval. Automatic absence rows are waived by the existing approval flow before the explicit unpaid deduction, preventing double charges. Existing request status/receipt/tenant locks prevent duplicate deductions. No statutory allowance defaults are imposed.

## Official holidays

Owners add a date or inclusive date range up to 31 days, today or future dates within two years. Holidays apply company-wide, remove those dates from effective workdays, and therefore do not count as leave or automatic absences. Delegated HR can manage the same holiday list from a disclosure in Requests. Revisions, company scope and closed months are checked. Dates with attendance records or approved leave cannot be changed retroactively; the UI instructs users to add holidays before approving leave or recording attendance for those days. Existing history is preserved.

## Team warning

Pending leave shows a nonblocking overlap count for other pending/approved leave in the same branch, using actual chargeable dates. It does not disclose names to employees, does not cross companies, and does not prevent an authorized reviewer from approving operationally acceptable overlap. This uses the existing branch structure rather than introducing a new team-management screen.

## Validation and privacy

Private RLS-enabled opening, annual-adjustment and holiday tables have no direct public/anon/authenticated access. Privileged helpers have explicit execution revocations; user actions remain in the existing checked, audited, idempotent command pipeline. Tests cover both plans, type independence, accrual on/off, year expiry/carry/cap, cross-year reservations, activation preservation, unpaid payroll, holidays, conflicts, role/tenant boundaries and the guided demo. Verification uses disposable synthetic databases; no test tenant is added to the live system.
