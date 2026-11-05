-- Dated employee exceptions. Company policy remains the default and owns all pay rules.
create table attend_private.employee_schedules(
 id uuid not null default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,
 effective_from date not null,effective_to date,payload jsonb not null,revision integer not null default 1,
 created_by uuid not null,created_at timestamptz not null default now(),
 primary key(tenant_id,employee_id,effective_from),unique(id),
 foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id),
 check(effective_to is null or effective_to>=effective_from));
alter table attend_private.employee_schedules enable row level security;
revoke all on attend_private.employee_schedules from public,anon,authenticated;
create function attend_private.employee_policy(t uuid,e uuid,d date)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p jsonb;s attend_private.employee_schedules;begin
p:=coalesce(attend_private.policy_for(t,d),(select payload->'policy'from attend_private.tenants where id=t));
select *into s from attend_private.employee_schedules where tenant_id=t and employee_id=e and effective_from<=d order by effective_from desc limit 1;
if not found or s.payload->'inherit'='true'::jsonb or(s.effective_to is not null and s.effective_to<d)then return p;end if;
return p||jsonb_build_object('start',s.payload->>'start','end',s.payload->>'end','weekdays',s.payload->'weekdays','overnight',attend_private.minute(s.payload->>'end')<attend_private.minute(s.payload->>'start'),'scheduleId',s.id,'scheduleLabel',s.payload->>'label');end$$;
revoke all on function attend_private.employee_policy(uuid,uuid,date)from public,anon,authenticated;
create function attend_private.can_manage_schedules(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->'canManageSchedules'='true'::jsonb)),false)$$;
revoke all on function attend_private.can_manage_schedules(uuid)from public,anon;
grant execute on function attend_private.can_manage_schedules(uuid)to authenticated;
create function attend_private.schedule_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare e uuid;f date;u date;today date;body jsonb;old attend_private.employee_schedules;boundary date;prev jsonb;curr jsonb;ids uuid[];begin
if not attend_private.can_manage_schedules(t)then raise exception 'FORBIDDEN';end if;
perform attend_private.require_json(c,array['employeeIds','effectiveFrom','inherit'],array['array','string','boolean'],'INVALID_SCHEDULE');
if jsonb_array_length(c->'employeeIds')not between 1 and 100 or exists(select from jsonb_array_elements(c->'employeeIds')x where jsonb_typeof(x)is distinct from'string')then raise exception 'INVALID_SCHEDULE';end if;
select array_agg(value::uuid)into ids from jsonb_array_elements_text(c->'employeeIds');if cardinality(ids)<>(select count(distinct x)from unnest(ids)x)then raise exception 'INVALID_SCHEDULE';end if;
today:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;
begin f:=(c->>'effectiveFrom')::date;u:=nullif(c->>'effectiveTo','')::date;exception when others then raise exception 'INVALID_SCHEDULE';end;
if f<today or f>today+730 or(u is not null and(u<f or u>f+730))then raise exception 'INVALID_SCHEDULE_DATE';end if;
perform attend_private.unlocked(t,f::text);if u is not null then perform attend_private.unlocked_range(t,f,u);end if;
if c->'inherit'='false'::jsonb then
 perform attend_private.require_json(c,array['start','end','weekdays','label'],array['string','string','array','string'],'INVALID_SCHEDULE');
 if length(trim(c->>'label'))not between 1 and 80 or attend_private.minute(c->>'start')=attend_private.minute(c->>'end')or jsonb_array_length(c->'weekdays')not between 1 and 7 or exists(select from jsonb_array_elements(c->'weekdays')x where jsonb_typeof(x)is distinct from'number'or x::text!~'^[0-6]$')or(select count(*)<>count(distinct value)from jsonb_array_elements(c->'weekdays'))then raise exception 'INVALID_SCHEDULE';end if;
 body:=jsonb_build_object('inherit',false,'start',c->>'start','end',c->>'end','weekdays',c->'weekdays','label',trim(c->>'label'));
else body:='{"inherit":true}';u:=null;end if;
foreach e in array ids loop
 if not exists(select from attend_private.employees where tenant_id=t and id=e and payload->'active'='true'::jsonb)then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 if attend_private.role_for(t)='hr'and exists(select from attend_private.employees where tenant_id=t and id=e and payload->>'role'='owner')then raise exception 'FORBIDDEN';end if;
 select *into old from attend_private.employee_schedules where tenant_id=t and employee_id=e and effective_from=f for update;
 if old.id is not null and c->'revisions'->>e::text is null then raise exception 'STALE_SCHEDULE';end if;
 if coalesce((c->'revisions'->>e::text)::integer,0)<>coalesce(old.revision,0)then raise exception 'STALE_SCHEDULE';end if;
 if not exists(select from attend_private.employee_schedules where tenant_id=t and employee_id=e and effective_from=f)and(select count(*)from attend_private.employee_schedules where tenant_id=t and employee_id=e and effective_from>=today)>100 then raise exception 'SCHEDULE_LIMIT';end if;
 insert into attend_private.employee_schedules(tenant_id,employee_id,effective_from,effective_to,payload,created_by)values(t,e,f,u,body,auth.uid())on conflict(tenant_id,employee_id,effective_from)do update set payload=excluded.payload,effective_to=excluded.effective_to,revision=employee_schedules.revision+1,created_by=auth.uid(),created_at=now();
 -- Different versions must not create overlapping shifts at a transition.
 for boundary in select distinct v from(select effective_from v from attend_private.employee_schedules where tenant_id=t and employee_id=e union select effective_to+1 from attend_private.employee_schedules where tenant_id=t and employee_id=e and effective_to is not null)q loop
  prev:=attend_private.employee_policy(t,e,boundary-1);curr:=attend_private.employee_policy(t,e,boundary);
  if prev->'overnight'='true'::jsonb and prev->'weekdays'@>jsonb_build_array(extract(dow from boundary-1)::int)and curr->'weekdays'@>jsonb_build_array(extract(dow from boundary)::int)and attend_private.minute(prev->>'end')>attend_private.minute(curr->>'start')then raise exception 'SCHEDULE_OVERLAP';end if;
 end loop;
 insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,e,auth.uid(),'schedule.updated',jsonb_build_object('label',body->>'label','inherit',body->'inherit','effectiveFrom',f,'effectiveTo',u,'start',body->>'start','end',body->>'end'));
end loop;return '{"ok":true}';end$$;
revoke all on function attend_private.schedule_command(uuid,jsonb)from public,anon,authenticated;
-- Overnight times are mapped to elapsed minutes from the shift's start date.
create or replace function attend_private.calculate(p jsonb,salary numeric,it text,ot text,allowed int default null)returns jsonb language plpgsql immutable set search_path='' as $$
declare scheduled int:=attend_private.minute(p->>'start');startm int;actual int:=attend_private.minute(it);endm int:=attend_private.minute(p->>'end');outm int;late int;ded numeric:=0;units numeric;overpay numeric:=0;night boolean:=coalesce((p->>'overnight')::boolean,false);begin
if night then endm:=endm+1440;if actual<scheduled and actual<=attend_private.minute(p->>'end')then actual:=actual+1440;end if;end if;
startm:=coalesce(allowed,scheduled);if night and startm<scheduled then startm:=startm+1440;end if;
late:=greatest(0,actual-startm-(p->>'grace')::int);
if p->>'lateMode'='minute'then ded:=late*(p->>'minuteRate')::numeric;
elsif p->>'lateMode'='fixed'then if late>0 then ded:=(p->>'fixedPenalty')::numeric;end if;
elsif late>0 then select(x->>'units')::numeric into units from jsonb_array_elements(p->'tiers')x where actual-startm>=(x->>'after')::int order by(x->>'after')::int desc limit 1;ded:=salary*coalesce(units,0)/(p->>'dayDivisor')::numeric;end if;
if coalesce(ot,'')<>''then outm:=attend_private.minute(ot);if night and outm<scheduled then outm:=outm+1440;end if;if outm<actual then raise exception 'INVALID_DEPARTURE';end if;if(p->>'overtimeEnabled')::boolean and outm-endm>=(p->>'overtimeAfter')::int then overpay:=salary*(outm-endm)*(p->>'overtimeFactor')::numeric/((p->>'dayDivisor')::numeric*(endm-scheduled));end if;end if;
return jsonb_build_object('lateMinutes',greatest(0,actual-startm),'deduction',round(ded,2),'overtime',round(overpay,2));end$$;
-- A night shift remains attached to its start date, including across month end.
create function attend_private.employee_attendance_day(t uuid,e uuid,localnow timestamp,action text)returns date language plpgsql stable security definer set search_path='' as $$
declare d date:=localnow::date;pol jsonb;open_day date;begin
if action='out'then
 select day into open_day from attend_private.records where tenant_id=t and employee_id=e and day=d-1 and payload->'policy'->'overnight'='true'::jsonb and coalesce(payload->>'inTime','')<>''and coalesce(payload->>'outTime','')=''and localnow<(day::timestamp+attend_private.minute(payload->'policy'->>'start')*interval '1 minute'+interval '24 hours')limit 1;
 if open_day is not null then return open_day;end if;
end if;
pol:=attend_private.employee_policy(t,e,d-1);
if pol->'overnight'='true'::jsonb and pol->'weekdays'@>jsonb_build_array(extract(dow from d-1)::int)and extract(hour from localnow)*60+extract(minute from localnow)<=attend_private.minute(pol->>'end')then return d-1;end if;
return d;end$$;
revoke all on function attend_private.employee_attendance_day(uuid,uuid,timestamp,text)from public,anon,authenticated;
create function attend_private.schedule_permission_hours(t uuid,e uuid,f date,u date,days jsonb,kind text,m integer)returns numeric language plpgsql stable security definer set search_path='' as $$
declare d date;p jsonb;startm int;endm int;allowed int;total numeric:=0;n integer:=0;begin
if u<f or u-f>366 or m not between 0 and 1439 then raise exception 'INVALID_REQUEST';end if;
for d in select generate_series(f,u,interval '1 day')::date loop
p:=coalesce((select payload->'policy'from attend_private.records where tenant_id=t and employee_id=e and day=d),attend_private.employee_policy(t,e,d));
if not p->'weekdays'@>jsonb_build_array(extract(dow from d)::int)or(jsonb_array_length(days)>0 and not days@>jsonb_build_array(extract(dow from d)::int))then continue;end if;
startm:=attend_private.minute(p->>'start');endm:=attend_private.minute(p->>'end');allowed:=m;
if p->'overnight'='true'::jsonb then endm:=endm+1440;if allowed<startm then allowed:=allowed+1440;end if;end if;
if kind='arrival'then if allowed<startm or allowed>=endm then raise exception 'INVALID_REQUEST';end if;total:=total+(allowed-startm)/60.0;
else if allowed<=startm or allowed>endm then raise exception 'INVALID_REQUEST';end if;total:=total+(endm-allowed)/60.0;end if;n:=n+1;
end loop;if n=0 then raise exception 'NON_WORKDAY';end if;return total;end$$;
revoke all on function attend_private.schedule_permission_hours(uuid,uuid,date,date,jsonb,text,integer)from public,anon,authenticated;
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:=$f$d:=(now()at time zone(p->>'timezone'))::date;it:=to_char(now()at time zone(p->>'timezone'),'HH24:MI');$f$;
 if position(anchor in def)=0 then raise exception 'CLOCK_SCHEDULE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$d:=attend_private.employee_attendance_day(t,eid,now()at time zone(p->>'timezone'),c->>'action');it:=to_char(now()at time zone(p->>'timezone'),'HH24:MI');$n$);
 anchor:='p:=coalesce(attend_private.policy_for(t,d),p);';if position(anchor in def)=0 then raise exception 'CAPTURE_POLICY_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$p:=coalesce((select payload->'policy'from attend_private.records where tenant_id=t and employee_id=eid and day=d),attend_private.employee_policy(t,eid,d));$n$);
 def:=replace(def,$f$attend_private.policy_for(t,(old->>'start')::date)$f$,$n$attend_private.employee_policy(t,req.employee_id,(old->>'start')::date)$n$);
 def:=replace(def,$f$if not tenant->'policy'->'weekdays'@>jsonb_build_array(extract(dow from(old->>'start')::date)::int)$f$,$n$if not coalesce((select payload->'policy'from attend_private.records where tenant_id=t and employee_id=req.employee_id and day=(old->>'start')::date),attend_private.employee_policy(t,req.employee_id,(old->>'start')::date))->'weekdays'@>jsonb_build_array(extract(dow from(old->>'start')::date)::int)$n$);
 def:=replace(def,$f$where tenant->'policy'->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)$f$,$n$where attend_private.employee_policy(t,req.employee_id,dd::date)->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)$n$);
 anchor:=$f$if c->>'kind'='arrival'and((c->>'minutes')::int<attend_private.minute(tenant->'policy'->>'start')or(c->>'minutes')::int>=attend_private.minute(tenant->'policy'->>'end'))then raise exception 'INVALID_REQUEST';end if;
if c->>'kind'='departure'and((c->>'minutes')::int<=attend_private.minute(tenant->'policy'->>'start')or(c->>'minutes')::int>attend_private.minute(tenant->'policy'->>'end'))then raise exception 'INVALID_REQUEST';end if;$f$;
 if position(anchor in def)=0 then raise exception 'PERMISSION_SCHEDULE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$if c->>'kind'in('arrival','departure')then perform attend_private.schedule_permission_hours(t,eid,(c->>'start')::date,(c->>'end')::date,c->'weekdays',c->>'kind',(c->>'minutes')::int);end if;$n$);
 anchor:=$f$hours:=greatest(0,case when old->>'kind'='arrival'then(old->>'minutes')::int-attend_private.minute(tenant->'policy'->>'start')else attend_private.minute(tenant->'policy'->>'end')-(old->>'minutes')::int end)/60.0*n;$f$;
 if position(anchor in def)=0 then raise exception 'PERMISSION_HOURS_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$hours:=attend_private.schedule_permission_hours(t,req.employee_id,(old->>'start')::date,(old->>'end')::date,old->'weekdays',old->>'kind',(old->>'minutes')::int);$n$);
 -- Only the owner can grant the new independent HR permission.
 anchor:=$f$val:=jsonb_build_object('canManageEmployeeFiles'$f$;
 if position(anchor in def)=0 then raise exception 'SCHEDULE_GRANT_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$if c?'canManageSchedules'and jsonb_typeof(c->'canManageSchedules')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if coalesce((c->>'canManageSchedules')::boolean,false)and(c->>'role'<>'hr'or role='hr')then raise exception 'FORBIDDEN';end if;
val:=jsonb_build_object('canManageSchedules',case when c->>'role'='hr'then coalesce((c->>'canManageSchedules')::boolean,(old->>'canManageSchedules')::boolean,false)else false end,'canManageEmployeeFiles'$n$);
 def:=replace(def,$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$,$n$elsif kind='schedule.save'then result:=attend_private.schedule_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$n$);execute def;
 def:=pg_get_functiondef('attend_private.track_employee_history()'::regprocedure);
 def:=replace(def,$f$'canManageEmployeeFiles']$f$,$n$'canManageEmployeeFiles','canManageSchedules']$n$);execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);
 anchor:='return outjson;end';if position(anchor in def)=0 then raise exception 'SCHEDULE_WORKSPACE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$
if attend_private.is_live(t)or pr='platform_owner'then
 outjson:=outjson||jsonb_build_object('workSchedules',(select coalesce(jsonb_agg(jsonb_build_object('id',ss.id,'employeeId',ss.employee_id,'effectiveFrom',ss.effective_from,'effectiveTo',ss.effective_to,'revision',ss.revision)||ss.payload order by ss.effective_from desc),'[]')from attend_private.employee_schedules ss where ss.tenant_id=t and ss.employee_id in(select(x->>'id')::uuid from jsonb_array_elements(outjson->'employees')x)and(ss.effective_from>=(now()at time zone(c->'policy'->>'timezone'))::date or ss.effective_from=(select max(z.effective_from)from attend_private.employee_schedules z where z.tenant_id=t and z.employee_id=ss.employee_id and z.effective_from<=(now()at time zone(c->'policy'->>'timezone'))::date))),
 'currentSchedules',(select coalesce(jsonb_object_agg(x->>'id',jsonb_build_object('start',p->>'start','end',p->>'end','weekdays',p->'weekdays','overnight',coalesce(p->'overnight','false'::jsonb),'scheduleId',p->>'scheduleId','scheduleLabel',p->>'scheduleLabel')),'{}')from jsonb_array_elements(outjson->'employees')x cross join lateral(select attend_private.employee_policy(t,(x->>'id')::uuid,(now()at time zone(c->'policy'->>'timezone'))::date)p)pol));
 if emp is not null then
  outjson:=outjson||jsonb_build_object('attendancePolicy',attend_private.employee_policy(t,emp,attend_private.employee_attendance_day(t,emp,now()at time zone(c->'policy'->>'timezone'),'out')),'attendanceDay',attend_private.employee_attendance_day(t,emp,now()at time zone(c->'policy'->>'timezone'),'out'),'activeAttendance',(select payload||jsonb_build_object('id',id,'employeeId',employee_id,'day',day)from attend_private.records where tenant_id=t and employee_id=emp and day=attend_private.employee_attendance_day(t,emp,now()at time zone(c->'policy'->>'timezone'),'out')));
 end if;
end if;
return outjson;end$n$);execute def;
end$patch$;
-- Absence reconciliation and reminders use each employee's schedule on that date.
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);
 anchor:=$f$if not pol->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)or exists(select from attend_private.month_locks$f$;
 if position(anchor in def)=0 then raise exception 'RECONCILE_SCHEDULE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$if exists(select from attend_private.month_locks$n$);
 anchor:=$f$and(created_at at time zone tz)::date<=dd loop$f$;
 if position(anchor in def)=0 then raise exception 'RECONCILE_EMPLOYEE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,anchor||$n$
pol:=attend_private.employee_policy(co.id,e.id,dd);
if not pol->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)then continue;end if;
$n$);
 anchor:=$f$cutoff:=greatest(attend_private.minute(pol->>'end'),coalesce(allowm,0));if dd=localnow::date and extract(hour from localnow)*60+extract(minute from localnow)<cutoff then continue;end if;$f$;
 if position(anchor in def)=0 then raise exception 'RECONCILE_CUTOFF_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$cutoff:=attend_private.minute(pol->>'end')+case when pol->'overnight'='true'::jsonb then 1440 else 0 end;
if allowm is not null and pol->'overnight'='true'::jsonb and allowm<attend_private.minute(pol->>'start')then allowm:=allowm+1440;end if;
cutoff:=greatest(cutoff,coalesce(allowm,0));if dd::timestamp+cutoff*interval '1 minute'>localnow then continue;end if;$n$);
 -- Replace just the old reminder block; keep subscription/renewal processing intact.
 anchor:=substring(def from position('-- Server-driven attendance reminders'in def) for position('-- Renewal reminders'in def)-position('-- Server-driven attendance reminders'in def));
 if length(anchor)<100 then raise exception 'REMINDER_BLOCK_CHANGED';end if;
 def:=replace(def,anchor,$n$-- Server-driven attendance reminders, keyed by the shift's start date.
for recipients in select m.user_id,m.employee_id from attend_private.members m join attend_private.employees reminder_employee on reminder_employee.id=m.employee_id and reminder_employee.tenant_id=m.tenant_id where m.tenant_id=co.id and(reminder_employee.payload->>'active')::boolean loop
for dd in select generate_series(localnow::date-1,localnow::date,interval '1 day')::date loop
 pol:=attend_private.employee_policy(co.id,recipients.employee_id,dd);
 if not pol->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)or exists(select from attend_private.requests where tenant_id=co.id and employee_id=recipients.employee_id and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=dd and(payload->>'end')::date>=dd)then continue;end if;
 select(payload->>'minutes')::int into allowm from attend_private.requests where tenant_id=co.id and employee_id=recipients.employee_id and payload->>'kind'='arrival'and payload->>'status'='approved'and(payload->>'start')::date<=dd and(payload->>'end')::date>=dd and(jsonb_array_length(payload->'weekdays')=0 or payload->'weekdays'@>jsonb_build_array(extract(dow from dd)::int))order by created_at desc limit 1;
 cutoff:=coalesce(allowm,attend_private.minute(pol->>'start'));if pol->'overnight'='true'::jsonb and cutoff<attend_private.minute(pol->>'start')then cutoff:=cutoff+1440;end if;
 if localnow between dd::timestamp+(cutoff-15)*interval '1 minute'and dd::timestamp+(cutoff+15)*interval '1 minute'and not exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>'')and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='تذكير الحضور / Check-in reminder'and body like dd::text||'%')then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'تذكير الحضور / Check-in reminder',dd::text||' · موعد حضورك اقترب. / Your shift is starting.');end if;
 cutoff:=attend_private.minute(pol->>'end')+case when pol->'overnight'='true'::jsonb then 1440 else 0 end;
 if localnow between dd::timestamp+(cutoff-15)*interval '1 minute'and dd::timestamp+(cutoff+15)*interval '1 minute'and exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>''and coalesce(payload->>'outTime','')='')and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='تذكير الانصراف / Check-out reminder'and body like dd::text||'%')then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'تذكير الانصراف / Check-out reminder',dd::text||' · قبل ما تنهي يومك، سجّل انصرافك. / Remember to check out.');end if;
end loop;end loop;
$n$);execute def;
end$patch$;
