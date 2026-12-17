-- Match the existing private source camera JPEG limit. Keep all RLS, MIME and expiry checks.
update storage.buckets set file_size_limit=512000
where id='attend-attendance' and public=false and file_size_limit=262144;
