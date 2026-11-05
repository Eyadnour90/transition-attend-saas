# Leave and permission request limits

Available in both Standard and Premium. Company policy has one leave/permission section, with optional request limits in a disclosure. Employee add/edit follows the company by default. The Exception checkbox opens custom allowances and limits; current balances remain behind a separate disclosure. There is no new sidebar item.

Supported optional limits (0 = no additional limit): consecutive leave workdays, leave workdays per calendar month, leave request count per month, minimum notice in calendar days, permission occurrences per Sunday–Saturday week and calendar month, hours per occurrence and hours per month. A repeating permission counts each chargeable date as an occurrence. Company leave days and permission hours remain the baseline allowances; changing an allowance adjusts remaining balances by the difference and preserves already consumed amounts. No automatic yearly/monthly balance reset is introduced.

Company limits apply without an employee exception. An exception is a snapshot of the displayed company defaults and can change allowances or limits independently. Turning it off restores inheritance, without resetting consumed balance. Existing balances are preserved with baseline metadata. Dated policies are resolved using policy_versions. Attendance snapshots and old approved request quantities stay intact.

The server validates and calculates workdays/permission quantities before inserting the request. A valid request remains pending and still needs approval. Pending rows reserve the appropriate balance. Rejection releases the reservation without charging; approval validates again, excludes its own reservation, and charges once. Existing receipt idempotency, tenant lock, audit, setup and subscription gates remain in force. No client-provided day counts are trusted.

Monthly limits are split by actual chargeable dates. Adjacent pending/approved leave cannot evade consecutive-day limits by splitting requests. Nonworking days do not break a connected leave run, and each employee's effective schedule is used. Conflicting full-day leave/permission reservations and duplicate permission types on the same date are rejected. Arrival and departure permissions may coexist and each counts as one occurrence.

HR file editing does not imply entitlement authority. Owners can separately grant canManageEntitlements to HR; editing employee entitlements requires this grant as well as employee file editing. Owners remain protected; branch managers and staff cannot mutate allowances/limits. Grants and exception changes are recorded in employee history. Private functions have no anonymous/authenticated direct execution grants.

Validation: isolated PostgreSQL/PGlite tests cover both plans, policy inheritance, exceptions, reservations, rejection/approval, request splitting, month/week boundaries, schedule exceptions, stale edits, invalid inputs, role delegation and tenant boundaries. This is not a physical-device test.
