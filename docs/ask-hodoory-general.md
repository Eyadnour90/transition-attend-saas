# Shared Ask Hodoory capabilities

This extension is available to every authorized company from its first use. It requires no customer dictionary or historical customer questions, and adds no language-model provider or credit usage.

Additional effective-policy, individual-payslip, linked-condition and data-review capabilities are documented in `ask-hodoory-capabilities.md`.

## Language and question library

`ask-hodoory-vocabulary.ts` defines shared HR aliases (incentives/bonuses, deductions, overtime work, permission requests, payroll and attendance). Full stored employee and branch names are protected before alias replacement. Unsupported hour totals, end-of-service payments and unexplained conditions still ask for clarification. A searchable, categorized question library advertises only tested formulations; advance questions are hidden from Standard.

These are curated domain rules, not unconstrained model training. No customer questions, entity aliases or private data are added to a global learning pool.

## Payroll change explanation

Supported examples: `ليه الرواتب زادت الشهر ده؟`, `اشرح فرق الرواتب هذا الشهر`, and `ايه البنود اللي زودت المرتبات الشهر ده؟`. The report compares one full month with its immediately preceding month, optionally scoped to a current branch or employee. It explains signed effects of base pay, deductions, advance installments, bonuses and approved overtime, including reductions and no-change results even if the question assumes an increase.

Open payroll is explicitly provisional using current data; locked payroll retains exact frozen values. A residual mismatch between frozen net change and visible component effects is labeled unexplained and requires payroll review, rather than inventing a cause. No managerial intentions or employee motives are inferred. Both monthly payroll worksheets remain exportable with the displayed result's timestamp.

## Aggregated payroll reads

`hodoory_ask_payroll` validates live server-side identity, report role, subscription, company-owned scope and full-month/date bounds. Its private implementation aggregates records, manual adjustments and installment ledgers inside Postgres using NUMERIC. It returns employee/month pay totals and payment confirmations, without raw attendance records, support, audits or entitlement computations. Locked months use the existing frozen ledger and exclude employees absent from that ledger. Legacy Standard installment deductions remain included without exposing loan details.

Both regular payroll reports and non-comparison Ask payroll use this reader; payroll change explanations use it for both months. Other report topics and executive comparisons keep their existing data paths. The report adapter rejects absent, malformed or wrong-month aggregate values rather than calculating from omitted raw records. Existing normal payroll calculation and mutations are unchanged.

In an isolated fixture with 101 employees and 2,828 attendance records, the serialized bundle was approximately 40 KB instead of 2.05 MB (98% smaller) with identical payroll rows after normalizing presentation order. This measures fixture payload reduction, not a universal response-time or concurrency claim.

Ask detail tables mount when expanded. Memoized report tables avoid reformatting unchanged rows on each composer keystroke. Data and exports remain complete; no shared report cache was added.

## Validation

The general suite checks every advertised example, Arabic aliases, protected names, unsupported units/conditions, exact signed reconciliation and residuals, provisional/frozen distinctions, SQL/client report parity for decimal inputs and waived deductions, approved overtime, bonuses, inactive employees, legacy installments, paid/unpaid flags, two-month explanations, empty/partial results, and actor/role/tenant/range/subscription isolation. Existing report and domain regressions remain required.
