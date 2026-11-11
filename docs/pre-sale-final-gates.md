# Final pre-sale gates — owner decisions, 2026-11-11

Feature scope is frozen. Do not add product modules. Remaining work is verification plus the two explicitly requested infrastructure/billing completions below. These are OPEN items, not completed integrations.

## 1. Outstanding acceptance evidence
- Complete a real provider-backed subscription journey under the revised one-EGP trial design below. Earlier hosted Paymob checkout returned HTTP 403 before card fields; administrative QA trials are not payments.
- Enable actual scheduled encrypted production backups and alerts, then restore database/Auth configuration and real private-file bytes into a separate project. The successful isolated 86-table restore drill does not establish production recovery.
- Test physical iPhone and Android GPS/camera check-in, PWA installation, and push delivery with app/tab closed. WebKit emulation is not physical-device evidence.
- After R2 migration, rerun actual upload/download/delete, archived-employee documents, tenant isolation, revoked permissions, failed upload/retry, retention and file recovery.
- Increase bounded production-like mixed load progressively on the final architecture, with error/latency monitoring and stop limits. Previous hosted mixed load was 64 requests with at most 10 configured concurrency and five starts/second; it is not a large-scale capacity guarantee.
- Finish the unverified production Auth/SMTP/security settings review and resolve or explicitly document remaining configuration decisions; do not label earlier code/RLS checks a complete production penetration test.

## 2. Cloudflare R2 — OPEN, not connected
The owner explicitly requires uploaded documents to be stored in Cloudflare R2 through the backend. Inventory current upload paths and migrate existing private documents without losing employee associations. Use private objects, backend authorization on every sensitive open and delete, tenant-scoped paths, and protection against access after deletion/revocation. Do not expose R2 credentials in the browser or Git. Check uploads, exact-byte downloads, deletion, quotas/retention and encrypted recovery before retiring old copies. R2 storage by itself is not a backup or proof of recoverability.

## 3. Revised subscription charging — OPEN, not implemented/accepted
Owner's exact desired commercial flow:
1. Collect ONE EGP at signup for trial activation, not the full package price.
2. Clearly disclose that initial one-EGP charge, a 15-day free trial of the package, the chosen package's recurring price and first full-charge date.
3. Begin the 15-day trial only after the real provider confirms the initial one-EGP activation transaction.
4. Automatically collect the selected package amount after the 15 days if the customer has not cancelled.
5. Offer cancellation during the 15-day trial that prevents the first package charge and subsequent renewals. Do not silently describe the initial one EGP as refunded; its refund/authorization treatment has not been decided.

Verify the merchant account supports the required recurring/tokenized billing before promising it. Provider retains card details; the application must not store raw card data. Use genuine signed confirmations, server-owned amounts, idempotency and scheduled backend processing, never browser timers or fabricated provider callbacks. A legitimate one-EGP activation must be bound to its own activation attempt; it must not weaken the existing rejection of forged one-EGP callbacks for full-price attempts.

Acceptance: initial charge exactly one EGP and no package charge during trial; valid activation/date calculation; automatic correct package charge at expiry; cancellation near the deadline wins correctly; insufficient funds/failed collection follows the agreed three-day grace and blocking behavior; repeated/late/reordered callbacks and retries do not create duplicate charges or activations.

Related evidence: live-acceptance-2026-11-09.json, security-and-recovery.md, employee-creation-and-archive-validation.json, sidebar-navigation-fix.md. Existing successful functional tests remain evidence; rerun affected flows after these changes rather than treating the integrations as already verified.
