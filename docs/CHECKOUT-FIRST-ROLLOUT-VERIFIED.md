# Checkout-first rollout verification
- Supabase migration checkout_first_pending_enrollment applied; billing-enroll v1 active.
- Supabase migration payment_enrollment_invite_isolation applied. Purchaser activation cannot substitute for verifying an unrelated company invitation.
- Hostinger run 41838671470 succeeded: concurrency checks, full 170 tests, TypeScript, static build, verified TLS upload and public release verification.
- Public release marker was independently checked as 992a010401dbcdf42908d9fdfad2f9f1bd7634eb.
- Actual hosted TEST signup opened a Paymob Premium checkout without email confirmation, kept Auth unconfirmed and company pending; an unpaid finish returned pending with zero payment events.
- The one new hosted QA user and company were removed by guarded cleanup; both counts verified zero. The real eyad.nour@hotmail.com account was preserved.
- Seven focused integration tests passed after adding the unrelated-invitation guard, including real bcrypt checks, throttling, role denial, replay denial and payment state guards.
- No actual card payment or complete Paymob final-callback-to-auto-login journey has been performed in this rollout.
- This follow-up changes backend SQL and tests only; no new frontend build is needed.
