# Hosted acceptance completed after GitHub recovery

The private-document fix is now serving production. Frontend release: `72ace0489eb63092dc7201d1af2b3850e2b738e7`. The `employee-documents` Edge Function is ACTIVE at version 2. Download authorization is checked on every open, and PDF bytes are streamed with private/no-store headers; no reusable Storage URL is returned.

Main deployment run [42684208785](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/42684208785) passed SQL concurrency, 32 isolated browser cases, 410 unit tests, typecheck, build, verified TLS publication and actual release verification. No required gate was bypassed.

Hosted retest [42701384986](https://github.com/Eyadnour90/transition-attend-saas/actions/runs/42701384986) passed all five targeted cases: immutable rejected leave, exact private PDF download/foreign denial/deletion, one employee after a lost committed response and nonce replay, reconciliation of the original disbursed loan with exactly 100001 minor units in installments, and real WebKit mobile Arabic/English navigation. These combine with the 11 earlier passing browser cases from run 42669021900. The 13 API checks and 64 bounded mixed requests retain attribution to that earlier run; they were not rerun or represented as new evidence. Eight fresh global signouts rejected old JWTs and refresh tokens.

Cleanup verified ten fictional Auth identities disabled, zero QA sessions and zero private QA Storage objects. The encrypted fixture envelope is retired and runner private keys removed. Temporary mailboxes were deleted. Exactly two explicitly approved administrative QA trials remain scheduled to end on 2026-11-24T17:50:59.085035+00:00; these are not payments.

Remaining release gates: actual Paymob checkout/callback (the tested provider page returned HTTP 403), configured production scheduled encrypted backups and production recovery verification, and physical-device GPS/camera/closed-app push. Business acceptance passing does not certify these gates or large-scale capacity. See `live-acceptance-2026-11-09.json` for attributed results.
