-- The source management exemption is specific to the registered internal
-- company AND migrated management roles. Ordinary Hodoory managers are workers.
create function attend_private.transition_attendance_exempt(t uuid,e uuid)returns boolean language plpgsql stable security definer set search_path=''as $$begin if to_regclass('attend_private.internal_companies')is null then return false;end if;return exists(select from attend_private.internal_companies i join attend_private.employees x on x.tenant_id=i.tenant_id where i.tenant_id=t and x.id=e and x.payload->>'legacyRole'in('admin','branch_manager','head_of_operations'));end$$;
revoke all on function attend_private.transition_attendance_exempt(uuid,uuid)from public,anon,authenticated;
do $patch$declare def text;begin
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'return outjson;end', $a$outjson:=jsonb_set(outjson,'{me}',(outjson->'me')||jsonb_build_object('attendanceExempt',attend_private.transition_attendance_exempt(t,emp)));
return outjson;end$a$);execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$a$elsif kind in('attendance.manual','attendance.clock')then$a$,$b$elsif kind in('attendance.manual','attendance.clock')then
if attend_private.transition_attendance_exempt(t,(c->>'employeeId')::uuid)then raise exception 'ATTENDANCE_EXEMPT';end if;$b$);execute def;
select pg_get_functiondef('attend_private.reconcile()'::regprocedure)into def;
def:=replace(def,'pol:=attend_private.employee_policy(co.id,e.id,dd);','if attend_private.transition_attendance_exempt(co.id,e.id)then continue;end if;pol:=attend_private.employee_policy(co.id,e.id,dd);');
def:=replace(def,'for dd in select generate_series(localnow::date-1,localnow::date,', 'if attend_private.transition_attendance_exempt(co.id,recipients.employee_id)then continue;end if;for dd in select generate_series(localnow::date-1,localnow::date,');execute def;
end$patch$;
-- Eligibility is visible on staff rows for attendance pickers, with no financial grant.
do $eligibility$declare def text;begin
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'return outjson;end',$a$outjson:=jsonb_set(outjson,'{employees}',coalesce((select jsonb_agg(x||jsonb_build_object('attendanceExempt',attend_private.transition_attendance_exempt(t,(x->>'id')::uuid)))from jsonb_array_elements(outjson->'employees')x),'[]'));
return outjson;end$a$);execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$a$elsif kind='request.add'then$a$,$b$elsif kind='request.add'then
if attend_private.transition_attendance_exempt(t,(c->>'employeeId')::uuid)then raise exception 'ATTENDANCE_EXEMPT';end if;$b$);execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$a$((c->'expectedEmployee')-'id'-'userId')$a$,$b$((c->'expectedEmployee')-'id'-'userId'-'attendanceExempt')$b$);execute def;
select pg_get_functiondef('attend_private.archive_employee(uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$a$(target.payload-'userId')$a$,$b$(attend_private.entitlement_employee(t,target.id)-'userId')$b$);
def:=replace(def,$a$((c->'expectedEmployee')-'id'-'userId')$a$,$b$((c->'expectedEmployee')-'id'-'userId'-'attendanceExempt')$b$);execute def;
end$eligibility$;
