# General policy, payslip, cohorts and review capabilities

These are bounded read-only domain capabilities, available to report-authorized company owners, platform owners and HR. They do not add a language-model provider, credits, automatic approvals or shared customer training. The existing report tabs, personal phrase mappings, exports and tenant authorization remain in place.

## 1. Effective current policy

Examples: `التأخير بيتحسب إزاي؟`, `اشرح سياسة الشركة`, `سياسة الإجازات ايه؟`, `امتى بيتخصم يوم؟`. The checked `hodoory_ask_policy` reader selects the effective company policy, each employee's active schedule and current entitlement exceptions on the server's company-local day. A future saved policy does not replace the currently effective policy. The client rejects an unexpected policy day; historical entitlement explanations are clarified rather than inferred.

Explanations cover shift times/workdays/timezone, grace, fixed/minute/tier penalties, absence units, overtime enablement and thresholds, annual/typed leave entitlements/accrual/carryover, permission allowances and configured request limits. Tier thresholds use total delay from permitted arrival after the grace gate, matching the existing calculator. Entitlements are distinct from remaining balances.

The policy RPC is stable/read-only. It validates identity, report role, live subscription, current day and company-owned scopes, returns no salary or balance fields, and exposes only an authenticated security-invoker wrapper over a checked private implementation. No table grants or new tables are introduced.

## 2. Individual payslip explanation

Examples: `ليه صافي مرتب سارة علي طلع كده الشهر ده؟`, `اشرح حساب راتب سارة علي هذا الشهر`. Missing or ambiguous employees require an explicit choice. One full month is required. Canonical payroll rows are the authority, including frozen values and actual payment confirmations. New employees absent from a locked snapshot are not assigned historical salaries.

Sections show salary components, daily record IDs with saved daily grace and penalty rules, waived and effective penalties, approved/unapproved overtime, manual adjustment IDs/reasons, and reconciliation between statement components and current source records. Missing historical base-pay/approval history is not invented, and records are not re-priced using the current policy or salary. Future-dated registered amounts are visible as statement sources and explicitly do not prove attendance occurred. Residual inconsistencies are flagged for review, not silently repaired or attributed to an invented cause. All sections export with the same read timestamp.

## 3–4. Linked data and explicit conditions

Examples:
- `مين اتأخر الشهر ده وعنده قسط سلفة؟` (Premium)
- `مين عنده غياب مسجل ومرتبه لسه متصرفش الشهر ده؟`
- `مين اتأخر أكتر من 3 مرات أو غاب يومين الشهر ده؟`
- `المتأخرين اللي مالهمش إذن معتمد الشهر ده`

Typed predicates are late events, late minutes, recorded absence days excluding approved leave, late days without a matching approved arrival permission, current monthly installment dues, and a payroll row without confirmed payment. Positive AND/OR joins support up to six predicates. Mixed AND/OR expressions require clarification to avoid choosing an unstated precedence. Unknown terms, units, unexplained numbers and unrecognized negative conditions remain rejected. `غاب يومين` means exactly two saved absence days; `غاب على الأقل يومين` means at least two. The interpretation is shown with the answer.

People are grouped by employee ID, including duplicate names; ID references are displayed. Arrival exceptions must match the employee, day, recurring weekday and approved arrival kind. Pending/rejected permissions, departure permissions and unrelated days do not exclude a late day. Grace still comes from the saved record; missing/invalid day policy causes clarification.

Operational data stops at the company-local current day. Financial predicates require one full month and clearly distinguish the operational cutoff from full-month payroll/installments. Installment dues come from the monthly ledger, separately from whether a frozen payroll row exists. Missing payroll never counts as unpaid. Financial detail sections contain only matched employees. Fresh topics reset advanced intent; supported scope and period refinements preserve it. Standard does not gain Premium installment-query access.

## 5. Review findings

`راجع البيانات الشهر ده` lists missing checkout after the saved shift's end (including next-day overnight ends), registered unapproved overtime, pending requests including future planned requests within the month, negative net pay, arithmetic inconsistencies in payroll, and missing/invalid daily policy references. Every finding carries a source and employee ID. Duplicate names are not merged in counts. Findings request review and do not prove misconduct or perform writes. A clean result only means no findings in these supported checks.

## 6. Regression corpus and boundaries

`tests/ask-hodoory-capabilities.test.mjs` includes 1,080 actual Arabic question/answer combinations (MSA/Egyptian, AND/OR, thresholds, relative/named periods) checked against independent synthetic attendance facts. Additional cases cover effective/future policies, per-employee schedules and entitlements, named scope follow-ups, frozen and provisional payroll, waived penalties, source reconciliation, future-dated records, payment confirmations, recurring permissions, overnight boundaries, duplicate names, missing policies, XLSX evidence, role/tenant/entity/date/subscription isolation and read-only behavior. Existing report, payroll, language and FTPS transport suites remain required.

No employee motives, legal interpretations, arbitrary forecasts, historical balances or unrestricted SQL are inferred. For source-rich capabilities, the existing complete report reader is used; ordinary payroll and operational questions keep their optimized paths. Detail tables remain lazy-mounted and exports remain complete.
