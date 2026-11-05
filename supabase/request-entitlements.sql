-- Company defaults + opt-in employee exceptions. All limits are optional (0 = unlimited).
create function attend_private.valid_request_limits(v jsonb,exception boolean default false)returns void language plpgsql immutable set search_path='' as $$
declare k text;n jsonb;mx numeric;begin
if v is null then return;end if;if jsonb_typeof(v)is distinct from'object'then raise exception 'INVALID_REQUEST_LIMITS';end if;
for k,n in select *from jsonb_each(v)loop
 mx:=case k when'leaveMaxConsecutive'then 366 when'leaveMaxMonthlyDays'then 31 when'leaveMaxMonthlyRequests'then 100 when'leaveNoticeDays'then 90 when'permissionMaxWeeklyCount'then 100 when'permissionMaxMonthlyCount'then 100 when'permissionMaxHours'then 24 when'permissionMaxMonthlyHours'then 1000 else case when exception and k='leaveDays'then 366 when exception and k='permissionHours'then 1000 else -1 end end;
 if jsonb_typeof(n)is distinct from'number'then raise exception 'INVALID_REQUEST_LIMITS';end if;
 if n::text::numeric<0 or n::text::numeric>mx or(k not in('permissionMaxHours','permissionMaxMonthlyHours','leaveDays','permissionHours')and n::text::numeric<>trunc(n::text::numeric))then raise exception 'INVALID_REQUEST_LIMITS';end if;
end loop;end$$;
revoke all on function attend_private.valid_request_limits(jsonb,boolean)from public,anon,authenticated;
create function attend_private.can_manage_entitlements(t uuid)returns boolean language sql stable security definer set search_path='' as $$select coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->'canManageEntitlements'='true'::jsonb)),false)$$;
revoke all on function attend_private.can_manage_entitlements(uuid)from public,anon,authenticated;
-- Baselines preserve already consumed leave/hours when company allowances change.
update attend_private.employees e set payload=e.payload||jsonb_build_object('leaveAllowanceBase',(t.payload->'policy'->>'leaveDays')::numeric,'permissionAllowanceBase',(t.payload->'policy'->>'permissionHours')::numeric,'leaveConsumed',(t.payload->'policy'->>'leaveDays')::numeric-(e.payload->>'leaveBalance')::numeric,'permissionConsumed',(t.payload->'policy'->>'permissionHours')::numeric-(e.payload->>'permissionBalance')::numeric)from attend_private.tenants t where t.id=e.tenant_id;
create function attend_private.entitlement_policy(t uuid,e uuid,d date)returns jsonb language sql stable security definer set search_path='' as $$select coalesce(p->'requestLimits','{}')||jsonb_build_object('leaveDays',p->'leaveDays','permissionHours',p->'permissionHours')||coalesce(nullif(x.payload->'requestException','null'::jsonb),'{}')from attend_private.employees x cross join lateral(select coalesce(attend_private.policy_for(t,d),(select payload->'policy'from attend_private.tenants where id=t))p)v where x.tenant_id=t and x.id=e$$;
revoke all on function attend_private.entitlement_policy(uuid,uuid,date)from public,anon,authenticated;
create function attend_private.entitlement_employee(t uuid,e uuid)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v jsonb;p jsonb;today date;begin
select payload into v from attend_private.employees where tenant_id=t and id=e;if v is null then return null;end if;
today:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;p:=attend_private.entitlement_policy(t,e,today);
v:=v||jsonb_build_object('leaveConsumed',coalesce((v->>'leaveConsumed')::numeric,coalesce((v->>'leaveAllowanceBase')::numeric,(p->>'leaveDays')::numeric)-(v->>'leaveBalance')::numeric),'permissionConsumed',coalesce((v->>'permissionConsumed')::numeric,coalesce((v->>'permissionAllowanceBase')::numeric,(p->>'permissionHours')::numeric)-(v->>'permissionBalance')::numeric));
return v||jsonb_build_object('leaveBalance',greatest(0,(p->>'leaveDays')::numeric-coalesce((v->>'leaveConsumed')::numeric,coalesce((v->>'leaveAllowanceBase')::numeric,(p->>'leaveDays')::numeric)-(v->>'leaveBalance')::numeric)),'permissionBalance',greatest(0,(p->>'permissionHours')::numeric-coalesce((v->>'permissionConsumed')::numeric,coalesce((v->>'permissionAllowanceBase')::numeric,(p->>'permissionHours')::numeric)-(v->>'permissionBalance')::numeric)),'leaveAllowanceBase',(p->>'leaveDays')::numeric,'permissionAllowanceBase',(p->>'permissionHours')::numeric);end$$;
revoke all on function attend_private.entitlement_employee(uuid,uuid)from public,anon,authenticated;
-- Chargeable dates are computed from each employee's effective schedule, never client counts.
create function attend_private.request_units(t uuid,e uuid,v jsonb)returns table(day date,qty numeric)language plpgsql stable security definer set search_path='' as $$
declare dd date;p jsonb;begin
if(v->>'end')::date<(v->>'start')::date or(v->>'end')::date-(v->>'start')::date>366 then raise exception 'INVALID_DATES';end if;
if v->>'status'='approved'and jsonb_typeof(v->'entitlementUnits')='array'then return query select(x->>'day')::date,(x->>'qty')::numeric from jsonb_array_elements(v->'entitlementUnits')x;return;end if;
for dd in select generate_series((v->>'start')::date,(v->>'end')::date,interval '1 day')::date loop
 p:=attend_private.employee_policy(t,e,dd);if not p->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)then continue;end if;
 if v->>'kind'='leave'then day:=dd;qty:=1;return next;
 elsif v->>'kind'in('arrival','departure')and(coalesce(jsonb_array_length(v->'weekdays'),0)=0 or v->'weekdays'@>jsonb_build_array(extract(dow from dd)::int))then
  day:=dd;qty:=attend_private.schedule_permission_hours(t,e,dd,dd,'[]',v->>'kind',(v->>'minutes')::int);if qty>0 then return next;end if;
 end if;
end loop;end$$;
revoke all on function attend_private.request_units(uuid,uuid,jsonb)from public,anon,authenticated;
create function attend_private.validate_entitlement_request(t uuid,e uuid,v jsonb,exclude_id uuid default null,approval boolean default false)returns jsonb language plpgsql security definer set search_path='' as $$
declare lim jsonb;emp jsonb;row record;r record;dd date;total numeric;held numeric;used numeric;cnt integer;maxv numeric;today date;candidate jsonb;combined jsonb;streak integer:=0;hit boolean:=false;onleave boolean;workday boolean;f date;u date;month_start date;week_start date;begin
if v->>'kind'not in('leave','arrival','departure')then return v;end if;
f:=(v->>'start')::date;u:=(v->>'end')::date;today:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;
emp:=attend_private.entitlement_employee(t,e);if emp is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
select coalesce(jsonb_agg(jsonb_build_object('day',day,'qty',qty)),'[]'),coalesce(sum(qty),0)into candidate,total from attend_private.request_units(t,e,v);if total<=0 then raise exception 'NON_WORKDAY';end if;
-- Pending rows reserve balance; approved rows have already reduced the stored balance.
select coalesce(sum(z.qty),0)into held from attend_private.requests q cross join lateral attend_private.request_units(t,e,q.payload)z where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'status'='pending'and(case when v->>'kind'='leave'then q.payload->>'kind'='leave'else q.payload->>'kind'in('arrival','departure')end);
select min(case when v->>'kind'='leave'then greatest(0,(attend_private.entitlement_policy(t,e,(x->>'day')::date)->>'leaveDays')::numeric-(emp->>'leaveConsumed')::numeric)else greatest(0,(attend_private.entitlement_policy(t,e,(x->>'day')::date)->>'permissionHours')::numeric-(emp->>'permissionConsumed')::numeric)end)into used from jsonb_array_elements(candidate)x;
if total+held>least(used,(case when v->>'kind'='leave'then(emp->>'leaveBalance')::numeric else(emp->>'permissionBalance')::numeric end))then raise exception 'REQUEST_BALANCE_RESERVED';end if;
-- Reject conflicting reservations on an actual workday, including mixed leave/permission.
if exists(select from attend_private.requests q cross join lateral attend_private.request_units(t,e,q.payload)z where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'status'in('pending','approved')and q.payload->>'kind'in('leave','arrival','departure')and(q.payload->>'kind'='leave'or v->>'kind'='leave'or q.payload->>'kind'=v->>'kind')and exists(select from jsonb_array_elements(candidate)x where(x->>'day')::date=z.day))then raise exception 'OVERLAPPING_REQUEST';end if;
select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'day',z.day,'qty',z.qty,'kind',q.payload->>'kind')),'[]')into combined from attend_private.requests q cross join lateral attend_private.request_units(t,e,q.payload)z where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'status'in('pending','approved')and q.payload->>'kind'in('leave','arrival','departure')and(q.payload->>'end')::date>=f-366 and(q.payload->>'start')::date<=u+366;
for row in select *from jsonb_to_recordset(candidate)as x(day date,qty numeric)loop
 lim:=attend_private.entitlement_policy(t,e,row.day);month_start:=date_trunc('month',row.day)::date;week_start:=row.day-extract(dow from row.day)::int;
 if v->>'kind'='leave'then
  maxv:=coalesce((lim->>'leaveNoticeDays')::numeric,0);if not approval and maxv>0 and f<today+maxv::int then raise exception 'LEAVE_NOTICE_LIMIT';end if;
  maxv:=coalesce((lim->>'leaveMaxMonthlyDays')::numeric,0);
  select count(*)into cnt from jsonb_to_recordset(candidate)as x(day date,qty numeric)where x.day>=month_start and x.day<(month_start+interval '1 month')::date;
  select count(*)into used from jsonb_to_recordset(combined)as x(day date,kind text)where kind='leave'and x.day>=month_start and x.day<(month_start+interval '1 month')::date;
  if maxv>0 and cnt+used>maxv then raise exception 'LEAVE_MONTHLY_DAYS_LIMIT';end if;
  maxv:=coalesce((lim->>'leaveMaxMonthlyRequests')::numeric,0);
  select count(distinct id)into cnt from jsonb_to_recordset(combined)as x(id text,day date,kind text)where kind='leave'and x.day>=month_start and x.day<(month_start+interval '1 month')::date;
  if maxv>0 and cnt+1>maxv then raise exception 'LEAVE_MONTHLY_REQUESTS_LIMIT';end if;
 else
  maxv:=coalesce((lim->>'permissionMaxHours')::numeric,0);if maxv>0 and row.qty>maxv then raise exception 'PERMISSION_HOURS_LIMIT';end if;
  select count(*)into cnt from jsonb_to_recordset(candidate)as x(day date,qty numeric)where x.day>=week_start and x.day<week_start+7;
  select count(*)into used from jsonb_to_recordset(combined)as x(day date,kind text)where kind in('arrival','departure')and x.day>=week_start and x.day<week_start+7;
  maxv:=coalesce((lim->>'permissionMaxWeeklyCount')::numeric,0);if maxv>0 and cnt+used>maxv then raise exception 'PERMISSION_WEEKLY_LIMIT';end if;
  select count(*),sum(qty)into cnt,held from jsonb_to_recordset(candidate)as x(day date,qty numeric)where x.day>=month_start and x.day<(month_start+interval '1 month')::date;
  select count(*),coalesce(sum(qty),0)into used,total from jsonb_to_recordset(combined)as x(day date,qty numeric,kind text)where kind in('arrival','departure')and x.day>=month_start and x.day<(month_start+interval '1 month')::date;
  maxv:=coalesce((lim->>'permissionMaxMonthlyCount')::numeric,0);if maxv>0 and cnt+used>maxv then raise exception 'PERMISSION_MONTHLY_LIMIT';end if;
  maxv:=coalesce((lim->>'permissionMaxMonthlyHours')::numeric,0);if maxv>0 and held+total>maxv then raise exception 'PERMISSION_MONTHLY_HOURS_LIMIT';end if;
 end if;
end loop;
-- Count connected workdays across separate requests; weekends do not break the run.
if v->>'kind'='leave'and exists(select from jsonb_array_elements(candidate)x where coalesce((attend_private.entitlement_policy(t,e,(x->>'day')::date)->>'leaveMaxConsecutive')::numeric,0)>0)then
 for dd in select generate_series(f-366,u+366,interval '1 day')::date loop
  workday:=attend_private.employee_policy(t,e,dd)->'weekdays'@>jsonb_build_array(extract(dow from dd)::int);if not workday then continue;end if;
  onleave:=exists(select from jsonb_array_elements(candidate)x where(x->>'day')::date=dd)or exists(select from jsonb_to_recordset(combined)as x(day date,kind text)where x.day=dd and kind='leave');
  if onleave then streak:=streak+1;hit:=hit or exists(select from jsonb_array_elements(candidate)x where(x->>'day')::date=dd);
  else if hit then for row in select(x->>'day')::date as day from jsonb_array_elements(candidate)x loop lim:=attend_private.entitlement_policy(t,e,row.day);maxv:=coalesce((lim->>'leaveMaxConsecutive')::numeric,0);if maxv>0 and streak>maxv then raise exception 'LEAVE_CONSECUTIVE_LIMIT';end if;end loop;end if;streak:=0;hit:=false;end if;
 end loop;
end if;
return v||jsonb_build_object('days',case when v->>'kind'='leave'then jsonb_array_length(candidate)else 0 end,'entitlementUnits',candidate);end$$;
revoke all on function attend_private.validate_entitlement_request(uuid,uuid,jsonb,uuid,boolean)from public,anon,authenticated;
-- Existing commands already lock the tenant and enforce auth, scopes, setup, receipts and audit.
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.onboard(text,text)'::regprocedure);def:=replace(def,'''leaveBalance'',21,''permissionBalance'',4','''leaveBalance'',21,''permissionBalance'',4,''leaveAllowanceBase'',21,''permissionAllowanceBase'',4,''leaveConsumed'',0,''permissionConsumed'',0');execute def;
 def:=pg_get_functiondef('attend_private.valid_policy(jsonb)'::regprocedure);anchor:='-- POLICY_INPUT_INTEGRITY_V1';if position(anchor in def)=0 then raise exception 'ENTITLEMENT_POLICY_ANCHOR';end if;def:=replace(def,anchor,$n$perform attend_private.valid_request_limits(p->'requestLimits');
-- POLICY_INPUT_INTEGRITY_V1$n$);execute def;
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:=$f$(old-'userId')is distinct from((c->'expectedEmployee')-'id'-'userId')$f$;if position(anchor in def)=0 then raise exception 'ENTITLEMENT_STALE_ANCHOR';end if;def:=replace(def,anchor,$n$(attend_private.entitlement_employee(t,rid)-'userId')is distinct from((c->'expectedEmployee')-'id'-'userId')$n$);
 anchor:=$f$val:=jsonb_build_object('canManageSchedules'$f$;if position(anchor in def)=0 then raise exception 'ENTITLEMENT_EMPLOYEE_ANCHOR';end if;
 def:=replace(def,anchor,$n$
if c?'requestException'and c->'requestException'<>'null'::jsonb then perform attend_private.valid_request_limits(c->'requestException',true);end if;
if c?'canManageEntitlements'and(jsonb_typeof(c->'canManageEntitlements')is distinct from'boolean'or(coalesce((c->>'canManageEntitlements')::boolean,false)and(c->>'role'<>'hr'or role='hr')))then raise exception 'FORBIDDEN';end if;
if role='hr'and old is null and not attend_private.can_manage_entitlements(t)and((c->>'leaveBalance')::numeric<>coalesce((attend_private.policy_for(t,(now()at time zone(tenant->'policy'->>'timezone'))::date)->>'leaveDays')::numeric,(tenant->'policy'->>'leaveDays')::numeric)or(c->>'permissionBalance')::numeric<>coalesce((attend_private.policy_for(t,(now()at time zone(tenant->'policy'->>'timezone'))::date)->>'permissionHours')::numeric,(tenant->'policy'->>'permissionHours')::numeric))then raise exception 'FORBIDDEN';end if;
if role='hr'and not attend_private.can_manage_entitlements(t)and(coalesce(c->'requestException',old->'requestException','null')is distinct from coalesce(old->'requestException','null')or(old is not null and((c->>'leaveBalance')::numeric<>(attend_private.entitlement_employee(t,rid)->>'leaveBalance')::numeric or(c->>'permissionBalance')::numeric<>(attend_private.entitlement_employee(t,rid)->>'permissionBalance')::numeric)))then raise exception 'FORBIDDEN';end if;
p:=coalesce(attend_private.policy_for(t,(now()at time zone(tenant->'policy'->>'timezone'))::date),tenant->'policy');
val:=jsonb_build_object('requestException',coalesce(c->'requestException',old->'requestException','null'),'canManageEntitlements',case when c->>'role'='hr'then coalesce((c->>'canManageEntitlements')::boolean,(old->>'canManageEntitlements')::boolean,false)else false end,'leaveAllowanceBase',coalesce(c->'requestException'->'leaveDays',case when not(c?'requestException')then old->'requestException'->'leaveDays'end,p->'leaveDays'),'permissionAllowanceBase',coalesce(c->'requestException'->'permissionHours',case when not(c?'requestException')then old->'requestException'->'permissionHours'end,p->'permissionHours'))||jsonb_build_object('canManageSchedules'$n$);
 anchor:=$f$insert into attend_private.requests(tenant_id,employee_id,payload)values(t,eid,val)returning id into rid;$f$;if position(anchor in def)=0 then raise exception 'ENTITLEMENT_REQUEST_ANCHOR';end if;def:=replace(def,anchor,$n$val:=attend_private.validate_entitlement_request(t,eid,val);
$n$||anchor);
 anchor:=$f$if(c->>'approve')::boolean then
select payload into emp from attend_private.employees where id=req.employee_id and tenant_id=t;$f$;if position(anchor in def)=0 then raise exception 'ENTITLEMENT_APPROVAL_ANCHOR';end if;
 def:=replace(def,anchor,$n$if(c->>'approve')::boolean then
old:=attend_private.validate_entitlement_request(t,req.employee_id,old,req.id,true);
select attend_private.entitlement_employee(t,req.employee_id)into emp;
-- Materialize current allowance before deducting; prior usage stays consumed.
update attend_private.employees set payload=payload||jsonb_build_object('leaveBalance',emp->'leaveBalance','permissionBalance',emp->'permissionBalance','leaveAllowanceBase',emp->'leaveAllowanceBase','permissionAllowanceBase',emp->'permissionAllowanceBase')where tenant_id=t and id=req.employee_id;$n$);
 anchor:='insert into attend_private.employees(id,tenant_id,payload)values(rid,t,coalesce(old,''{}'')||val)';if position(anchor in def)=0 then raise exception 'ENTITLEMENT_CONSUMED_ANCHOR';end if;
 def:=replace(def,anchor,$n$val:=val||jsonb_build_object('leaveConsumed',case when old is not null and(val->>'leaveBalance')::numeric=greatest(0,(val->>'leaveAllowanceBase')::numeric-coalesce((attend_private.entitlement_employee(t,rid)->>'leaveConsumed')::numeric,0))then(attend_private.entitlement_employee(t,rid)->>'leaveConsumed')::numeric else(val->>'leaveAllowanceBase')::numeric-(val->>'leaveBalance')::numeric end,'permissionConsumed',case when old is not null and(val->>'permissionBalance')::numeric=greatest(0,(val->>'permissionAllowanceBase')::numeric-coalesce((attend_private.entitlement_employee(t,rid)->>'permissionConsumed')::numeric,0))then(attend_private.entitlement_employee(t,rid)->>'permissionConsumed')::numeric else(val->>'permissionAllowanceBase')::numeric-(val->>'permissionBalance')::numeric end);
$n$||anchor);
 def:=replace(def,$f$update attend_private.employees set payload=jsonb_set(payload,'{leaveBalance}',to_jsonb((emp->>'leaveBalance')::numeric-n))$f$,$n$update attend_private.employees set payload=jsonb_set(payload,'{leaveBalance}',to_jsonb((emp->>'leaveBalance')::numeric-n))||jsonb_build_object('leaveConsumed',(emp->>'leaveConsumed')::numeric+n)$n$);
 def:=replace(def,$f$update attend_private.employees set payload=jsonb_set(payload,'{permissionBalance}',to_jsonb(round((emp->>'permissionBalance')::numeric-hours,2)))$f$,$n$update attend_private.employees set payload=jsonb_set(payload,'{permissionBalance}',to_jsonb(round((emp->>'permissionBalance')::numeric-hours,2)))||jsonb_build_object('permissionConsumed',(emp->>'permissionConsumed')::numeric+hours)$n$);
 execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);
 anchor:=$f$then payload else payload-'salary'-'leaveBalance'-'permissionBalance' end$f$;if position(anchor in def)=0 then raise exception 'ENTITLEMENT_WORKSPACE_ANCHOR';end if;def:=replace(def,anchor,$n$then attend_private.entitlement_employee(t,id)else payload-'salary'-'leaveBalance'-'permissionBalance'-'leaveAllowanceBase'-'permissionAllowanceBase'-'requestException'-'leaveConsumed'-'permissionConsumed' end$n$);
 anchor:='return outjson;end';def:=replace(def,anchor,$n$if r<>'support'and(attend_private.is_live(t)or pr='platform_owner')then outjson:=outjson||jsonb_build_object('entitlementDefaults',(select jsonb_build_object('leaveDays',p->'leaveDays','permissionHours',p->'permissionHours','requestLimits',coalesce(p->'requestLimits','{}'))from(select coalesce(attend_private.policy_for(t,(now()at time zone(c->'policy'->>'timezone'))::date),c->'policy')p)active),'entitlements',(select coalesce(jsonb_object_agg(x->>'id',attend_private.entitlement_policy(t,(x->>'id')::uuid,(now()at time zone(c->'policy'->>'timezone'))::date)),'{}')from jsonb_array_elements(outjson->'employees')x where r in('owner','platform_owner','hr')or x->>'id'=emp::text));end if;
return outjson;end$n$);execute def;
 def:=pg_get_functiondef('attend_private.employee_file_read(uuid,uuid)'::regprocedure);def:=replace(def,'select payload||jsonb_build_object(''id'',id,''createdAt'',created_at)into core','select attend_private.entitlement_employee(t,e)||jsonb_build_object(''id'',id,''createdAt'',created_at)into core');def:=replace(def,'''canWaiveDeductions''-''canManageEmployeeFiles''','''canWaiveDeductions''-''canManageEmployeeFiles''-''requestException''-''leaveAllowanceBase''-''permissionAllowanceBase''');execute def;
 def:=pg_get_functiondef('attend_private.track_employee_history()'::regprocedure);def:=replace(def,$f$'canManageSchedules']$f$,$n$'canManageSchedules','canManageEntitlements','requestException']$n$);execute def;
end$patch$;
