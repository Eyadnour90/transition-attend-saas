-- Regression fixes discovered by the complete-current-schema and 20-company QA suite.
-- Apply after hodoory.sql, media-variable-fix.sql and company-portal.sql.
create or replace function attend_private.unlocked_range(t uuid,first_day date,last_day date)returns void
language plpgsql security definer set search_path='' as $$begin
if first_day is null or last_day is null or last_day<first_day then raise exception 'INVALID_DATES';end if;
if exists(select from attend_private.month_locks where tenant_id=t and month>=to_char(first_day,'YYYY-MM')and month<=to_char(last_day,'YYYY-MM'))then raise exception 'MONTH_CLOSED';end if;
end$$;
revoke all on function attend_private.unlocked_range(uuid,date,date)from public,anon,authenticated;

-- Grace is inclusive. A tier cannot charge someone who is still inside that window.
create or replace function attend_private.calculate(p jsonb,salary numeric,it text,ot text,allowed int default null)returns jsonb
language plpgsql immutable set search_path='' as $$
declare startm int:=coalesce(allowed,attend_private.minute(p->>'start'));actual int:=attend_private.minute(it);late int;ded numeric:=0;units numeric:=0;overpay numeric:=0;endm int:=attend_private.minute(p->>'end');begin
late:=greatest(0,actual-startm-(p->>'grace')::int);
if p->>'lateMode'='minute'then ded:=late*(p->>'minuteRate')::numeric;
elsif p->>'lateMode'='fixed'then if late>0 then ded:=(p->>'fixedPenalty')::numeric;end if;
elsif late>0 then select(x->>'units')::numeric into units from jsonb_array_elements(p->'tiers')x where actual-startm>=(x->>'after')::int order by(x->>'after')::int desc limit 1;ded:=salary/(p->>'dayDivisor')::numeric*coalesce(units,0);end if;
if ot<>''then if attend_private.minute(ot)<actual then raise exception 'INVALID_DEPARTURE';end if;if(p->>'overtimeEnabled')::boolean and attend_private.minute(ot)-endm>=(p->>'overtimeAfter')::int then overpay:=(attend_private.minute(ot)-endm)/60.0*(salary/(p->>'dayDivisor')::numeric/((endm-attend_private.minute(p->>'start'))/60.0))*(p->>'overtimeFactor')::numeric;end if;end if;
return jsonb_build_object('lateMinutes',greatest(0,actual-startm),'deduction',round(ded,2),'overtime',round(overpay,2));end$$;
revoke all on function attend_private.calculate(jsonb,numeric,text,text,integer)from public,anon,authenticated;

do $patch$
declare def text;anchor text;replacement text;begin
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
if position('QA_REQUIRED_REQUEST_FIELDS' in def)=0 then
 anchor:=$find$if c->>'kind'not in('leave','arrival','departure','remote','correction')$find$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_COMMAND_REQUEST_VALIDATION';end if;
 replacement:=$new$-- QA_REQUIRED_REQUEST_FIELDS: reject SQL NULLs and malformed schedule data before inserting a request.
if not(c ?& array['employeeId','kind','start','end','minutes','days','reason','weekdays'])or exists(select from unnest(array['employeeId','kind','start','end','minutes','days','reason','weekdays'])key where c->key='null'::jsonb)then raise exception 'INVALID_REQUEST';end if;
if jsonb_typeof(c->'weekdays')<>'array'or jsonb_typeof(c->'minutes')<>'number'or jsonb_typeof(c->'days')<>'number'then raise exception 'INVALID_REQUEST';end if;
if exists(select from jsonb_array_elements(c->'weekdays')wd where jsonb_typeof(wd)<>'number'or wd::text!~'^[0-6]$')or(select count(*)<>count(distinct value)from jsonb_array_elements(c->'weekdays'))then raise exception 'INVALID_REQUEST';end if;
if c->>'kind'='arrival'and((c->>'minutes')::int<attend_private.minute(tenant->'policy'->>'start')or(c->>'minutes')::int>=attend_private.minute(tenant->'policy'->>'end'))then raise exception 'INVALID_REQUEST';end if;
if c->>'kind'='departure'and((c->>'minutes')::int<=attend_private.minute(tenant->'policy'->>'start')or(c->>'minutes')::int>attend_private.minute(tenant->'policy'->>'end'))then raise exception 'INVALID_REQUEST';end if;
if c->>'kind'not in('leave','arrival','departure','remote','correction')$new$;
 def:=replace(def,anchor,replacement);
 def:=replace(def,$find$perform attend_private.unlocked(t,c->>'start');perform attend_private.unlocked(t,c->>'end');$find$,$new$perform attend_private.unlocked_range(t,(c->>'start')::date,(c->>'end')::date);$new$);
 def:=replace(def,$find$old:=req.payload;perform attend_private.unlocked(t,old->>'start');$find$,$new$old:=req.payload;perform attend_private.unlocked_range(t,(old->>'start')::date,(old->>'end')::date);$new$);
 anchor:=$find$if old->>'kind'='correction'then$find$;
 replacement:=$new$if not coalesce((emp->>'active')::boolean,false)then raise exception 'EMPLOYEE_NOT_FOUND';end if;
if old->>'kind'='correction'then
if not tenant->'policy'->'weekdays'@>jsonb_build_array(extract(dow from(old->>'start')::date)::int)then raise exception 'NON_WORKDAY';end if;
if exists(select from attend_private.requests where tenant_id=t and employee_id=req.employee_id and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=(old->>'start')::date and(payload->>'end')::date>=(old->>'start')::date)then raise exception 'ON_LEAVE';end if;$new$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_COMMAND_CORRECTION';end if;def:=replace(def,anchor,replacement);
 anchor:=$find$elsif old->>'kind'='leave'then$find$;
 replacement:=$new$elsif old->>'kind'='leave'then
if exists(select from attend_private.records where tenant_id=t and employee_id=req.employee_id and day between(old->>'start')::date and(old->>'end')::date and coalesce(payload->>'inTime','')<>'')then raise exception 'ATTENDANCE_EXISTS';end if;$new$;
 def:=replace(def,anchor,replacement);
 anchor:=$find$old:=old||jsonb_build_object('days',n);$find$;
 replacement:=$new$old:=old||jsonb_build_object('days',n);
-- Keep the original absence record for audit; approved leave waives its deduction.
update attend_private.records set payload=payload||jsonb_build_object('waived',true)where tenant_id=t and employee_id=req.employee_id and day between(old->>'start')::date and(old->>'end')::date and coalesce(payload->>'inTime','')='';$new$;
 def:=replace(def,anchor,replacement);
 anchor:=$find$update attend_private.requests set payload=val where id=req.id;$find$;
 replacement:=$new$update attend_private.requests set payload=val where id=req.id;
-- A later approval must affect existing attendance, while preserving its captured policy,
-- waived status, overtime amount, approval and photo evidence.
if(c->>'approve')::boolean and old->>'kind'='arrival'then
update attend_private.records rr set payload=rr.payload||(attend_private.calculate(coalesce(rr.payload->'policy',tenant->'policy'),(emp->>'salary')::numeric,rr.payload->>'inTime',coalesce(rr.payload->>'outTime',''),(old->>'minutes')::int)-'overtime')
where rr.tenant_id=t and rr.employee_id=req.employee_id and rr.day between(old->>'start')::date and(old->>'end')::date and coalesce(rr.payload->>'inTime','')<>''and(jsonb_array_length(old->'weekdays')=0 or old->'weekdays'@>jsonb_build_array(extract(dow from rr.day)::int));end if;$new$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_COMMAND_APPROVAL';end if;def:=replace(def,anchor,replacement);
 execute def;
end if;
select pg_get_functiondef('public.attend_service(text,jsonb)'::regprocedure)into def;
if position('QA_PAID_STATUS' in def)=0 then
 anchor:=$find$jsonb_build_object('plan',p_body->>'plan','expiresAt'$find$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_PAYMENT_UPDATE';end if;
 def:=replace(def,anchor,$new$/* QA_PAID_STATUS */jsonb_build_object('billingStatus','active','plan',p_body->>'plan','expiresAt'$new$);execute def;
end if;
end$patch$;
