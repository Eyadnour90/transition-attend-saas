-- A change is a separate, reviewed request. The approved permission remains
-- effective until approval; an immutable before-snapshot prevents stale decisions.
create unique index permission_change_pending on attend_private.requests(tenant_id,(payload->>'targetRequestId'))where payload->>'status'='pending'and payload?'changeType';
create function attend_private.permission_change(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path=''as $$
declare r attend_private.requests;target attend_private.requests;v jsonb;p jsonb;old jsonb;emp jsonb;effective date;today date;finish date;refund numeric:=0;charge numeric:=0;newid uuid;kind text:=c->>'type';begin
select(now()at time zone(payload->'policy'->>'timezone'))::date into today from attend_private.tenants where id=t;
if kind='permission.change'then
 perform attend_private.require_json(c,array['id','action','effectiveFrom','reason'],array['string','string','string','string'],'INVALID_PERMISSION_CHANGE');
 select *into target from attend_private.requests where tenant_id=t and id=(c->>'id')::uuid for update;
 if not found or target.payload->>'status'<>'approved'or target.payload->>'kind'not in('arrival','departure','remote')or target.payload?'changeType'then raise exception 'PERMISSION_NOT_ACTIVE';end if;
 if not exists(select from attend_private.viewer_members where tenant_id=t and user_id=auth.uid()and employee_id=target.employee_id)then raise exception 'FORBIDDEN';end if;
 if c->>'action'not in('cancel','edit')or length(trim(c->>'reason'))not between 1 and 1000 then raise exception 'INVALID_PERMISSION_CHANGE';end if;
 effective:=(c->>'effectiveFrom')::date;
 if effective<today or effective<(target.payload->>'start')::date or effective>(target.payload->>'end')::date then raise exception 'INVALID_CHANGE_DATE';end if;
 if exists(select from attend_private.requests where tenant_id=t and payload->>'targetRequestId'=target.id::text and payload->>'status'='pending')then raise exception 'PERMISSION_CHANGE_PENDING';end if;
 old:=target.payload;p:=old;
 if c->>'action'='edit'then
  perform attend_private.require_json(c,array['end','minutes','weekdays'],array['string','number','array'],'INVALID_PERMISSION_CHANGE');
  finish:=(c->>'end')::date;
  if finish<effective or finish-effective>366 and not(old?'legacyId'and old->>'end'='2099-12-31')or finish>'2099-12-31'::date or(c->>'minutes')::numeric<>trunc((c->>'minutes')::numeric)or(c->>'minutes')::int not between 0 and 1439 then raise exception 'INVALID_PERMISSION_CHANGE';end if;
  if exists(select from jsonb_array_elements(c->'weekdays')wd where jsonb_typeof(wd)<>'number'or wd::text!~'^[0-6]$')or(select count(*)<>count(distinct value)from jsonb_array_elements(c->'weekdays'))then raise exception 'INVALID_PERMISSION_CHANGE';end if;
  p:=p||jsonb_build_object('start',effective,'end',finish,'minutes',(c->>'minutes')::int,'weekdays',c->'weekdays');
  if p->>'kind'in('arrival','departure')then perform attend_private.schedule_permission_hours(t,target.employee_id,effective,least(finish,effective+6),p->'weekdays',p->>'kind',(p->>'minutes')::int);end if;
 end if;
 v:=jsonb_build_object('changeType',c->>'action','targetRequestId',target.id,'targetSnapshot',old,'proposed',p,'effectiveFrom',effective,'kind','permission_'||(c->>'action'),'start',effective,'end',case when c->>'action'='edit'then p->>'end'else old->>'end'end,'minutes',p->'minutes','days',0,'weekdays',p->'weekdays','reason',trim(c->>'reason'),'status','pending','decision','');
 insert into attend_private.requests(tenant_id,employee_id,payload)values(t,target.employee_id,v)returning id into newid;
 -- Notify delegated HR independently of the submitting employee's scope.
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'طلب تغيير إذن / Permission change',trim(c->>'reason')from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.role in('owner','hr')and e.payload->'active'='true'::jsonb and(m.role='owner'or e.payload->'canApproveRequests'='true'::jsonb)and m.employee_id<>target.employee_id;
 return jsonb_build_object('id',newid);
end if;
perform attend_private.require_json(c,array['id','approve','reason'],array['string','boolean','string'],'INVALID_PERMISSION_CHANGE');
select *into r from attend_private.requests where tenant_id=t and id=(c->>'id')::uuid for update;
if not found or not(r.payload?'changeType')or r.payload->>'status'<>'pending'then raise exception 'REQUEST_ALREADY_DECIDED';end if;
if not attend_private.can_approve_requests(t,r.employee_id)then raise exception 'FORBIDDEN';end if;
if length(trim(c->>'reason'))not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
if(c->>'approve')::boolean then
 select *into target from attend_private.requests where tenant_id=t and id=(r.payload->>'targetRequestId')::uuid for update;
 if target.payload is distinct from r.payload->'targetSnapshot'then raise exception 'STALE_PERMISSION';end if;
 effective:=(r.payload->>'effectiveFrom')::date;
 if effective<today then raise exception 'CHANGE_DATE_PASSED';end if;
 if exists(select from attend_private.month_locks where tenant_id=t and month>=to_char(effective,'YYYY-MM')and month<=left(target.payload->>'end',7))then raise exception 'MONTH_CLOSED';end if;
 -- Only unused, previously charged future units are returned. Imported standing
 -- permissions were never charged against a Hodoory hourly quota.
 if target.payload?'legacyId'and not(target.payload?'entitlementUnits')then refund:=0;else select coalesce(sum(qty),0)into refund from attend_private.request_units(t,target.employee_id,target.payload)where day>=effective;end if;
 select attend_private.entitlement_employee(t,target.employee_id)into emp;
 update attend_private.employees set payload=payload||jsonb_build_object('permissionConsumed',(emp->>'permissionConsumed')::numeric-refund,'permissionBalance',(emp->>'permissionBalance')::numeric+refund)where tenant_id=t and id=target.employee_id;
 old:=target.payload||jsonb_build_object('end',greatest((target.payload->>'start')::date,effective-1),'cancelledFrom',effective,'status',case when effective<=(target.payload->>'start')::date then'cancelled'else'approved'end,'legacyManagedLocally',true,'changeApprovedAt',now(),'changeApprovedBy',auth.uid(),'changeRequestId',r.id);
 if old?'entitlementUnits'then old:=jsonb_set(old,'{entitlementUnits}',coalesce((select jsonb_agg(x)from jsonb_array_elements(old->'entitlementUnits')x where(x->>'day')::date<effective),'[]'));end if;
 update attend_private.requests set payload=old where id=target.id;
 if r.payload->>'changeType'='edit'then
  p:=(r.payload->'proposed')-array['entitlementUnits','decisionAt','decisionBy'];
  p:=p||jsonb_build_object('start',effective,'status','pending','reason',r.payload->>'reason','legacyManagedLocally',true,'replacesRequestId',target.id);
  if exists(select from attend_private.requests q where q.tenant_id=t and q.employee_id=target.employee_id and q.id<>target.id and q.payload->>'status'='approved'and q.payload->>'kind'=p->>'kind'and(q.payload->>'start')::date<=(p->>'end')::date and(q.payload->>'end')::date>=effective and(jsonb_array_length(q.payload->'weekdays')=0 or jsonb_array_length(p->'weekdays')=0 or exists(select from jsonb_array_elements(q.payload->'weekdays')a join jsonb_array_elements(p->'weekdays')b on a=b)))then raise exception 'OVERLAPPING_REQUEST';end if;
  if target.payload?'legacyId'then p:=p||jsonb_build_object('entitlementUnits','[]'::jsonb);else p:=attend_private.validate_entitlement_request(t,target.employee_id,p,r.id,true);end if;
  select coalesce(sum(qty),0)into charge from attend_private.request_units(t,target.employee_id,p);
  select attend_private.entitlement_employee(t,target.employee_id)into emp;
  update attend_private.employees set payload=payload||jsonb_build_object('permissionConsumed',(emp->>'permissionConsumed')::numeric+charge,'permissionBalance',greatest(0,(emp->>'permissionBalance')::numeric-charge))where tenant_id=t and id=target.employee_id;
  p:=p||jsonb_build_object('status','approved','decision',trim(c->>'reason'),'decisionAt',now(),'decisionBy',auth.uid());
  insert into attend_private.requests(tenant_id,employee_id,payload)values(t,target.employee_id,p)returning id into newid;
 end if;
end if;
v:=r.payload||jsonb_build_object('status',case when(c->>'approve')::boolean then'approved'else'rejected'end,'decision',trim(c->>'reason'),'decisionAt',now(),'decisionBy',auth.uid(),'replacementRequestId',newid);
update attend_private.requests set payload=v where id=r.id;
insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'تمت مراجعة تغيير الإذن / Permission change reviewed',trim(c->>'reason')from attend_private.members where tenant_id=t and employee_id=r.employee_id;
return jsonb_build_object('ok',true,'replacementRequestId',newid);end$$;
revoke all on function attend_private.permission_change(uuid,jsonb)from public,anon,authenticated;
do $patch$declare def text;begin
 select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
 def:=replace(def,$a$if kind='company.save'then$a$,$b$if kind='permission.change'or(kind='request.decide'and exists(select from attend_private.requests where tenant_id=t and id=(c->>'id')::uuid and payload?'changeType'))then result:=attend_private.permission_change(t,c);
 elsif kind='company.save'then$b$);execute def;
 -- Change applications never reserve/deduct allowance or grant attendance access.
 select pg_get_functiondef('attend_private.request_units(uuid,uuid,jsonb)'::regprocedure)into def;
 def:=replace(def,'begin',E'begin\nif v?''changeType''or(v?''legacyId''and v->>''kind''in(''arrival'',''departure'',''remote''))then return;end if;');execute def;
 -- Schedule readers must see only the actual permission rows, not approved
 -- cancellation/edit applications that share the same display kind.
 select pg_get_functiondef('attend_private.permissions_catalog(uuid,text,text,uuid,text,integer)'::regprocedure)into def;
 def:=replace(def,$a$q.payload->>'status'='approved'$a$,$b$q.payload->>'status'='approved'and not(q.payload?'changeType')$b$);execute def;
end$patch$;
