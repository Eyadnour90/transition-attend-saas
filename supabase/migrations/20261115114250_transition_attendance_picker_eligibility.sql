-- Eligibility is visible on staff rows for attendance pickers, with no financial grant.
do $eligibility$declare def text;begin
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'return outjson;end',$a$outjson:=jsonb_set(outjson,'{employees}',coalesce((select jsonb_agg(x||jsonb_build_object('attendanceExempt',attend_private.transition_attendance_exempt(t,(x->>'id')::uuid)))from jsonb_array_elements(outjson->'employees')x),'[]'));
return outjson;end$a$);execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$a$elsif kind='request.add'then$a$,$b$elsif kind='request.add'then
if attend_private.transition_attendance_exempt(t,(c->>'employeeId')::uuid)then raise exception 'ATTENDANCE_EXEMPT';end if;$b$);execute def;
end$eligibility$;
