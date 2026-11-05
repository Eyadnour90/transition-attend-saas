# Premium employee advances and installments

## Product flow

Premium only: one sidebar destination, Advances & installments. Employees and branch managers see only their own advances. Company owners and HR see company requests and ledgers. The page has two sections: requests (pending/approved) and advances/repayment (disbursed/settled/rejected/cancelled). Pending request count is visible in the sidebar. The employee finance file shows outstanding advances and installments in the selected payroll month. Premium pricing lists the feature; Standard does not.

1. An employee requests an amount, a proposed count of monthly installments and a reason. Owners may record a request for an employee.
2. An authorized reviewer approves/rejects, with a decision note. Approval can change principal and installment count and proposes a first deduction month. Approval creates no installment and changes no payroll.
3. An authorized disburser records actual cash/bank handover, reference/note and first deduction month, with an explicit confirmation checkbox. This is a record of delivery, not a bank transfer or payment gateway operation.
4. Disbursement creates an exact, immutable installment schedule. Each installment is a separate ledger row; total equals principal exactly. Rounding differences go to the final installment. Zero/negative installments are impossible.
5. Open payroll includes the scheduled installment, with a separate payslip line. Closing payroll freezes the deduction/net but does not mark anything repaid.
6. After paying the employee, the company owner confirms salary payment for that employee/month. This atomically records frozen net salary and marks only that month's installments paid. A paid payroll month cannot be reopened. The advance becomes settled only after every installment is paid.

## Permissions and guards

HR has two separate opt-in flags: canApproveLoans and canDisburseLoans. File-editing permissions do not imply these rights. Only the company owner/platform owner can grant/revoke them. Delegated HR cannot approve or disburse their own advance. Salary payment confirmation remains with the company owner. The platform owner's existing support access remains intact.

All writes use the existing attend_command tenant lock, current Auth/role checks, setup/subscription gates, receipts and audit. Repeated nonces replay once; different nonces cannot duplicate disbursement/payment. Advance decisions use optimistic revisions. Cancel is allowed only before disbursement: own pending request, or an approver cancelling an approved request. Paid financial history is retained. There are no arbitrary post-disbursement amount edits or debt deletion commands.

The server enforces Premium before new advance writes. Existing liabilities remain in payroll after a later downgrade; this does not enable new Standard advances. Existing repayment amounts must remain accounted for. Company currency changes are blocked while advances are approved/outstanding so debt cannot silently be re-denominated.

Maximum 60 installments, 10,000,000 principal, one pending request per employee and five approved/outstanding advances. First month must be this month or within the next 24 months. Closed months block approval/disbursement plans, and inactive employees cannot receive a new disbursement. Future salary payment entries and negative net pay cannot bypass the payment guards. Salary confirmation requires a closed payroll month no later than the current month, an explicit actual-payment confirmation and a reference/note.

## Data and visibility

Private RLS-enabled tables: employee_loans, loan_installments and salary_disbursements. No public/anon/authenticated table grants or direct execution of privileged loan helpers. The existing scoped workspace projects only authorized employees. Active advances plus the most recent 100 historical advances are returned; payroll amounts use the full indexed installment ledger, independent of the history display window. No live test accounts/loans are created for verification.

## Verification

Isolated SQL tests cover Standard denial, role/tenant boundaries, HR delegation/self-approval, exact rounding, stale decisions, duplicate payout, closed months, inactive employees, frozen payroll, idempotent salary confirmation, cancellation/rejection and downgrade liability. The disposable multi-connection PostgreSQL CI suite races 50 disbursement confirmations and 50 salary confirmations, asserting one effect each. The guided demo uses temporary local state and the same lifecycle. No physical bank, device or real cash transfer is performed by these tests.
