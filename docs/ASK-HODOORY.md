# Ask Hodoory

The report center defaults to Standard reports. A separate Ask Hodoory tab is lazy-loaded and keeps conversational questions separate from the report buttons. Tab switching preserves each panel's state. Arrow/Home/End navigation and labelled tabs/panels support keyboard use.

This is a bounded Arabic reporting assistant, not an unrestricted language model. There are no OpenAI calls, external LLMs, model credits, generated SQL or model arithmetic. Arabic normalization and explicit intent/date/entity rules compile supported MSA and Egyptian questions into typed read-only report plans. Unknown words, unimplemented conditions, ambiguous people, missing periods and unsupported units ask for clarification rather than guessing.

## Supported questions

- Attendance/recorded absence/missing checkout, distinct employees versus recorded days.
- Late employee counts, event counts, total recorded late minutes, per-employee thresholds and top-employee listings. Daily saved grace and waived deductions retain the report definitions.
- Net/base payroll, deductions including advance installments, bonus, approved overtime amounts; confirmed-paid versus unconfirmed-paid payroll and beneficiary counts.
- Leave/permission requests by saved status/type and current balances. Days of approved leave requests are only totaled if complete requests fall inside the selected period; partial-overlap day attribution is clarified. Permission clock times are never added as duration.
- Premium advances, due/paid period installments and current outstanding balances, with currencies kept separate.
- Complete employee reports, monthly management summaries and supported month-versus-previous-month comparisons.
- An explicit follow-up such as “والشهر اللي فات؟” inherits the prior interpreted topic/scope. Fresh questions reset scope.

Dates include ISO dates/ranges, Arabic Gregorian month names and numeric months, current/previous months, today/yesterday, weeks and bounded recent-day/month periods. Effective scope and current-data definitions are visible. Ambiguous day/month numeric dates and unexplained numbers are clarified. Payroll/advances/complete employee reports require full calendar months.

## Data and permissions

Every successful question reads the existing checked hodoory_reports RPC afresh. The assistant never queries arbitrary tables, changes business data or expands permissions. Owner, HR and platform-owner report rules remain; Standard cannot request Premium advances. Plans and answers are bound to the exact tenant and actor; stale/renamed entity choices and incomplete datasets are rejected. Distinct people are keyed by IDs, not names.

The conversation holds at most six turns in component memory, with no employee-data localStorage/sessionStorage and no external telemetry or AI requests. Account/tenant/role changes clear the thread; late responses cannot repopulate it. Clarification choices use verified roster IDs. Answers include period/scope/read timestamp, summary, paginated report details and the existing complete XLSX/PDF exports.

## Validation

ask-hodoory.test.mjs covers MSA/Egyptian equivalents, dates, inflection/diacritics/numerals, employee/event/minute distinctions, duplicate and unknown identities, paid versus forecast accounting, grace/waivers/approved leave, status/unit constraints, stored regex metacharacters, unsupported/injection/exclusion questions and actual XLSX roundtrips. Its language matrix compiles 148 question/threshold combinations. A pressure scenario repeatedly answers 60 questions over 100 employees and 3,000 attendance records, asserting 50 distinct late employees, 1,500 late events and 30,000 minutes without name merging or row truncation. The report database tests additionally compile a question, execute the checked RPC and answer all 230 requests beyond the workspace's recent-item cap.
