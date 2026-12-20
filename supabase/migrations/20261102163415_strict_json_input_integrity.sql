-- Strict JSON value checks. Required keys containing JSON null must not bypass SQL comparisons.
create or replace function attend_private.require_json(data jsonb,fields text[],types text[],error_code text)returns void
language plpgsql immutable set search_path='' as $$declare i integer;begin
if jsonb_typeof(data)is distinct from'object'or cardinality(fields)<>cardinality(types)then raise exception using message=error_code;end if;
for i in 1..cardinality(fields)loop
if not(data?fields[i])or jsonb_typeof(data->fields[i])is distinct from types[i]then raise exception using message=error_code;end if;
end loop;end$$;
revoke all on function attend_private.require_json(jsonb,text[],text[],text)from public,anon,authenticated;

do $patch$declare def text;anchor text;begin
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
if position('INPUT_INTEGRITY_V1'in def)=0 then
 anchor:=$find$if kind='company.save'then$find$;if position(anchor in def)=0 then raise exception 'UNEXPECTED_COMPANY_COMMAND';end if;
 def:=replace(def,anchor,$new$if kind='company.save'then
-- INPUT_INTEGRITY_V1: strict non-null types, including fields used in numeric comparisons.
perform attend_private.require_json(c,array['name','theme'],array['string','string'],'INVALID_COMPANY');$new$);
 def:=replace(def,$find$elsif kind='employee.save'then$find$,$new$elsif kind='employee.save'then
perform attend_private.require_json(c,array['name','email','role','salary','leaveBalance','permissionBalance','branchId'],array['string','string','string','number','number','number','string'],'INVALID_EMPLOYEE');
if c?'active'and jsonb_typeof(c->'active')is distinct from'boolean'then raise exception 'INVALID_EMPLOYEE';end if;$new$);
 def:=replace(def,$find$elsif kind='branch.save'then$find$,$new$elsif kind='branch.save'then
perform attend_private.require_json(c,array['name','lat','lng','radius'],array['string','number','number','number'],'INVALID_BRANCH');$new$);
 def:=replace(def,$find$elsif kind='adjustment.add'then$find$,$new$elsif kind='adjustment.add'then
perform attend_private.require_json(c,array['employeeId','month','kind','mode','value','reason'],array['string','string','string','string','number','string'],'INVALID_AMOUNT');$new$);
 def:=replace(def,$find$elsif kind='request.decide'then$find$,$new$elsif kind='request.decide'then
perform attend_private.require_json(c,array['id','approve','reason'],array['string','boolean','string'],'INVALID_REQUEST');$new$);
 def:=replace(def,$find$elsif kind in('attendance.waive','overtime.approve')then$find$,$new$elsif kind in('attendance.waive','overtime.approve')then
if kind='overtime.approve'then perform attend_private.require_json(c,array['approve'],array['boolean'],'INVALID_REQUEST');end if;$new$);
 def:=replace(def,$find$elsif kind='support.status'then$find$,$new$elsif kind='support.status'then
perform attend_private.require_json(c,array['id','status'],array['string','string'],'INVALID_STATUS');$new$);
 def:=replace(def,$find$elsif kind='push.subscribe'then$find$,$new$elsif kind='push.subscribe'then
perform attend_private.require_json(c,array['endpoint','keys'],array['string','object'],'INVALID_PUSH');
perform attend_private.require_json(c->'keys',array['auth','p256dh'],array['string','string'],'INVALID_PUSH');$new$);
 execute def;
end if;
select pg_get_functiondef('attend_private.valid_policy(jsonb)'::regprocedure)into def;
if position('POLICY_INPUT_INTEGRITY_V1'in def)=0 then
 anchor:='if p is null or not p ?& array';if position(anchor in def)=0 then raise exception 'UNEXPECTED_POLICY_VALIDATOR';end if;
 def:=replace(def,anchor,$new$-- POLICY_INPUT_INTEGRITY_V1
perform attend_private.require_json(p,array['start','end','weekdays','grace','lateMode','tiers','minuteRate','fixedPenalty','dayDivisor','absenceUnits','permissionHours','leaveDays','overtimeEnabled','overtimeAfter','overtimeFactor','overtimeApproval','timezone','currency','effectiveFrom'],array['string','string','array','number','string','array','number','number','number','number','number','number','boolean','number','number','boolean','string','string','string'],'INVALID_POLICY');
if p is null or not p ?& array$new$);
 def:=replace(def,$find$for x in select * from jsonb_array_elements(p->'tiers')loop$find$,$new$for x in select * from jsonb_array_elements(p->'tiers')loop
perform attend_private.require_json(x,array['after','units'],array['number','number'],'INVALID_POLICY');$new$);execute def;
end if;
select pg_get_functiondef('attend_private.start(jsonb)'::regprocedure)into def;
if position('PROFILE_INPUT_INTEGRITY_V1'in def)=0 then
 anchor:='if not(p ?& array';if position(anchor in def)=0 then raise exception 'UNEXPECTED_PROFILE_VALIDATOR';end if;
 def:=replace(def,anchor,$new$-- PROFILE_INPUT_INTEGRITY_V1
perform attend_private.require_json(p,array['name','company','address','city','postalCode','phone','country','plan','paymentMethod','consent'],array['string','string','string','string','string','string','string','string','string','boolean'],'INVALID_PROFILE');
if not(p ?& array$new$);execute def;
end if;
select pg_get_functiondef('attend_private.onboard(text,text)'::regprocedure)into def;
if position('plan is null or n is null'in def)=0 then
 def:=replace(def,'if plan not in','if plan is null or n is null or plan not in');execute def;
end if;
end$patch$;
