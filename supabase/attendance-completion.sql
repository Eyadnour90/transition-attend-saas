create table attend_private.hourly_rates(
 tenant_id uuid,employee_id uuid,month text,rate numeric(12,2) not null check(rate>0),
 primary key(tenant_id,employee_id,month),
 foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id) on delete cascade);
alter table attend_private.hourly_rates enable row level security;
revoke all on attend_private.hourly_rates from public,anon,authenticated;

create function attend_private.work_minutes(x jsonb) returns int language plpgsql stable set search_path='' as $$
declare n int; a int; b int; gap int:=0; overlap_seconds int:=0; gap_from timestamptz;gap_to timestamptz;tz text; p jsonb:=x->'policy';
begin
 if coalesce(x->>'inTime','')='' or coalesce(x->>'outTime','')='' or x?'pauseAt' then return null;end if;
 a:=attend_private.minute(x->>'inTime');b:=attend_private.minute(x->>'outTime');
 if b<a then b:=b+1440;end if;
 n:=(b-a)*60;
 if x->>'punchEnd' is not null and x->>'punchStart' is not null then
 n:=floor(extract(epoch from (x->>'punchEnd')::timestamptz-(x->>'punchStart')::timestamptz));end if;
 if p?'secondStart' and not coalesce(x->'intervals','[]') @> '[{"kind":"split"}]' then
 gap:=greatest(0,least(b,attend_private.minute(p->>'secondStart'))-greatest(a,attend_private.minute(p->>'firstEnd')))*60;
 if x->>'punchStart' is not null then
 tz:=coalesce(p->>'timezone','Africa/Cairo');
 gap_from:=(((x->>'punchStart')::timestamptz at time zone tz)::date+(p->>'firstEnd')::time) at time zone tz;
 gap_to:=(((x->>'punchStart')::timestamptz at time zone tz)::date+(p->>'secondStart')::time) at time zone tz;
 gap:=greatest(0,floor(extract(epoch from least(gap_to,(x->>'punchEnd')::timestamptz)-greatest(gap_from,(x->>'punchStart')::timestamptz))));
 select coalesce(sum(greatest(0,floor(extract(epoch from least(gap_to,(i->>'to')::timestamptz)-greatest(gap_from,(i->>'from')::timestamptz))))),0) into overlap_seconds from jsonb_array_elements(x->'intervals') i;
 end if;
 end if;
 return greatest(0,floor((n-gap+least(gap,overlap_seconds)-coalesce((x->>'pauseSeconds')::int,0))/60.0))::int;
end$$;

create function attend_private.hourly_total(t uuid,e uuid,m text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('month',m,'rate',h.rate,'minutes',w.mins,'base',round(w.mins*h.rate/60,2),'pending',w.pending)
 from attend_private.hourly_rates h cross join lateral (
 select coalesce(sum(attend_private.work_minutes(payload)),0) mins,count(*) filter(where (coalesce(payload->>'inTime','')<>'' and attend_private.work_minutes(payload) is null) or payload->>'reviewTravel'='true') pending
 from attend_private.records where tenant_id=t and employee_id=e and day>=to_date(m||'-01','YYYY-MM-DD') and day<to_date(m||'-01','YYYY-MM-DD')+interval '1 month') w
 where h.tenant_id=t and h.employee_id=e and h.month=m
$$;
create function attend_private.freeze_hourly()returns trigger language plpgsql security definer set search_path='' as $$
declare h jsonb:=attend_private.hourly_total(new.tenant_id,new.employee_id,new.month);ded numeric;bon numeric;
begin
 if h is null then return new;end if;
 if (h->>'pending')::int>0 then raise exception 'OPEN_HOURLY_RECORD';end if;
 select coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='deduction'),0),coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='bonus'),0)into ded,bon from attend_private.adjustments where tenant_id=new.tenant_id and employee_id=new.employee_id and month=new.month;
 ded:=ded+attend_private.loan_due(new.tenant_id,new.employee_id,new.month);
 new.payload:=new.payload||h||jsonb_build_object('deduction',ded,'bonus',bon,'overtime',0,'net',(h->>'base')::numeric-ded+bon);
 return new;
end$$;
create trigger freeze_hourly before insert on attend_private.closed_payroll for each row execute function attend_private.freeze_hourly();
revoke all on function attend_private.hourly_total(uuid,uuid,text),attend_private.freeze_hourly(),attend_private.work_minutes(jsonb) from public,anon,authenticated;

do $$
declare f text; a text;
begin
 f:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);
 a:='return outjson;end';
 if strpos(f,a)=0 then raise exception 'WORKSPACE_VERSION';end if;
 execute replace(f,a,$q$
 if attend_private.is_live(t) then
 outjson:=jsonb_set(outjson,'{records}',coalesce((select jsonb_agg(x||jsonb_build_object('netWorkMinutes',attend_private.work_minutes(r0.payload)) order by ord) from jsonb_array_elements(outjson->'records') with ordinality z(x,ord) join attend_private.records r0 on r0.tenant_id=t and r0.id=(x->>'id')::uuid),'[]'));
 outjson:=outjson||jsonb_build_object('hourly',coalesce((select jsonb_object_agg(h.employee_id,attend_private.hourly_total(t,h.employee_id,nowmonth)) from attend_private.hourly_rates h where h.tenant_id=t and h.month=nowmonth and exists(select from jsonb_array_elements(outjson->'employees') x where x->>'id'=h.employee_id::text and jsonb_typeof(x->'salary')='number' and (r in ('owner','platform_owner') or h.employee_id=emp))), '{}'));
 end if;return outjson;end$q$);
 f:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 a:=$q$elsif kind='schedule.save'then$q$;
 if strpos(f,a)=0 then raise exception 'COMMAND_VERSION';end if;
 execute replace(f,a,$q$
 elsif kind='hourly.set'then
 if role not in('owner','platform_owner') then raise exception 'FORBIDDEN';end if;
 mon:=c->>'month';eid:=(c->>'employeeId')::uuid;
 if mon is null or mon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or not exists(select from attend_private.employees where tenant_id=t and id=eid and payload->>'active'='true')then raise exception 'INVALID_RATE';end if;
 perform attend_private.unlocked(t,mon||'-01');
 if exists(select from attend_private.salary_disbursements where tenant_id=t and employee_id=eid and month=mon)then raise exception 'PAYROLL_ALREADY_PAID';end if;
 select to_jsonb(h) into old from attend_private.hourly_rates h where tenant_id=t and employee_id=eid and month=mon;
 if (old->>'rate')::numeric is distinct from (c->>'previous')::numeric then raise exception 'STALE_RATE';end if;
 if c->'rate'='null'::jsonb then delete from attend_private.hourly_rates where tenant_id=t and employee_id=eid and month=mon;
 else
 if jsonb_typeof(c->'rate') is distinct from 'number' or (c->>'rate')::numeric<=0 or (c->>'rate')::numeric<>round((c->>'rate')::numeric,2) then raise exception 'INVALID_RATE';end if;
 insert into attend_private.hourly_rates values(t,eid,mon,(c->>'rate')::numeric) on conflict(tenant_id,employee_id,month)do update set rate=excluded.rate;
 end if;
 result:='{"ok":true}';
 $q$||a);
 f:=pg_get_functiondef('attend_private.schedule_command(uuid,jsonb)'::regprocedure);
 a:=$q$body:=jsonb_build_object('inherit',false$q$;
 if strpos(f,a)=0 then raise exception 'SCHEDULE_VERSION';end if;
 execute replace(f,a,$q$
 if c?'firstEnd' or c?'secondStart' then
 if coalesce(c->>'firstEnd','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(c->>'secondStart','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or not (attend_private.minute(c->>'start')<attend_private.minute(c->>'firstEnd') and attend_private.minute(c->>'firstEnd')<attend_private.minute(c->>'secondStart') and attend_private.minute(c->>'secondStart')<attend_private.minute(c->>'end')) then raise exception 'INVALID_SCHEDULE';end if;
 end if;
 body:=(case when c?'secondStart' then jsonb_build_object('firstEnd',c->>'firstEnd','secondStart',c->>'secondStart')else '{}'::jsonb end)||jsonb_build_object('inherit',false$q$);
 f:=pg_get_functiondef('attend_private.employee_policy(uuid,uuid,date)'::regprocedure);
 a:=$q$return p||jsonb_build_object('start'$q$;
 if strpos(f,a)=0 then raise exception 'POLICY_VERSION';end if;
 execute replace(f,a,$q$return p||(case when s.payload?'secondStart' then jsonb_build_object('firstEnd',s.payload->>'firstEnd','secondStart',s.payload->>'secondStart')else '{}'::jsonb end)||jsonb_build_object('start'$q$);
end$$;
-- Only server-issued media reservations can be consumed. Reject reused/stale fixes
-- and require owner review for improbable changes even across attendance days.
create table attend_private.latest_fix(
 tenant_id uuid,employee_id uuid,measured numeric not null,received timestamptz not null,
 lat numeric not null,lng numeric not null,primary key(tenant_id,employee_id),
 foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id) on delete cascade);
alter table attend_private.latest_fix enable row level security;
revoke all on attend_private.latest_fix from public,anon,authenticated;
create function attend_private.validate_fix(t uuid,e uuid,loc jsonb,created timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare prev attend_private.latest_fix;tm timestamptz:=clock_timestamp();stamp numeric:=(loc->>'timestamp')::numeric;la numeric:=(loc->>'latitude')::numeric;lo numeric:=(loc->>'longitude')::numeric;secs numeric;km float;flag boolean:=false;
begin
 if created is null or stamp<extract(epoch from created)*1000-60000 or stamp<extract(epoch from tm)*1000-120000 or stamp>extract(epoch from tm)*1000+30000 or loc->>'mocked'='true' then raise exception 'INVALID_LOCATION';end if;
 select * into prev from attend_private.latest_fix where tenant_id=t and employee_id=e for update;
 if found then
 if stamp<=prev.measured then raise exception 'INVALID_LOCATION';end if;
 secs:=extract(epoch from tm-prev.received);
 if secs<3600 then
 km:=12742*asin(sqrt(least(1,power(sin(radians((prev.lat-la)/2)),2)+cos(radians(la))*cos(radians(prev.lat))*power(sin(radians((prev.lng-lo)/2)),2))));
 flag:=km>greatest(0.5,secs*0.1);
 end if;
 end if;
 insert into attend_private.latest_fix values(t,e,stamp,tm,la,lo)on conflict(tenant_id,employee_id)do update set measured=excluded.measured,received=excluded.received,lat=excluded.lat,lng=excluded.lng;
 return flag;
end$$;
revoke all on function attend_private.validate_fix(uuid,uuid,jsonb,timestamptz) from public,anon,authenticated;
do $$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 a text:=$a$loc:=loc-'qr';$a$;
 b text:=$a$val:=val||attend_private.punch_evidence(old,loc,c->>'action')||$a$;
begin
 if strpos(f,a)=0 or strpos(f,b)=0 then raise exception 'FIX_VERSION';end if;
 f:=replace(f,a,$a$loc:=jsonb_build_object('latitude',lat,'longitude',lng,'accuracy',(loc->>'accuracy')::numeric,'timestamp',(loc->>'timestamp')::numeric,'flagged',attend_private.validate_fix(t,eid,loc,captured_media.created_at));$a$);
 f:=replace(f,b,$a$val:=val||attend_private.punch_evidence(old,loc,c->>'action')||(case when old->>'reviewTravel'='true' or loc->>'flagged'='true' then '{"reviewTravel":true}'::jsonb else '{}'::jsonb end)||$a$);
 execute f;
end$$;
create table attend_private.face_profiles(
 tenant_id uuid,employee_id uuid,encrypted text not null,version uuid default gen_random_uuid(),approved_by uuid not null,created_at timestamptz default now(),
 primary key(tenant_id,employee_id),foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id) on delete cascade);
create table attend_private.face_passes(media_id uuid primary key references attend_private.media(id) on delete cascade,version uuid not null,session_id text not null,expires timestamptz not null);
alter table attend_private.face_profiles enable row level security;
alter table attend_private.face_passes enable row level security;
revoke all on attend_private.face_profiles,attend_private.face_passes from public,anon,authenticated;
create function public.face_context(t uuid,e uuid,manage boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if attend_private.role_for(t) is null or not attend_private.is_live(t) or attend_private.preview_employee() is not null or not exists(select from attend_private.tenants where id=t and payload->>'plan'='premium') then raise exception 'FORBIDDEN';end if;
 if manage then
 if attend_private.role_for(t)<>'owner' then raise exception 'FORBIDDEN';end if;
 elsif not exists(select from attend_private.members where tenant_id=t and employee_id=e and user_id=auth.uid()) then raise exception 'FORBIDDEN';end if;
 if not exists(select from attend_private.employees where id=e and tenant_id=t and payload->>'active'='true')then raise exception 'FORBIDDEN';end if;
 return jsonb_build_object('user',auth.uid(),'session',auth.jwt()->>'session_id','enabled',exists(select from attend_private.face_profiles where tenant_id=t and employee_id=e));
end$$;
revoke all on function public.face_context(uuid,uuid,boolean) from public,anon;
grant execute on function public.face_context(uuid,uuid,boolean) to authenticated;
create function public.private_face_worker(t uuid,e uuid,u uuid,s text,op text,m uuid default null,v uuid default null,enc text default null)returns jsonb language plpgsql security definer set search_path='' as $$
declare profile attend_private.face_profiles;obj text;
begin
 if not exists(select from auth.sessions where user_id=u and id::text=s and (not_after is null or not_after>now()))then raise exception 'FORBIDDEN';end if;
 perform 1 from attend_private.tenants where id=t for update;
 if op in('enroll','remove')then
 if not exists(select from attend_private.members where tenant_id=t and user_id=u and role='owner')then raise exception 'FORBIDDEN';end if;
 delete from attend_private.face_profiles where tenant_id=t and employee_id=e;
 if op='enroll' then
 if length(enc) not between 100 and 8192 then raise exception 'INVALID_TEMPLATE';end if;
 insert into attend_private.face_profiles(tenant_id,employee_id,encrypted,approved_by)values(t,e,enc,u);
 end if;
 insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,u,'face.'||op,jsonb_build_object('employeeId',e));
 return '{"ok":true}';
 end if;
 select * into profile from attend_private.face_profiles where tenant_id=t and employee_id=e;
 select object_path into obj from attend_private.media where tenant_id=t and employee_id=e and user_id=u and id=m and kind in('in','out') and used_at is null and created_at>now()-interval '2 minutes';
 if obj is null or profile.version is null then raise exception 'INVALID_MEDIA';end if;
 if op='read' then return jsonb_build_object('encrypted',profile.encrypted,'version',profile.version,'path',obj);end if;
 if op='pass' and v=profile.version then
 insert into attend_private.face_passes values(m,v,s,now()+interval '60 seconds');
 return '{"ok":true}';end if;
 raise exception 'FORBIDDEN';
end$$;
revoke all on function public.private_face_worker(uuid,uuid,uuid,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.private_face_worker(uuid,uuid,uuid,text,text,uuid,uuid,text) to service_role;
do $$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);a text:=$x$if attend_private.check_site(t,eid,d,loc,bdata) then$x$;
begin
 if strpos(f,a)=0 then raise exception 'FACE_VERSION';end if;
 execute replace(f,a,$x$
 if exists(select from attend_private.face_profiles where tenant_id=t and employee_id=eid) then
 delete from attend_private.face_passes p using attend_private.face_profiles h where h.tenant_id=t and h.employee_id=eid and h.version=p.version and p.media_id=captured_media.id and p.session_id=auth.jwt()->>'session_id' and p.expires>clock_timestamp();
 if not found then raise exception 'FACE_REQUIRED';end if;
 end if;
 $x$||a);
end$$;
notify pgrst,'reload schema';
