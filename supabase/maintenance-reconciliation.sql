-- Repair maintenance only: avoid record/table alias collisions and respect historical policy dates.
do $patch$
declare definition text;before_text text;begin
 select pg_get_functiondef('attend_private.reconcile()'::regprocedure)into definition;
 before_text:='join attend_private.employees e on e.id=m.employee_id where m.tenant_id=co.id and(e.payload->>''active'')::boolean';
 if position(before_text in definition)=0 then raise exception 'RECONCILE_PATCH_TARGET_MISSING';end if;
 definition:=replace(definition,before_text,'join attend_private.employees reminder_employee on reminder_employee.id=m.employee_id where m.tenant_id=co.id and(reminder_employee.payload->>''active'')::boolean');
 before_text:='for dd in select generate_series(localnow::date-6,localnow::date,interval ''1 day'')::date loop';
 if position(before_text in definition)=0 then raise exception 'RECONCILE_DAY_PATCH_TARGET_MISSING';end if;
 definition:=replace(definition,before_text,before_text||E'\npol:=coalesce(attend_private.policy_for(co.id,dd),co.payload->''policy'');');
 execute definition;
end$patch$;
-- Existing private permissions and service-only entry point are preserved.
