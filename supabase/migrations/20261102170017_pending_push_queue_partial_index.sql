create index if not exists attend_push_jobs_pending on attend_private.push_jobs(id) where sent_at is null and attempts<5;
