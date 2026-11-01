create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$begin
if not exists(select from vault.secrets where name='hodoory_worker_secret')then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'hodoory_worker_secret');end if;
if not exists(select from vault.secrets where name='hodoory_tour_pepper')then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'hodoory_tour_pepper');end if;
end$$;
-- Run after Edge deployment. Project-specific endpoint: dedicated Hodoory project only.
select cron.schedule('hodoory-maintenance','*/5 * * * *',$job$select net.http_post(url:='https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/maintenance',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='hodoory_worker_secret')),body:='{}'::jsonb,timeout_milliseconds:=20000);$job$);
select cron.schedule('hodoory-push','* * * * *',$job$select net.http_post(url:='https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/push-dispatch',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='hodoory_worker_secret')),body:='{}'::jsonb,timeout_milliseconds:=20000);$job$);
