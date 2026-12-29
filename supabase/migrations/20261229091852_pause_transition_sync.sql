-- Eyad 2026-12-29: Transition now works fully on Hodoory. Stop the sync from the old system (job kept, only paused; reversible with active:=true).
select cron.alter_job((select jobid from cron.job where jobname='hodoory-transition-sync'), active:=false);
