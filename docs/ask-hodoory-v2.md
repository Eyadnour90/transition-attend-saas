# Ask Hodoory: conversational operational reporting

The assistant uses a bounded Arabic report parser and the same checked accounting/report calculators as normal reports. It does not call an external language model or consume model credits. Unsupported, ambiguous, negative, or unrecognized conditions ask for clarification instead of being dropped.

## Supported additions

- A new topic resets scope. Explicit short refinements retain the last successful report's topic, date range and applicable conditions: `طب فرع القاهرة بس`, `رتبهم بالدقايق`, `شيل اللي أقل من نص ساعة`.
- Up to four AND conditions on employee-level late-event counts and total late minutes. A half hour is 30 minutes. Advanced OR conditions and cross-topic joins are described in `ask-hodoory-capabilities.md`; ambiguous mixed AND/OR expressions still clarify.
- `مين اتأخر وغاب الشهر ده` requires a recorded absence outside approved leave; missing records never prove absence.
- `التأخير حسب الفروع الشهر ده` groups matched employee IDs by their current branch; daily evidence remains available. It does not reconstruct historical transfers.
- Sort lateness by minutes, events or name, ascending/descending. Arbitrary monetary thresholds, unrestricted cross-topic questions and historical balances remain outside this parser's supported scope.
- Curated domain typo aliases only. Names and branch words from the current roster are protected from correction. Unknown names still require clarification.
- `نزلهم PDF` / `صدر اكسل` exports the last displayed successful report with its original read timestamp and complete details, without fetching a new snapshot.

## Corrections

The correction action asks for a complete independent replacement question. Only after that question produces a valid report is its exact normalized original wording saved as a personal phrase. These mappings are scoped to tenant + authenticated author, limited to 30, listable and individually deletable. Demo mappings last only for the current component session. Stored mappings contain question/correction text, not report cells. Do not place secrets in questions.

Every use reparses the replacement against current roster, role, subscription and live report reads. No SQL is generated or executed from saved text. A mapping does not teach other users, update global parser rules or learn accounting values. Regression examples belong in tests before expanding parser semantics.

## Data reads and authorization

`hodoory_ask_operational` is a restricted read path for non-comparison attendance/lateness/headcount. It validates current identity, report role, live subscription, date bounds and scoped employee/branch ownership. It directly reads only the scoped roster, selected dates' records and overlapping requests; headcount omits records/requests. It does not call the full workspace, serialize support/audit data, compute leave entitlements, or read payroll/loan ledgers. Salary, email and user ID fields are removed from the operational roster.

Request, employee-complete and executive-comparison questions retain `hodoory_reports` and canonical calculations. Payroll totals now use the checked aggregate reader described in `ask-hodoory-general.md`. Both paths return the same report-bundle shape. There is no shared report cache or cross-user conversation persistence.

Private security-definer implementations use an empty search path and explicit server-side authorization. Public entry points are security invoker, authenticated only; the private phrase table has RLS and no client table grants.

## Validation

`tests/ask-hodoory-v2.test.mjs` covers conversational refinement, compound conditions, saved absence/leave semantics, branch grouping, duplicate names, typos, rejected unsupported phrases, sorting, a repeated 100-employee corpus, lean/full report parity, role/tenant/subscription boundaries, and bounded isolated phrase persistence/deletion. Existing report, payroll, request and authorization suites remain required.

A small isolated fixture returned a approximately 3 KB operational bundle versus 5.1 KB from the full report reader. This is a fixture payload comparison, not a claim about production response time or user concurrency capacity.
