-- The dispatch worker reads only unsent, retryable rows in id order.
-- Keep delivered/exhausted history out of its hot path; no authorization changes.
create index if not exists attend_push_jobs_pending on attend_private.push_jobs(id)
where sent_at is null and attempts<5;
