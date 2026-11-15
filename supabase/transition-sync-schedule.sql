-- Hourly due check; the normal daily cycle runs at 23:55 Africa/Cairo.
-- Failed transfers retry on the following hourly check. Clock changes are local.
insert into attend_private.worker_config(key,payload)values('transition-sync','{"enabled":false}')on conflict do nothing;
create function attend_private.dispatch_transition_sync(force_run boolean default false)returns bigint language plpgsql security definer set search_path=''as $$
declare cfg jsonb;localnow timestamp:=now()at time zone'Africa/Cairo';cycle date;token text;begin
select payload into cfg from attend_private.worker_config where key='transition-sync';
if cfg->'enabled'is distinct from'true'::jsonb then return null;end if;
cycle:=localnow::date-case when extract(hour from localnow)<23 then 1 else 0 end;
if not force_run and coalesce((cfg->>'lastCycle')::date,'1900-01-01')>=cycle and cfg->>'lastError'is null then return null;end if;
select decrypted_secret into token from vault.decrypted_secrets where name='hodoory_worker_secret';
if token is null then raise exception 'SYNC_AUTH_NOT_CONFIGURED';end if;
return net.http_post(url:='https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/transition-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),body:='{}'::jsonb,timeout_milliseconds:=200000);
end$$;
revoke all on function attend_private.dispatch_transition_sync(boolean)from public,anon,authenticated,service_role;
select cron.schedule('hodoory-transition-sync','55 * * * *','select attend_private.dispatch_transition_sync();');
