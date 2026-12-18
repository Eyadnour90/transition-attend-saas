create table attend_private.shift_deputies(
 tenant_id uuid references attend_private.tenants on delete cascade, principal uuid, deputy uuid, branch uuid, first_day date not null,last_day date not null,
 primary key(tenant_id,principal),check(last_day between first_day and first_day+90));
alter table attend_private.shift_deputies enable row level security;
revoke all on attend_private.shift_deputies from public,anon,authenticated;
alter function attend_private.is_reviewer(uuid,uuid,text) rename to direct_reviewer;
create function attend_private.is_reviewer(co uuid,emp uuid,kind0 text)returns boolean language sql stable security definer set search_path='' as $$
 select attend_private.direct_reviewer(co,emp,kind0) or exists(
 select from attend_private.shift_deputies d join attend_private.tenants t on t.id=d.tenant_id
 join attend_private.employees a on a.tenant_id=t.id and a.id=d.principal
 join attend_private.employees b on b.tenant_id=t.id and b.id=d.deputy
 where t.id=co and d.deputy=emp and a.payload->>'role'='manager' and b.payload->>'role'='manager'
 and a.payload->>'active'='true' and b.payload->>'active'='true' and a.payload->>'branchId'=d.branch::text and b.payload->>'branchId'=d.branch::text
 and (now()at time zone(t.payload->'policy'->>'timezone'))::date between d.first_day and d.last_day
 and attend_private.direct_reviewer(co,d.principal,kind0))
$$;
revoke all on function attend_private.is_reviewer(uuid,uuid,text) from public,anon,authenticated;
do $$declare f text:=pg_get_functiondef('public.hodoory_reviews(uuid,text,jsonb)'::regprocedure);
begin
 if strpos(f,'not attend_private.is_reviewer(co,me,kind0) or exists')=0 then raise exception 'REVIEW_VERSION';end if;
 execute replace(f,'not attend_private.is_reviewer(co,me,kind0) or exists','not attend_private.direct_reviewer(co,me,kind0) or exists');
end$$;
-- New commands run inside the existing tenant lock, authorization, audit and receipt transaction.
create table attend_private.clock_rules(
 tenant_id uuid references attend_private.tenants on delete cascade, employee_id uuid,
 sites uuid[] not null default '{}', remote_days integer[] not null default '{}',
 field_until date, qr boolean not null default false, primary key(tenant_id,employee_id));
alter table attend_private.clock_rules enable row level security;
create table attend_private.clock_codes(
 tenant_id uuid references attend_private.tenants on delete cascade,branch_id uuid,token uuid default gen_random_uuid(),expires timestamptz,
 primary key(tenant_id,branch_id));
alter table attend_private.clock_codes enable row level security;
revoke all on attend_private.clock_codes,attend_private.clock_rules from public,anon,authenticated;

create function attend_private.check_site(t uuid,e uuid,d date,loc jsonb,home jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare cfg attend_private.clock_rules;site record;dist float;prev jsonb;
begin
 if jsonb_typeof(loc->'timestamp') is distinct from 'number' or jsonb_typeof(loc->'accuracy') is distinct from 'number'
 or jsonb_typeof(loc->'latitude') is distinct from 'number' or jsonb_typeof(loc->'longitude') is distinct from 'number'
 or (loc->>'timestamp')::numeric>extract(epoch from clock_timestamp())*1000+30000
 or loc->>'mocked'='true' then raise exception 'INVALID_LOCATION';end if;
 select * into cfg from attend_private.clock_rules where tenant_id=t and employee_id=e;
 if not found then
 if home is null then raise exception 'OUTSIDE_BRANCH';end if;
 return false;
 end if;
 if not cfg.qr and (d<=cfg.field_until or extract(dow from d)::int=any(cfg.remote_days))then return true;end if;
 for site in select id,payload from attend_private.branches where tenant_id=t and (id=any(cfg.sites) or payload=home) loop
 dist:=6371000*2*asin(sqrt(least(1,power(sin(radians(((site.payload->>'lat')::numeric-(loc->>'latitude')::numeric)/2)),2)+cos(radians((loc->>'latitude')::numeric))*cos(radians((site.payload->>'lat')::numeric))*power(sin(radians(((site.payload->>'lng')::numeric-(loc->>'longitude')::numeric)/2)),2))));
 if site.payload ?& array['lat','lng','radius'] and dist+(loc->>'accuracy')::numeric<=(site.payload->>'radius')::numeric then
 if not cfg.qr or exists(select from attend_private.clock_codes where tenant_id=t and branch_id=site.id and token::text=loc->>'qr' and expires>clock_timestamp())then return true;end if;
 end if;
 end loop;
 if cfg.qr then raise exception 'QR_REQUIRED';end if;
 if home is null then raise exception 'OUTSIDE_BRANCH';end if;
 return false;
end$$;

create function attend_private.shift_action(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare kind text:=c->>'type'; r text:=attend_private.role_for(t); e uuid:=(c->>'employeeId')::uuid;
 b uuid:=(c->>'branchId')::uuid; item jsonb; rec attend_private.records; sites uuid[]; days integer[]; tm timestamptz:=clock_timestamp();
 localtime0 timestamp; dt date; res jsonb; n int; counter int:=0;target uuid;prior attend_private.employee_schedules;
begin
 select tm at time zone(payload->'policy'->>'timezone') into localtime0 from attend_private.tenants where id=t;
 if kind='shift.pause' then
 select employee_id into e from attend_private.members where tenant_id=t and user_id=auth.uid();
 dt:=attend_private.employee_attendance_day(t,e,localtime0,'out');
 perform attend_private.unlocked(t,dt::text);
 select * into rec from attend_private.records where tenant_id=t and employee_id=e and day=dt for update;
 if not found or coalesce(rec.payload->>'inTime','')='' or coalesce(rec.payload->>'outTime','')<>'' then raise exception 'NO_CHECKIN';end if;
 item:=rec.payload;
 if c->>'action' in ('break','split') and not item?'pauseAt' then
 item:=item||jsonb_build_object('pauseAt',tm,'pauseKind',c->>'action');
 elsif c->>'action'='resume' and item?'pauseAt' then
 n:=floor(extract(epoch from tm-(item->>'pauseAt')::timestamptz));
 if n<0 or n>86400 then raise exception 'INVALID_PAUSE';end if;
 item:=(item-'pauseAt'-'pauseKind')||jsonb_build_object('pauseSeconds',coalesce((item->>'pauseSeconds')::int,0)+n,
 'intervals',coalesce(item->'intervals','[]')||jsonb_build_array(jsonb_build_object('from',item->'pauseAt','to',tm,'kind',item->'pauseKind')));
 else raise exception 'INVALID_PAUSE';end if;
 update attend_private.records set payload=item where id=rec.id and tenant_id=t;
 elsif kind='shift.deputy' then
 if r is distinct from 'owner' then raise exception 'FORBIDDEN';end if;
 if c->>'deputy'='' then delete from attend_private.shift_deputies where tenant_id=t and principal=e;
 else
 if e=(c->>'deputy')::uuid or (c->>'from')::date<localtime0::date or not exists(select from attend_private.employees a join attend_private.employees j on j.tenant_id=a.tenant_id and j.payload->>'branchId'=a.payload->>'branchId' where a.tenant_id=t and a.id=e and j.id=(c->>'deputy')::uuid and a.payload->>'role'='manager' and j.payload->>'role'='manager' and a.payload->>'active'='true' and j.payload->>'active'='true')then raise exception 'FORBIDDEN';end if;
 insert into attend_private.shift_deputies select t,e,(c->>'deputy')::uuid,(payload->>'branchId')::uuid,(c->>'from')::date,(c->>'until')::date from attend_private.employees where tenant_id=t and id=e
 on conflict(tenant_id,principal)do update set deputy=excluded.deputy,branch=excluded.branch,first_day=excluded.first_day,last_day=excluded.last_day;
 end if;
 elsif kind='shift.swap' then
 dt:=(c->>'day')::date;b:=(c->>'other')::uuid;
 if not attend_private.can_manage_schedules(t) or dt<=localtime0::date or e=b or dt is null then raise exception 'FORBIDDEN';end if;

 item:=attend_private.employee_policy(t,e,dt);
 res:=attend_private.employee_policy(t,b,dt);
 if not(item->'weekdays' @> jsonb_build_array(extract(dow from dt)::int)) or not(res->'weekdays' @> jsonb_build_array(extract(dow from dt)::int)) then raise exception 'NON_WORKDAY';end if;
 for counter in 1..2 loop
 target:=case when counter=1 then e else b end;
 select * into prior from attend_private.employee_schedules where tenant_id=t and employee_id=target and effective_from<=dt order by effective_from desc limit 1;
 if prior.effective_from=dt and coalesce((c->'revisions'->>target::text)::int,0)<>prior.revision then raise exception 'STALE_SCHEDULE';end if;
 if prior.id is not null and prior.payload->>'inherit'='false' and (prior.effective_to is null or prior.effective_to>dt)
 and not exists(select from attend_private.employee_schedules where tenant_id=t and employee_id=target and effective_from=dt+1) then
 perform attend_private.schedule_command(t,prior.payload||jsonb_build_object('employeeIds',array[target],'effectiveFrom',dt+1,'effectiveTo',prior.effective_to));
 end if;
 perform attend_private.schedule_command(t,(case when counter=1 then res else item end)||jsonb_build_object('employeeIds',array[target],'effectiveFrom',dt,'effectiveTo',dt,'label','Swap','inherit',false,'revisions',c->'revisions'));
 end loop;
 elsif kind='shift.batch' then
 if not attend_private.can_manage_schedules(t) or jsonb_typeof(c->'rows') is distinct from 'array' or jsonb_array_length(c->'rows') not between 1 and 62 then raise exception 'INVALID_SCHEDULE';end if;
 for item in select value from jsonb_array_elements(c->'rows') loop
 if jsonb_array_length(item->'employeeIds')<>1 or item->>'inherit' is distinct from 'false' then raise exception 'INVALID_SCHEDULE';end if;
 perform attend_private.schedule_command(t,item);
 end loop;
 elsif r is null or r not in('owner','platform_owner')then raise exception 'FORBIDDEN';
 elsif kind='shift.import' then
 if jsonb_typeof(c->'rows') is distinct from 'array' or jsonb_array_length(c->'rows') not between 1 and 80 then raise exception 'INVALID_IMPORT';end if;
 for item in select value from jsonb_array_elements(c->'rows') loop
 e:=(item->>'employeeId')::uuid;dt:=(item->>'day')::date;
 if dt is null or dt>localtime0::date or coalesce(item->>'inTime','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(item->>'outTime','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or item->>'inTime'=item->>'outTime' or dt+(item->>'outTime')::time+(case when item->>'outTime'<item->>'inTime' then interval '1 day' else interval '0' end)>localtime0
 or exists(select from attend_private.records where tenant_id=t and employee_id=e and day=dt) then raise exception 'IMPORT_CONFLICT';end if;
 perform attend_private.command(t,gen_random_uuid(),jsonb_build_object('type','attendance.manual','employeeId',e,'day',dt,'inTime',item->>'inTime','outTime',item->>'outTime','reason','Device CSV'));
 end loop;
 elsif kind='shift.rules' then
 if not exists(select from attend_private.employees where tenant_id=t and id=e and payload->>'active'='true') then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 sites:=array(select value::uuid from jsonb_array_elements_text(c->'sites'));
 days:=array(select value::int from jsonb_array_elements_text(c->'days'));
 if exists(select from unnest(sites) v where not exists(select from attend_private.branches where tenant_id=t and id=v)) or exists(select from unnest(days) v where v not between 0 and 6) then raise exception 'INVALID_SITE';end if;
 insert into attend_private.clock_rules values(t,e,sites,days,nullif(c->>'until','')::date,coalesce((c->>'qr')::boolean,false))
 on conflict(tenant_id,employee_id)do update set sites=excluded.sites,remote_days=excluded.remote_days,field_until=excluded.field_until,qr=excluded.qr;
 else raise exception 'INVALID_COMMAND';end if;
 return '{"ok":true}';
end$$;
revoke all on function attend_private.shift_action(uuid,jsonb),attend_private.check_site(uuid,uuid,date,jsonb,jsonb) from public,anon,authenticated;
create function public.shift_info(p_tenant uuid,p_branch uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(p_tenant);outval jsonb;
begin
 if r is null or not attend_private.is_live(p_tenant) then raise exception 'FORBIDDEN';end if;
 if p_branch is null then
 select coalesce(jsonb_object_agg(employee_id,case when r in ('owner','platform_owner')then to_jsonb(x) else jsonb_build_object('qr',qr) end),'{}') into outval from attend_private.clock_rules x where tenant_id=p_tenant and (r in('owner','platform_owner') or employee_id in(select employee_id from attend_private.members where tenant_id=p_tenant and user_id=auth.uid()));
 return outval;
 end if;
 if r not in('owner','platform_owner') or not exists(select from attend_private.branches where tenant_id=p_tenant and id=p_branch)then raise exception 'FORBIDDEN';end if;
 insert into attend_private.clock_codes as z(tenant_id,branch_id,expires)values(p_tenant,p_branch,now()+interval '90 seconds')
 on conflict(tenant_id,branch_id)do update set token=excluded.token,expires=excluded.expires where z.expires<=now();
 return(select jsonb_build_object('token',token,'expires',expires) from attend_private.clock_codes where tenant_id=p_tenant and branch_id=p_branch);
end$$;
revoke all on function public.shift_info(uuid,uuid) from public,anon;
grant execute on function public.shift_info(uuid,uuid) to authenticated;
create function attend_private.punch_evidence(prior jsonb,loc jsonb,action text) returns jsonb
language plpgsql set search_path='' as $$
declare tm timestamptz:=clock_timestamp(); secs numeric; distance_m numeric; origin jsonb;
begin
 if action='in' then return jsonb_build_object('punchStart',tm);end if;
 if action<>'out' or prior->>'punchStart' is null then return '{}';end if;
 secs:=extract(epoch from tm-(prior->>'punchStart')::timestamptz);
 origin:=prior->'position';
 if origin is not null and secs>0 and secs<3600 then
 distance_m:=6371000*2*asin(sqrt(least(1,power(sin(radians(((origin->>'latitude')::numeric-(loc->>'latitude')::numeric)/2)),2)+cos(radians((loc->>'latitude')::numeric))*cos(radians((origin->>'latitude')::numeric))*power(sin(radians(((origin->>'longitude')::numeric-(loc->>'longitude')::numeric)/2)),2))));
 end if;
 return jsonb_build_object('punchEnd',tm,'reviewTravel',coalesce(distance_m>greatest(500,secs*100),false));
end$$;
revoke all on function attend_private.punch_evidence(jsonb,jsonb,text) from public,anon,authenticated;
do $$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
a text:=$x$elsif kind='schedule.save'then$x$;
b text:=$x$select payload into bdata from attend_private.branches where id=(emp->>'branchId')::uuid and tenant_id=t;$x$;
z text:=$x$if kind='attendance.clock'and c->>'action'='out'then$x$;
begin
 if strpos(f,a)=0 or strpos(f,b)=0 or strpos(f,z)=0 then raise exception 'COMMAND_VERSION';end if;
 f:=replace(f,a,$x$elsif kind in ('shift.deputy','shift.swap','shift.pause','shift.rules','shift.batch','shift.import')then result:=attend_private.shift_action(t,c);$x$||a);
 f:=replace(f,b,b||$x$
 if attend_private.check_site(t,eid,d,loc,bdata) then bdata:=jsonb_build_object('lat',lat,'lng',lng,'radius',51);end if;
 loc:=loc-'qr';
 $x$);
 f:=replace(f,z,$x$if old?'pauseAt' and (kind='attendance.manual' or c->>'action'='out')then raise exception 'PAUSE_ACTIVE';end if;$x$||z);
 if strpos(f,$x$if kind='attendance.clock'then val:=val||jsonb_build_object('photoPath'$x$)=0 then raise exception 'PUNCH_VERSION';end if;
 f:=replace(f,$x$if kind='attendance.clock'then val:=val||jsonb_build_object('photoPath'$x$,$x$if kind='attendance.manual'then val:=val-'punchStart'-'punchEnd'-'reviewTravel';end if;
 if kind='attendance.clock'then val:=val||attend_private.punch_evidence(old,loc,c->>'action')||jsonb_build_object('photoPath'$x$);
 execute f;
end$$;
notify pgrst,'reload schema';
