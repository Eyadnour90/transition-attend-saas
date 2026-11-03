# Paymob Test integration

This release accepts **Egypt Card TEST credentials only**. It does not enable live collection, Apple Pay, saved cards, or automatic recurring billing. First activation simulates the selected plan price and starts a 15-day trial; subsequent simulated renewals add one calendar month. It is not a production zero-charge card verification flow.

- Processed callback: `https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/billing-webhook`
- Response callback: `https://app.hodoory.com/billing/return/`
- Credentials: dedicated Supabase Vault entry `hodoory_paymob_test_v1`, accessed only by checked server functions. Never store real values in this repository or browser variables.
- Order binding: authenticated owner prepares an immutable server-price attempt. Server creates the intention and stores the returned order ID before returning the hosted checkout URL.
- Proof: exact SHA512 HMAC, known order, integration, amount, currency, final standalone success. Pending, declined, authorization-only, unsigned redirects, replayed messages and foreign-company receipts do not grant access.
- Duplicate successful transactions and reversal events enter review/reversed state. Reversals invalidate the success page; subscription rollback/refund administration is **not** automated in this test release.
- Return page: confirms through a scoped authenticated read, then rechecks before opening the company after five seconds.

## Readiness evidence, 2026-11-03

A server-to-Paymob intention request reached the provider but returned HTTP 404: integration ID not found. The Integration ID must match the **same merchant account and Test mode** as the Secret/Public keys. Do not switch to live keys as a workaround. Until corrected, real gateway checkout completion and actual processed/response callback delivery are unverified; local tests and synthetic SQL/HTTP callbacks are not substitutes for a successful Paymob test transaction.

After correcting the encrypted configuration: create a new Test checkout, complete it with Paymob's documented Test card, verify the signed processed callback and resulting 15-day trial, then the five-second return into the same company. Test a decline and replayed notification too. Do not mark this integration live-ready until these provider tests pass.
