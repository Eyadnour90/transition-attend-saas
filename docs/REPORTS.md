# Hodoory reports

Eight independent report buttons: attendance, lateness, payroll, leave, permissions, Premium advances/installments, a complete employee report, and a monthly management summary. Existing payroll actions remain in Payroll, not Reports.

Reports are available to company owners, HR and platform owners. Employees, branch managers, support, foreign tenants and expired subscriptions are rejected by the report RPC. No new role or direct table access is granted.

The checked public invoker RPC hodoory_reports delegates to the authorization-checked private reports function. It returns monthly snapshots for up to 366 days, using existing accounting rules and frozen closed-month payroll. Recent-list limits (200 requests / 100 historical advances) do not apply. A read failure never returns a partial report.

Filters: month/date range, current branch, employee (including inactive), and report-specific status. Payroll and installments cover complete calendar months; attendance and requests accept exact date ranges. Table pages show 50 rows; exports include all matching rows.

Definitions:
- Attendance contains saved records, not inferred absences. Duration is absent for missing checkouts. Overnight records use the saved day policy.
- Late means recorded lateMinutes exceeds that day's saved grace. A waived deduction does not remove the late event.
- Payroll uses the shared payroll function. Advance installments are separated from other deductions, never double-counted. Open months are provisional; closed months use frozen values. Payment confirmation is separate.
- Leave/permission requests overlap the selected period and appear once. Days are the complete request's saved duration, not clipped period-day totals. Arrival/departure minutes represent clock times. Current branch grouping is explicit.
- Advances include requests made in the period and loans with installments due in it. Balances/status are current, not reconstructed historical balances; currencies have separate totals. Approved but undisbursed loans are not outstanding cash debt.

Downloads: actual XLSX with typed numeric cells, literal text cells, RTL, filters, company branding, period and generation timestamp; PDF downloads directly, renders Arabic using the app's font with repeated headers, pagination and definition notes. PDF tables are rasterized to preserve Arabic shaping. Export libraries are loaded only on demand.

Validation: reports.test.mjs covers domain accounting/period semantics, grace/waiver/overnight behavior, role/tenant/subscription denial and datasets beyond recent-item caps. report-export.test.mjs reads the generated XLSX back and checks all 121 rows, RTL, types and formula-looking text.

## Complete employee report and monthly management summary

Two additional report buttons reuse the same checked RPC and calculation functions; no new database privileges or business writes.

- Complete employee report requires one employee and full calendar months. It contains identity/current branch and balances, attendance, lateness, payroll, leave, permissions, Premium advances/installments, and manual financial adjustment reasons. Each month uses its own frozen payroll when closed. Current identities and balances are not historical snapshots.
- Management summary covers one month and reads the previous month in the same checked RPC. For the current month, operations compare through the company-local current day with the corresponding previous-month day, capped at that month's end. Completed months compare complete operational months. Payroll and installments always compare full months; payroll open/closed state is explicit. Future management months are rejected.
- Management includes current filtered/active headcount, operational metrics, payroll components, per-currency installment totals, current-branch breakdown, late-event employee details, and current payroll. Unknown historical headcounts are not invented. Zero previous denominators are labelled No prior baseline.
- Each screen section paginates independently. One XLSX includes a worksheet for the summary and every section; one PDF includes every section with repeated metadata and independent page breaks, plus paginated definitions.

report-composites.test.mjs covers elapsed-period comparisons, Cairo-local cutoff, leap/year transitions, prior-month clamping, zero denominators, frozen payroll, multi-month totals, Premium currency separation, Standard exclusions, employee scoping, missing/foreign/unauthorized snapshots, and actual multi-sheet XLSX roundtrips.
