# Checkout-first subscription enrollment

Prepared for Hodoory. This change requires applying `supabase/payment-enrollment.sql` and deploying the new `billing-enroll` Edge Function before publishing the frontend.

## Behavior
- New subscribers supply their profile and password once, then go directly to Paymob TEST checkout.
- The Auth identity remains unconfirmed and its tenant stays pending until a final signed Paymob callback has activated the exact checkout ledger entry.
- An opaque, random browser capability is hashed in the private enrollment table. It is not a password, is not placed in the return URL, expires after two hours and can be consumed once.
- After payment, the same browser proves possession of that capability and the exact paid transaction. The server confirms the Auth identity and issues its session through a generated, immediately consumed Auth token. Existing payment receipt checks and the five-second redirect remain.
- Payment is not evidence of email ownership: the automatic activation records `email_ownership_verified:false` in server-owned app metadata. It does not claim the user opened an email verification message.
- Existing unconfirmed accounts without memberships can continue only after their bcrypt password matches. Confirmed or invited employee identities cannot be captured through enrollment.
- IP/email admission throttles are private and server-only. Service RPCs and unconfirmed-company helpers are not executable by anonymous or authenticated clients.
- Failed gateway setup can reuse the browser capability to retry the same pending company. No subscription is granted by registration, a pending callback, a forged return query or a reversed payment.
- Existing signed-in subscribers and company employee activation keep their current routes.

## Validation
The six focused SQL integration tests cover real bcrypt admission, duplicate/invited identities, throttling, pending activation, exact transaction binding, token secrecy, single use, expiry, refund denial, public-role denial and safe retry.
All 170 tests passed, TypeScript checking passed and the production static build passed. A genuine hosted enrollment created a Paymob TEST Premium checkout (HTTP 200, EGP 99900 minor units) without confirming its Auth identity. Attempting finish with an unpaid transaction returned pending; the company remained pending and payment events stayed zero.
No real card charge or actual end-to-end Paymob payment has been performed for this change.

## Rollout status
The native migration checkout_first_pending_enrollment was applied and billing-enroll v1 deployed. Hosted pending-payment guards passed. The frontend is published through the main branch Hostinger workflow. The single hosted QA fixture is targeted by a guarded cleanup; its result must be verified before claiming deletion. Actual paid callback-to-session completion remains to be tested using Paymob TEST cards.

