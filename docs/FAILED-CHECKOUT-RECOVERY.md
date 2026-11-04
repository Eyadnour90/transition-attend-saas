# Failed checkout recovery

Applied migrations: failed_subscription_recovery and onboarding_business_timezone_day. Both preserve the existing confirmed transaction.

A verified final decline now closes its pending attempt. Retry creates a fresh intention. The same unconfirmed pending owner can start again with its correct password, while confirmed users, unrelated invited employees and platform identities are not claimed by signup.

Subscriber login maps email_not_confirmed to an unregistered-account message; employee invitation verification copy remains unchanged. Failed return pages resolve state using the browser capability and the private signed ledger, even if the redirect lacks a transaction ID, and offer payment retry. Successful activation still requires exact confirmed server evidence.

Signup uses the entered email/password rather than blindly selecting an old browser checkout. Passwords are not persisted for return handling.

175 local tests initially passed, while UTC CI exposed existing policy-date fixtures at Cairo midnight. Initial company policy dates now use their business timezone, isolated fixtures run in their declared Cairo timezone, and a UTC/Honolulu regression checks policy/version dates explicitly. All 176 local tests passed after the fix.

The Paymob redirection_url is already present in every intention. Provider-hosted redirect-after-decline behavior is not verified by these application tests; investigate merchant Checkout Customization / Post-Payment and retry settings, and retest an actual provider decline before claiming the full failure redirect is solved.
