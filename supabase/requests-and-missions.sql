-- Checked request approvals and business missions. Uses the existing tenant lock,
-- idempotency receipts, audit log and request ledger on both subscription plans.
create index request_pending_queue on attend_private.requests(tenant_id,created_at,id)where payload->>'status'='pending';
create index request_missions on attend_private.requests(tenant_id,employee_id)where payload->>'kind'='mission'and payload->>'status'='approved';
create function attend_private.can_approve_requests(t uuid,target uuid default null)returns boolean language sql stable security definer set search_path='' as $$
select auth.uid()is not null and coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->'active'='true'::jsonb and e.payload->'canApproveRequests'='true'::jsonb and(target is null or m.employee_id<>target))),false)$$;
revoke all on function attend_private.can_approve_requests(uuid,uuid)from public,anon,authenticated;

create function attend_private.approval_inbox(t uuid,off integer default 0)returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
if not attend_private.can_approve_requests(t)then raise exception 'FORBIDDEN';end if;
if attend_private.role_for(t)<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
if off is null or off<0 or off>1000000 then raise exception 'INVALID_PAGE';end if;
return jsonb_build_object('total',(select count(*)from attend_private.requests q where q.tenant_id=t and q.payload->>'status'='pending'and attend_private.can_approve_requests(t,q.employee_id)),
'items',(select coalesce(jsonb_agg(x.item order by x.created_at,x.id),'[]')from(select q.id,q.created_at,q.payload||jsonb_build_object('id',q.id,'employeeId',q.employee_id,'employeeName',e.payload->>'name','branchName',b.payload->>'name','createdAt',q.created_at)as item from attend_private.requests q join attend_private.employees e on e.tenant_id=q.tenant_id and e.id=q.employee_id left join attend_private.branches b on b.tenant_id=t and b.id=(e.payload->>'branchId')::uuid where q.tenant_id=t and q.payload->>'status'='pending'and attend_private.can_approve_requests(t,q.employee_id)order by q.created_at,q.id limit 50 offset off)x));
end$$;
revoke all on function attend_private.approval_inbox(uuid,integer)from public,anon;
grant execute on function attend_private.approval_inbox(uuid,integer)to authenticated;
create function public.hodoory_approvals(p_tenant uuid,p_offset integer default 0)returns jsonb language sql security invoker set search_path='' as $$select attend_private.approval_inbox(p_tenant,p_offset)$$;
revoke all on function public.hodoory_approvals(uuid,integer)from public,anon;
grant execute on function public.hodoory_approvals(uuid,integer)to authenticated;

-- Convert a mission to the shift's minute axis (a night shift can end after 1440).
create function attend_private.mission_slot(v jsonb,p jsonb)returns int4range language plpgsql immutable set search_path='' as $$
declare st integer:=attend_private.minute(p->>'start');en integer:=attend_private.minute(p->>'end');f integer;u integer;night boolean:=p->'overnight'='true'::jsonb;begin
if night then en:=en+1440;end if;
if v->'fullDay'='true'::jsonb then return int4range(st,en,'[)');end if;
f:=attend_private.minute(v->>'fromTime');u:=attend_private.minute(v->>'toTime');
if night then if f<st then f:=f+1440;end if;if u<st then u:=u+1440;end if;end if;
if f<st or u>en or u<=f then raise exception 'MISSION_OUTSIDE_SHIFT';end if;
return int4range(f,u,'[)');end$$;
revoke all on function attend_private.mission_slot(jsonb,jsonb)from public,anon,authenticated;

create function attend_private.validate_mission_request(t uuid,e uuid,v jsonb,exclude_id uuid default null)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d date;pol jsonb;slot int4range;other record;hits integer:=0;begin
if v->>'kind'='mission'then
 perform attend_private.require_json(v,array['fullDay','destination','fromTime','toTime'],array['boolean','string','string','string'],'INVALID_MISSION');
 if length(trim(v->>'destination'))not between 1 and 200 or(v->>'end')::date-(v->>'start')::date not between 0 and 30 or(v->'fullDay'='false'::jsonb and v->>'start'<>v->>'end')then raise exception 'INVALID_MISSION';end if;
 for d in select generate_series((v->>'start')::date,(v->>'end')::date,interval '1 day')::date loop
  pol:=attend_private.employee_policy(t,e,d);
  if not pol->'weekdays'@>jsonb_build_array(extract(dow from d)::integer)or exists(select from attend_private.company_holidays where tenant_id=t and day=d)then continue;end if;
  hits:=hits+1;slot:=attend_private.mission_slot(v,pol);
  for other in select q.payload from attend_private.requests q where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'status'in('pending','approved')and q.payload->>'start'<=d::text and q.payload->>'end'>=d::text and(coalesce(q.payload->'weekdays','[]')='[]'::jsonb or q.payload->'weekdays'@>jsonb_build_array(extract(dow from d)::integer))loop
   if other.payload->>'kind'in('leave','remote','correction')or other.payload->>'kind'='mission'and slot&&attend_private.mission_slot(other.payload,pol)then raise exception 'MISSION_CONFLICT';end if;
  end loop;
 end loop;
 if hits=0 then raise exception 'NON_WORKDAY';end if;
 return v||jsonb_build_object('days',hits,'minutes',0,'weekdays','[]'::jsonb,'destination',trim(v->>'destination'));
elsif v->>'kind'in('leave','remote','correction')then
 if exists(select from attend_private.requests q cross join lateral generate_series(greatest((v->>'start')::date,(q.payload->>'start')::date),least((v->>'end')::date,(q.payload->>'end')::date),interval '1 day')dd where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'kind'='mission'and q.payload->>'status'in('pending','approved')and attend_private.employee_policy(t,e,dd::date)->'weekdays'@>jsonb_build_array(extract(dow from dd)::integer)and(coalesce(v->'weekdays','[]')='[]'::jsonb or v->'weekdays'@>jsonb_build_array(extract(dow from dd)::integer)))then raise exception 'MISSION_CONFLICT';end if;
end if;return v;
end$$;
revoke all on function attend_private.validate_mission_request(uuid,uuid,jsonb,uuid)from public,anon,authenticated;

create function attend_private.mission_coverage(t uuid,e uuid,d date,p jsonb)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare st integer:=attend_private.minute(p->>'start');en integer:=attend_private.minute(p->>'end');allowed integer;covered integer:=0;last_end integer;slot int4range;q record;ids jsonb:='[]';begin
if p->'overnight'='true'::jsonb then en:=en+1440;end if;
select(payload->>'minutes')::integer into allowed from attend_private.requests where tenant_id=t and employee_id=e and payload->>'kind'='arrival'and payload->>'status'='approved'and payload->>'start'<=d::text and payload->>'end'>=d::text and(payload->'weekdays'='[]'::jsonb or payload->'weekdays'@>jsonb_build_array(extract(dow from d)::integer))order by created_at desc limit 1;
allowed:=coalesce(allowed,st);if p->'overnight'='true'::jsonb and allowed<st then allowed:=allowed+1440;end if;
for q in select id,payload from attend_private.requests where tenant_id=t and employee_id=e and payload->>'kind'='mission'and payload->>'status'='approved'and payload->>'start'<=d::text and payload->>'end'>=d::text order by case when payload->'fullDay'='true'::jsonb then st else attend_private.minute(payload->>'fromTime')+case when p->'overnight'='true'::jsonb and attend_private.minute(payload->>'fromTime')<st then 1440 else 0 end end,id loop
 slot:=attend_private.mission_slot(q.payload,p);ids:=ids||jsonb_build_array(q.id);
 covered:=covered+greatest(0,upper(slot)-greatest(lower(slot),coalesce(last_end,lower(slot))));last_end:=greatest(coalesce(last_end,0),upper(slot));
 if lower(slot)<=allowed then allowed:=greatest(allowed,upper(slot));end if;
end loop;
if ids='[]'::jsonb then return null;end if;
return jsonb_build_object('ids',ids,'allowed',allowed%1440,'full',covered>=en-st,'covered',least(covered,en-st),'shiftMinutes',en-st);
end$$;
revoke all on function attend_private.mission_coverage(uuid,uuid,date,jsonb)from public,anon,authenticated;

create function attend_private.apply_mission_attendance()returns trigger language plpgsql security definer set search_path='' as $$
declare coverage jsonb;p jsonb;salary numeric;base numeric;calc jsonb;begin
if exists(select from attend_private.month_locks where tenant_id=new.tenant_id and month=to_char(new.day,'YYYY-MM'))then return new;end if;
p:=coalesce(new.payload->'policy',attend_private.employee_policy(new.tenant_id,new.employee_id,new.day));
coverage:=attend_private.mission_coverage(new.tenant_id,new.employee_id,new.day,p);if coverage is null then return new;end if;
if coalesce(new.payload->>'inTime','')=''then
 base:=coalesce((new.payload->>'missionBaseAbsenceDeduction')::numeric,(new.payload->>'deduction')::numeric,0);
 new.payload:=new.payload||jsonb_build_object('missionBaseAbsenceDeduction',base,'deduction',round(base*(1-(coverage->>'covered')::numeric/(coverage->>'shiftMinutes')::numeric),2),'lateMinutes',0);
else
 select coalesce((new.payload->>'calculationSalary')::numeric,(payload->>'salary')::numeric)into salary from attend_private.employees where tenant_id=new.tenant_id and id=new.employee_id;
 calc:=attend_private.calculate(p,salary,new.payload->>'inTime',coalesce(new.payload->>'outTime',''),(coverage->>'allowed')::integer)-'overtime';
 if coverage->'full'='true'::jsonb then calc:=calc||jsonb_build_object('deduction',0,'lateMinutes',0);end if;
 new.payload:=(new.payload-'missionBaseAbsenceDeduction')||calc;
end if;
new.payload:=new.payload||jsonb_build_object('missionStatus',case when coverage->'full'='true'::jsonb then'full'else'partial'end,'missionRequestIds',coverage->'ids','missionCoveredMinutes',coverage->'covered');return new;
end$$;
revoke all on function attend_private.apply_mission_attendance()from public,anon,authenticated;
create trigger records_apply_mission before insert or update of payload on attend_private.records for each row execute function attend_private.apply_mission_attendance();

create function attend_private.refresh_mission_attendance()returns trigger language plpgsql security definer set search_path='' as $$
begin
if new.payload->>'kind'='mission'and new.payload->>'status'='approved'and old.payload->>'status'is distinct from'approved'then
 update attend_private.records set payload=payload where tenant_id=new.tenant_id and employee_id=new.employee_id and day between(new.payload->>'start')::date and(new.payload->>'end')::date;
end if;return new;end$$;
revoke all on function attend_private.refresh_mission_attendance()from public,anon,authenticated;
create trigger requests_apply_mission after update of payload on attend_private.requests for each row execute function attend_private.refresh_mission_attendance();

-- Checked patches fail loudly if the established command pipeline changes.
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:=$f$'overtime.approve','request.decide','adjustment.add'$f$;if position(anchor in def)=0 then raise exception 'REQUEST_AUTH_ANCHOR';end if;def:=replace(def,anchor,$n$'overtime.approve','adjustment.add'$n$);
 anchor:=$f$val:=jsonb_build_object('canApproveLoans'$f$;if position(anchor in def)=0 then raise exception 'REQUEST_GRANT_ANCHOR';end if;
 def:=replace(def,anchor,$n$if c?'canApproveRequests'and jsonb_typeof(c->'canApproveRequests')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if role='hr'and coalesce(c->'canApproveRequests',old->'canApproveRequests','false')is distinct from coalesce(old->'canApproveRequests','false')then raise exception 'FORBIDDEN';end if;
if c->>'role'<>'hr'and c->'canApproveRequests'='true'::jsonb then raise exception 'INVALID_PERMISSION';end if;
val:=jsonb_build_object('canApproveRequests',case when c->>'role'='hr'then coalesce(c->'canApproveRequests',old->'canApproveRequests','false')else 'false'::jsonb end)||jsonb_build_object('canApproveLoans'$n$);
 anchor:=$f$'leave','arrival','departure','remote','correction')or length$f$;if position(anchor in def)=0 then raise exception 'MISSION_KIND_ANCHOR';end if;def:=replace(def,anchor,$n$'leave','arrival','departure','remote','correction','mission')or length$n$);
 anchor:=$f$val:=attend_private.validate_entitlement_request(t,eid,val);$f$;if position(anchor in def)=0 then raise exception 'MISSION_CREATE_ANCHOR';end if;
 def:=replace(def,anchor,$n$if c->>'kind'='mission'then val:=val||jsonb_build_object('fullDay',c->'fullDay','destination',c->'destination','fromTime',c->'fromTime','toTime',c->'toTime');end if;
val:=attend_private.validate_mission_request(t,eid,val);$n$||anchor);
 anchor:=$f$elsif kind='request.decide'then$f$;if position(anchor in def)=0 then raise exception 'REQUEST_PREAUTH_ANCHOR';end if;def:=replace(def,anchor,anchor||$n$ if not attend_private.can_approve_requests(t)then raise exception 'FORBIDDEN';end if;$n$);
 anchor:=$f$old:=req.payload;perform attend_private.unlocked_range$f$;if position(anchor in def)=0 then raise exception 'REQUEST_DECISION_ANCHOR';end if;
 def:=replace(def,anchor,$n$if not attend_private.can_approve_requests(t,req.employee_id)then raise exception 'FORBIDDEN';end if;
old:=req.payload;perform attend_private.unlocked_range$n$);
 anchor:=$f$old:=attend_private.validate_entitlement_request(t,req.employee_id,old,req.id,true);$f$;if position(anchor in def)=0 then raise exception 'MISSION_APPROVAL_ANCHOR';end if;def:=replace(def,anchor,$n$old:=attend_private.validate_mission_request(t,req.employee_id,old,req.id);$n$||anchor);
 anchor:=$f$val:=old||jsonb_build_object('status',case when(c->>'approve')::boolean then'approved'else'rejected'end,'decision',trim(c->>'reason'));$f$;if position(anchor in def)=0 then raise exception 'REQUEST_REVIEWER_ANCHOR';end if;def:=replace(def,anchor,$n$val:=old||jsonb_build_object('decisionBy',auth.uid(),'decisionAt',now(),'status',case when(c->>'approve')::boolean then'approved'else'rejected'end,'decision',trim(c->>'reason'));$n$);
 anchor:=$f$from attend_private.members m where m.tenant_id=t and m.role='owner';$f$;if position(anchor in def)=0 then raise exception 'REQUEST_NOTICE_ANCHOR';end if;def:=replace(def,anchor,$n$from attend_private.members m join attend_private.employees approver on approver.tenant_id=m.tenant_id and approver.id=m.employee_id where m.tenant_id=t and approver.payload->'active'='true'::jsonb and(m.role='owner'or m.role='hr'and approver.payload->'canApproveRequests'='true'::jsonb and m.employee_id<>eid);$n$);
 -- Capture the salary used for later mission adjustments; retain saved policy/overtime/photo.
 anchor:=$f$'inTime',it,'outTime',ot,'source'$f$;if position(anchor in def)=0 then raise exception 'MISSION_SALARY_ANCHOR';end if;def:=replace(def,anchor,$n$'calculationSalary',(emp->>'salary')::numeric,'inTime',it,'outTime',ot,'source'$n$);
 -- Outside-branch capture is allowed only during an approved mission window.
 anchor:=$f$payload->>'kind'='remote'and(payload->>'start')::date<=d$f$;if position(anchor in def)=0 then raise exception 'MISSION_LOCATION_ANCHOR';end if;
 def:=replace(def,anchor,$n$(payload->>'kind'='remote'or case when payload->>'kind'='mission'then attend_private.mission_slot(payload,attend_private.employee_policy(t,eid,d))@>(attend_private.minute(it)+case when attend_private.employee_policy(t,eid,d)->'overnight'='true'::jsonb and attend_private.minute(it)<attend_private.minute(attend_private.employee_policy(t,eid,d)->>'start')then 1440 else 0 end)else false end)and(payload->>'start')::date<=d$n$);
 execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);anchor:='return outjson;end';if position(anchor in def)=0 then raise exception 'APPROVAL_COUNT_ANCHOR';end if;
 def:=replace(def,anchor,$n$if r<>'support'and(attend_private.is_live(t)or pr='platform_owner')then outjson:=outjson||jsonb_build_object('requestApprovalCount',case when attend_private.can_approve_requests(t)then(select count(*)from attend_private.requests q where q.tenant_id=t and q.payload->>'status'='pending'and attend_private.can_approve_requests(t,q.employee_id))else 0 end);end if;
return outjson;end$n$);execute def;
 def:=pg_get_functiondef('attend_private.track_employee_history()'::regprocedure);anchor:=$f$'canDisburseLoans']$f$;if position(anchor in def)=0 then raise exception 'REQUEST_HISTORY_ANCHOR';end if;def:=replace(def,anchor,$n$'canDisburseLoans','canApproveRequests']$n$);execute def;
 -- A full mission must not generate normal office check-in/out reminders.
 def:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);
 anchor:=$f$pol:=attend_private.employee_policy(co.id,recipients.employee_id,dd);$f$;if position(anchor in def)=0 then raise exception 'MISSION_REMINDER_ANCHOR';end if;
 def:=replace(def,anchor,anchor||$n$if coalesce((attend_private.mission_coverage(co.id,recipients.employee_id,dd,pol)->>'full')::boolean,false)then continue;end if;$n$);
 anchor:=$f$cutoff:=coalesce(allowm,attend_private.minute(pol->>'start'));$f$;if position(anchor in def)=0 then raise exception 'MISSION_REMINDER_TIME_ANCHOR';end if;
 def:=replace(def,anchor,$n$cutoff:=coalesce((attend_private.mission_coverage(co.id,recipients.employee_id,dd,pol)->>'allowed')::integer,allowm,attend_private.minute(pol->>'start'));$n$);execute def;
end$patch$;
