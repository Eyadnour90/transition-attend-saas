-- Keeps 7 days of pg_cron run history (it had grown to 41 MB). The job was first created
-- directly on 2026-12-20; this records it in the migration history. cron.schedule with the
-- same name updates the existing job instead of adding a second one.
select cron.schedule('hodoory-cron-history-cleanup','17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
