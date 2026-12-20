-- Roles describe data scope; all active company employees keep attendance/payroll obligations.
alter table attend_private.members drop constraint if exists members_role_check;
alter table attend_private.members add constraint members_role_check check(role in('owner','employee','manager','hr'));
create table attend_private.deduction_waivers(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),
 record_id uuid not null references attend_private.records(id),employee_id uuid not null references attend_private.employees(id),
 requester_id uuid not null references auth.users(id),reason text not null check(length(reason)between 1 and 1000),amount numeric not null check(amount>0),
 status text not null check(status in('pending_hr','pending_ceo','approved','rejected')),
 hr_reviewer uuid references auth.users(id),hr_reason text,final_reviewer uuid references auth.users(id),final_reason text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index attend_waivers_tenant on attend_private.deduction_waivers(tenant_id,created_at desc);
create unique index attend_waivers_pending_record on attend_private.deduction_waivers(record_id)where status in('pending_hr','pending_ceo');
alter table attend_private.deduction_waivers enable row level security;
revoke all on attend_private.deduction_waivers from public,anon,authenticated;
create function attend_private.can_waive(t uuid,eid uuid)returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(attend_private.role_for(t)in('owner','platform_owner')or exists(
 select from attend_private.members m join attend_private.employees me on me.tenant_id=m.tenant_id and me.id=m.employee_id
 join attend_private.employees target on target.tenant_id=t and target.id=eid
 where m.tenant_id=t and m.user_id=auth.uid()and attend_private.role_for(t)=m.role and m.role in('hr','manager')
 and coalesce((me.payload->>'canWaiveDeductions')::boolean,false)and(m.role='hr'or target.payload->>'branchId'=m.branch_id::text)),false)
$$;
revoke all on function attend_private.can_waive(uuid,uuid)from public,anon;
grant execute on function attend_private.can_waive(uuid,uuid)to authenticated;
create function attend_private.waiver_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);rec attend_private.records;w attend_private.deduction_waivers;bid uuid;eid uuid;decision boolean;why text;next_status text;result_id uuid;final_allowed boolean;begin
 if r is null or r='support'then raise exception 'FORBIDDEN';end if;
 why:=trim(coalesce(c->>'reason',''));if length(why)not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
 if c->>'type'='waiver.request'then
  select *into rec from attend_private.records where id=(c->>'recordId')::uuid and tenant_id=t;
 else
  perform attend_private.require_json(c,array['id','approve','reason'],array['string','boolean','string'],'INVALID_REQUEST');
  select *into w from attend_private.deduction_waivers where id=(c->>'id')::uuid and tenant_id=t for update;
  if not found then raise exception 'FORBIDDEN';end if;
  select *into rec from attend_private.records where id=w.record_id and tenant_id=t;
 end if;
 if rec.id is null then raise exception 'RECORD_NOT_FOUND';end if;
 select(payload->>'branchId')::uuid into bid from attend_private.employees where id=rec.employee_id and tenant_id=t;
 select employee_id into eid from attend_private.members where tenant_id=t and user_id=auth.uid();
 if r not in('owner','platform_owner','hr')and rec.employee_id is distinct from eid and not(r='manager'and exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and branch_id=bid))then raise exception 'FORBIDDEN';end if;
 perform attend_private.unlocked(t,rec.day::text);
 if c->>'type'='waiver.request'then
  if coalesce((rec.payload->>'waived')::boolean,false)or coalesce((rec.payload->>'deduction')::numeric,0)<=0 then raise exception 'NO_DEDUCTION';end if;
  if exists(select from attend_private.deduction_waivers where record_id=rec.id and status in('pending_hr','pending_ceo'))then raise exception 'WAIVER_PENDING';end if;
  next_status:=case when r in('hr','owner','platform_owner')then'pending_ceo'else'pending_hr'end;
  insert into attend_private.deduction_waivers(tenant_id,record_id,employee_id,requester_id,reason,amount,status)values(t,rec.id,rec.employee_id,auth.uid(),why,(rec.payload->>'deduction')::numeric,next_status)returning id into result_id;
  insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'طلب إلغاء خصم / Deduction waiver requested',why from attend_private.members m where m.tenant_id=t and(m.role='owner'or next_status='pending_hr'and m.role='hr');
 else
  if w.status not in('pending_hr','pending_ceo')then raise exception 'REQUEST_ALREADY_DECIDED';end if;
  final_allowed:=attend_private.can_waive(t,rec.employee_id);decision:=(c->>'approve')::boolean;
  if not final_allowed and not(r='hr'and w.status='pending_hr'and w.requester_id<>auth.uid())then raise exception 'FORBIDDEN';end if;
  next_status:=case when not decision then'rejected'when final_allowed then'approved'else'pending_ceo'end;
  if decision then
   if coalesce((rec.payload->>'waived')::boolean,false)or(rec.payload->>'deduction')::numeric is distinct from w.amount then raise exception 'STALE_DEDUCTION';end if;
   if final_allowed then update attend_private.records set payload=payload||jsonb_build_object('waived',true,'reason',why)where id=rec.id and tenant_id=t;end if;
  end if;
  if final_allowed then update attend_private.deduction_waivers set status=next_status,final_reviewer=auth.uid(),final_reason=why,updated_at=now()where id=w.id;
  else update attend_private.deduction_waivers set status=next_status,hr_reviewer=auth.uid(),hr_reason=why,updated_at=now()where id=w.id;end if;
  result_id:=w.id;
  insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'تمت مراجعة طلب إلغاء الخصم / Waiver reviewed',why from attend_private.members m where m.tenant_id=t and(m.role='owner'or m.user_id=w.requester_id or m.employee_id=rec.employee_id);
 end if;
 return jsonb_build_object('id',result_id,'status',next_status);
end$$;
revoke all on function attend_private.waiver_command(uuid,jsonb)from public,anon,authenticated;
do $patch$declare def text;anchor text;begin
 select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
 if position('STAFF_SCOPE_V1'in def)=0 then
  def:=replace(def,$str$c->>'role'not in('employee','manager','owner')$str$,$str$c->>'role'not in('employee','manager','owner','hr')$str$);
  def:=replace(def,$str$'attendance.manual','attendance.waive','overtime.approve'$str$,$str$'attendance.manual','overtime.approve'$str$);
  anchor:=$find$val:=jsonb_build_object('name',trim(c->>'name'),'email',lower(trim(c->>'email'))$find$;
  if position(anchor in def)=0 then raise exception 'UNEXPECTED_EMPLOYEE_ANCHOR';end if;
  def:=replace(def,anchor,$new$-- STAFF_SCOPE_V1: only the owner command path may grant direct waiver authority.
if c?'canWaiveDeductions'and jsonb_typeof(c->'canWaiveDeductions')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if coalesce((c->>'canWaiveDeductions')::boolean,false)and c->>'role'not in('hr','manager')then raise exception 'INVALID_PERMISSION';end if;
val:=jsonb_build_object('canWaiveDeductions',case when c->>'role'in('hr','manager')then coalesce((c->>'canWaiveDeductions')::boolean,(old->>'canWaiveDeductions')::boolean,false)else false end,'name',trim(c->>'name'),'email',lower(trim(c->>'email'))$new$);
  anchor:=$find$perform attend_private.unlocked(t,d::text);
if length(trim(coalesce(c->>'reason','')))=0 then raise exception 'REASON_REQUIRED';end if;$find$;
  if position(anchor in def)=0 then raise exception 'UNEXPECTED_WAIVE_ANCHOR';end if;
  def:=replace(def,anchor,$new$perform attend_private.unlocked(t,d::text);
if kind='attendance.waive'and not attend_private.can_waive(t,(select employee_id from attend_private.records where id=rid and tenant_id=t))then raise exception 'FORBIDDEN';end if;
if length(trim(coalesce(c->>'reason','')))=0 then raise exception 'REASON_REQUIRED';end if;$new$);
  anchor:=$find$update attend_private.records set payload=payload||val where id=rid;$find$;
  def:=replace(def,anchor,anchor||$new$
if kind='attendance.waive'then update attend_private.deduction_waivers set status='approved',final_reviewer=auth.uid(),final_reason=c->>'reason',updated_at=now()where tenant_id=t and record_id=rid and status in('pending_hr','pending_ceo');end if;$new$);
  def:=replace(def,$find$if kind='company.save'then$find$,$new$if kind='attendance.waive'and role not in('owner','platform_owner')and not exists(select from attend_private.members mm join attend_private.employees ee on ee.id=mm.employee_id and ee.tenant_id=mm.tenant_id where mm.tenant_id=t and mm.user_id=auth.uid()and mm.role in('hr','manager')and coalesce((ee.payload->>'canWaiveDeductions')::boolean,false))then raise exception 'FORBIDDEN';end if;
if kind='company.save'then$new$);
  def:=replace(def,$find$else raise exception 'UNKNOWN_COMMAND';end if;$find$,$new$elsif kind in('waiver.request','waiver.review')then result:=attend_private.waiver_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$new$);
  execute def;
 end if;
 select pg_get_functiondef('attend_private.employee_claim(uuid,text)'::regprocedure)into def;
 def:=replace(def,$str$r not in('owner','manager','employee')$str$,$str$r not in('owner','manager','employee','hr')$str$);execute def;
 select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
 def:=replace(def,$str$r in('owner','platform_owner')$str$,$str$r in('owner','platform_owner','hr')$str$);
 def:=replace(def,$str$payload-'deduction'-'overtime'-'policy'$str$,$str$payload-'overtime'-'policy'$str$);
 def:=replace(def,$str$if r in('owner','platform_owner','hr')and(attend_private.is_live(t)or pr='platform_owner')then outjson:=outjson||jsonb_build_object('audit'$str$,$str$if r in('owner','platform_owner')and(attend_private.is_live(t)or pr='platform_owner')then outjson:=outjson||jsonb_build_object('audit'$str$);
 anchor:='return outjson;end';if position(anchor in def)=0 then raise exception 'UNEXPECTED_WORKSPACE_ANCHOR';end if;
 def:=replace(def,anchor,$new$outjson:=outjson||jsonb_build_object('waiverRequests',case when attend_private.is_live(t)or pr='platform_owner'then(
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'recordId',w.record_id,'employeeId',w.employee_id,'requesterId',w.requester_id,'reason',w.reason,'amount',w.amount,'status',w.status,'hrReason',w.hr_reason,'finalReason',w.final_reason,'createdAt',w.created_at)order by w.created_at desc),'[]')
 from(select *from attend_private.deduction_waivers where tenant_id=t and(r in('owner','platform_owner','hr')or employee_id=emp or r='manager'and employee_id in(select id from attend_private.employees where tenant_id=t and payload->>'branchId'=bid::text))order by created_at desc limit 200)w)else'[]'::jsonb end);
return outjson;end$new$);execute def;
 -- HR may read the same attendance evidence as the owner; managers keep branch scope.
 select pg_get_functiondef('attend_private.media_read(text)'::regprocedure)into def;
 def:=replace(def,$str$return r='owner'or exists$str$,$str$return r in('owner','hr')or exists$str$);execute def;
end$patch$;
