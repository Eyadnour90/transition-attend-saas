create index if not exists notices_tenant_user_recent on attend_private.notices(tenant_id,user_id,created_at desc);
create index if not exists receipts_actor_recent on attend_private.receipts(actor_id,created_at desc);
create or replace function attend_private.limit_writes() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.actor_id is not null and new.actor_id=auth.uid() then
 perform pg_advisory_xact_lock(hashtextextended(new.actor_id::text,8971));
 if exists(select from attend_private.receipts where actor_id=new.actor_id and created_at>now()-interval '10 seconds' offset 119 limit 1) then raise exception 'WRITE_RATE_LIMIT';end if;
 end if;
 return new;
end$$;
create trigger phase_write_limit after insert on attend_private.receipts for each row execute function attend_private.limit_writes();

create or replace function attend_private.session_is_current() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from auth.sessions s where s.id::text=auth.jwt()->>'session_id' and s.user_id=auth.uid()
 and (s.not_after is null or s.not_after>now()))
 and (coalesce(auth.jwt()->>'aal','aal1')='aal2' or not exists(select from auth.mfa_factors where user_id=auth.uid() and status='verified' and factor_type='totp'))
$$;

create table attend_private.client_health(tenant_id uuid references attend_private.tenants(id) on delete cascade,code text, hour_at timestamptz,hits integer default 1,primary key(tenant_id,hour_at,code));
alter table attend_private.client_health enable row level security;
revoke all on attend_private.client_health from public,anon,authenticated;
create function public.hodoory_health(p_tenant uuid,p_event text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(p_tenant); n integer; result jsonb;
begin
 if r is null or not attend_private.session_is_current() then raise exception 'FORBIDDEN';end if;
 if p_event is not null then
 if p_event not in ('runtime','promise','write') then raise exception 'EVENT_INVALID';end if;
 insert into attend_private.client_health as c(tenant_id,code,hour_at)values(p_tenant,p_event,date_trunc('hour',now()))
 on conflict(tenant_id,hour_at,code) do update set hits=c.hits+1 where c.hits<10000 returning hits into n;
 if n=3 then
 insert into attend_private.notices(tenant_id,user_id,title,body)select p_tenant,user_id,'تنبيه أعطال · App alert','تكرر خطأ بالتطبيق خلال الساعة الحالية · '||p_event from attend_private.members where tenant_id=p_tenant and role='owner';
 end if;
 if n=1 then delete from attend_private.client_health where tenant_id=p_tenant and hour_at<now()-interval '30 days';end if;
 return '{}'::jsonb;
 end if;
 select jsonb_build_object('sessions',(select jsonb_agg(jsonb_build_object('agent',left(user_agent,100),'since',created_at,'current',id::text=auth.jwt()->>'session_id') order by created_at desc) from auth.sessions where user_id=auth.uid() and (not_after is null or not_after>now()))) into result;
 if r in ('owner','platform_owner') then
 result:=result||jsonb_build_object('errors',(select coalesce(sum(hits),0) from attend_private.client_health where tenant_id=p_tenant and hour_at>=date_trunc('hour',now())-interval '23 hours'),
 'storage',(select jsonb_object_agg(bucket_id,bytes) from(select bucket_id,sum((metadata->>'size')::bigint) bytes from storage.objects where name like p_tenant::text||'/%' group by bucket_id)x),
 'changes',(select jsonb_agg(x) from(select created_at,event,before_value,after_value from attend_private.audit where tenant_id=p_tenant and event='staff.access.changed' order by created_at desc limit 20)x));
 end if;
 return result;
end$$;
revoke all on function public.hodoory_health(uuid,text) from public,anon;
grant execute on function public.hodoory_health(uuid,text) to authenticated;

create function attend_private.track_access_change() returns trigger language plpgsql security definer set search_path='' as $$
declare a jsonb; b jsonb;
begin
 select jsonb_object_agg(k,old.payload->k),jsonb_object_agg(k,new.payload->k) into a,b from unnest(array['role','active','branchId','canWaiveDeductions','canManageEmployeeFiles','attendanceExempt']) k where old.payload->k is distinct from new.payload->k;
 if a is not null and auth.uid() is not null then
 insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value) values(new.tenant_id,auth.uid(),'staff.access.changed',a||jsonb_build_object('employee',new.id),b||jsonb_build_object('employee',new.id));
 end if;return new;
end$$;
create trigger phase_access_log after update of payload on attend_private.employees for each row execute function attend_private.track_access_change();
revoke all on function attend_private.track_access_change(),attend_private.limit_writes() from public,anon,authenticated;
notify pgrst,'reload schema';
