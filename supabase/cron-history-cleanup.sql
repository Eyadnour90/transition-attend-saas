-- Applied directly on production (pemnpcomfhlbflxkaiur) on 2026-12-20 with Eyad's approval.
-- Already live: do not run again on that project. Kept here so a new project can be rebuilt.
-- cron.job_run_details had grown to 41 MB with no cleanup; this keeps 7 days of history.
delete from cron.job_run_details where end_time < now() - interval '7 days';
select cron.schedule('hodoory-cron-history-cleanup','17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
-- Same day, one-off and not to be repeated as a migration:
--   reindex table concurrently attend_private.records;   (71 MB of index bloat from load tests)
--   reindex table concurrently attend_private.employees; (29 MB)
--   vacuum full cron.job_run_details;
--   removed the three qa-live-20261109-17464175 test companies, their 13 employees and 10 test Auth users.
-- Database size went from 188 MB to 52 MB.
