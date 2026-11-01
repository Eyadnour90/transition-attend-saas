# Hodoory automatic frontend deployment

Pushing main, or manually running **Deploy Hodoory to Hostinger**, tests and builds the static export and uploads only out/ to the site's FTP account at /public_html. No database migrations run in this workflow.

Repository Actions secrets: FTP_SERVER (hostname, no protocol), FTP_USERNAME, FTP_PASSWORD. They are passed only to the upload step. The repository public build configuration contains the dedicated project's URL and publishable key, never a backend secret. TLS certificate validation and encrypted data connections are mandatory; no plaintext fallback.

Assets upload first, pages afterward, then the public hodoory-release.json commit marker. Every file transfers to a temporary name before replacement. No remote deletion occurs, including old hashed chunks used by existing clients. A multi-file release is not atomic: if upload fails, rerun the same release to complete it. Never run two uploads at once. Public HTTPS marker verification must succeed before the job reports success.

If FTPS certificate validation fails for an IP address, configure FTP_SERVER with the Hostinger server's valid certificate hostname after confirming the hostname belongs to the same hosting server. Do not disable verification. If GitHub refuses workflow creation, the repository owner must add this workflow through GitHub's editor; do not broaden credentials or bypass the restriction.

Rollback: use a reviewed revert on main; this runs the same checks and publishes the previous source. Auth, payment activation, tours and other backend release blockers remain separate (see HODOORY-STATUS.md).
