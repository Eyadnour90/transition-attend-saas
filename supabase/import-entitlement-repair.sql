-- Reconcile only the pristine, untracked 21-day / 4-hour balances created by
-- the legacy importer. Native balances, explicit consumption, individual
-- exceptions and manual leave adjustments are not reset.
do $repair$declare e record;pol jsonb;today date;old jsonb;fixed jsonb;begin
for e in select x.id,x.tenant_id,x.payload from attend_private.employees x
 where x.payload?'legacyId'and x.payload?'legacyRole'
 and x.payload->>'leaveAllowanceBase'is null and x.payload->>'permissionAllowanceBase'is null
 and x.payload->>'leaveConsumed'is null and x.payload->>'permissionConsumed'is null
 and x.payload->>'leaveBalance'='21'and x.payload->>'permissionBalance'='4'
 and coalesce(x.payload->'requestException','null'::jsonb)='null'::jsonb
 for update loop
 select(now()at time zone(payload->'policy'->>'timezone'))::date into today from attend_private.tenants where id=e.tenant_id;
 pol:=attend_private.entitlement_policy(e.tenant_id,e.id,today);old:=e.payload;
 -- A typed opening was seeded from the same untracked import balance. Remove
 -- the extra original 21-minus-starting-quota credit; keep dates, future leave,
 -- already approved leave and explicit adjustment ledgers unchanged.
 update attend_private.leave_openings set opening=opening-(21-quota)
 where tenant_id=e.tenant_id and employee_id=e.id and category='annual'and opening=21;
 fixed:=jsonb_build_object('leaveAllowanceBase',(pol->>'leaveDays')::numeric,'permissionAllowanceBase',(pol->>'permissionHours')::numeric,'leaveConsumed',0,'permissionConsumed',0,
 'leaveBalance',(pol->>'leaveDays')::numeric,'permissionBalance',(pol->>'permissionHours')::numeric);
 update attend_private.employees set payload=payload||fixed where tenant_id=e.tenant_id and id=e.id;
 insert into attend_private.employee_history(tenant_id,employee_id,event,changes)
 values(e.tenant_id,e.id,'entitlement.import.reconciled',jsonb_build_object('leaveBalance',jsonb_build_object('before',old->'leaveBalance','after',fixed->'leaveBalance'),'permissionBalance',jsonb_build_object('before',old->'permissionBalance','after',fixed->'permissionBalance')));
end loop;
end$repair$;
