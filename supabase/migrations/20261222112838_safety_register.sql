-- SAFETY_V1 (2026-12-22)
-- Occupational safety register: incidents, work injuries, near misses, hazards and occupational illness.
-- Owner/HR see and manage everything; a branch manager records and follows up in their own branch only.
-- Injuries must be reported to the National Organization for Social Insurance immediately, so an open
-- injury without a reporting date notifies the owner and HR, and the page shows how long it has waited.
create table if not exists attend_private.safety_incidents(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references attend_private.tenants(id),
 branch_id uuid,
 employee_id uuid,
 kind text not null check(kind in('injury','commute','disease','near_miss','hazard')),
 severity text not null default 'low' check(severity in('low','medium','high','critical')),
 occurred_at timestamptz not null,
 place text not null default '' check(length(place)<=200),
 description text not null check(length(description) between 3 and 2000),
 immediate_action text not null default '' check(length(immediate_action)<=1000),
 corrective_action text not null default '' check(length(corrective_action)<=1000),
 owner_name text not null default '' check(length(owner_name)<=120),
 due_on date,
 lost_days integer not null default 0 check(lost_days between 0 and 3650),
 insurance_reported_on date,
 status text not null default 'open' check(status in('open','closed')),
 reported_by uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 closed_at timestamptz
);
create index if not exists safety_incidents_tenant_idx on attend_private.safety_incidents(tenant_id,occurred_at desc);
alter table attend_private.safety_incidents enable row level security;
revoke all on attend_private.safety_incidents from public,anon,authenticated;
create constraint trigger zz_tenant_rev after insert or update on attend_private.safety_incidents deferrable initially deferred for each row execute function attend_private.bump_tenant_rev('tenant_id');

create or replace function attend_private.safety(t uuid, action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r text:=attend_private.role_for(t);mybranch uuid;can_all boolean;rec attend_private.safety_incidents;nid uuid;br uuid;emp uuid;at timestamptz;
begin
 if r is null or r not in('owner','platform_owner','hr','manager')then raise exception 'FORBIDDEN';end if;
 can_all:=r in('owner','platform_owner','hr');
 if not can_all then
  select m.branch_id into mybranch from attend_private.members m where m.tenant_id=t and m.user_id=auth.uid();
  if mybranch is null then raise exception 'FORBIDDEN';end if;
 end if;

 if action='list'then
  return jsonb_build_object('canManage',can_all,'items',coalesce((select jsonb_agg(jsonb_build_object(
   'id',x.id,'branchId',x.branch_id,'employeeId',x.employee_id,'kind',x.kind,'severity',x.severity,'occurredAt',x.occurred_at,'place',x.place,
   'description',x.description,'immediateAction',x.immediate_action,'correctiveAction',x.corrective_action,'ownerName',x.owner_name,'dueOn',x.due_on,
   'lostDays',x.lost_days,'insuranceReportedOn',x.insurance_reported_on,'status',x.status,'createdAt',x.created_at,'closedAt',x.closed_at,
   'reportedBy',coalesce((select e.payload->>'name'from attend_private.members m join attend_private.employees e on e.id=m.employee_id where m.tenant_id=t and m.user_id=x.reported_by),''))
   order by x.occurred_at desc)from(select * from attend_private.safety_incidents s where s.tenant_id=t and(can_all or s.branch_id=mybranch)order by s.occurred_at desc limit 1000)x),'[]'));
 end if;

 if not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_INACTIVE';end if;

 if action='save'then
  br:=nullif(b->>'branchId','')::uuid;emp:=nullif(b->>'employeeId','')::uuid;at:=nullif(b->>'occurredAt','')::timestamptz;
  if not can_all then br:=mybranch;end if;
  if coalesce(b->>'kind','')not in('injury','commute','disease','near_miss','hazard')or coalesce(b->>'severity','low')not in('low','medium','high','critical')
   or at is null or at>now()+interval '1 day' or at<now()-interval '5 years' or length(trim(coalesce(b->>'description','')))<3 then raise exception 'INVALID_INPUT';end if;
  if br is not null and not exists(select from attend_private.branches where tenant_id=t and id=br)then raise exception 'INVALID_INPUT';end if;
  if emp is not null and not exists(select from attend_private.employees e where e.tenant_id=t and e.id=emp and(can_all or e.payload->>'branchId'=mybranch::text))then raise exception 'INVALID_INPUT';end if;
  if nullif(b->>'id','')is null then
   insert into attend_private.safety_incidents(tenant_id,branch_id,employee_id,kind,severity,occurred_at,place,description,immediate_action,corrective_action,owner_name,due_on,lost_days,insurance_reported_on,reported_by)
   values(t,br,emp,b->>'kind',coalesce(b->>'severity','low'),at,left(trim(coalesce(b->>'place','')),200),left(trim(b->>'description'),2000),left(trim(coalesce(b->>'immediateAction','')),1000),
    left(trim(coalesce(b->>'correctiveAction','')),1000),left(trim(coalesce(b->>'ownerName','')),120),nullif(b->>'dueOn','')::date,greatest(0,least(3650,coalesce(nullif(b->>'lostDays','')::int,0))),
    nullif(b->>'insuranceReportedOn','')::date,auth.uid())returning * into rec;
   if rec.kind in('injury','commute','disease')then
    insert into attend_private.notices(tenant_id,user_id,title,body)
    select t,m.user_id,case when rec.insurance_reported_on is null then 'إصابة عمل · بلّغ التأمينات فورًا · Work injury: notify social insurance now' else 'إصابة عمل جديدة · New work injury' end,
     coalesce((select e.payload->>'name'from attend_private.employees e where e.id=rec.employee_id),'')||' · '||left(rec.description,140)
    from attend_private.members m where m.tenant_id=t and m.role in('owner','hr')and m.user_id is distinct from auth.uid();
   end if;
  else
   select * into rec from attend_private.safety_incidents where tenant_id=t and id=(b->>'id')::uuid and(can_all or branch_id=mybranch)for update;
   if rec.id is null then raise exception 'NOT_FOUND';end if;
   update attend_private.safety_incidents set branch_id=br,employee_id=emp,kind=b->>'kind',severity=coalesce(b->>'severity','low'),occurred_at=at,
    place=left(trim(coalesce(b->>'place','')),200),description=left(trim(b->>'description'),2000),immediate_action=left(trim(coalesce(b->>'immediateAction','')),1000),
    corrective_action=left(trim(coalesce(b->>'correctiveAction','')),1000),owner_name=left(trim(coalesce(b->>'ownerName','')),120),due_on=nullif(b->>'dueOn','')::date,
    lost_days=greatest(0,least(3650,coalesce(nullif(b->>'lostDays','')::int,0))),insurance_reported_on=nullif(b->>'insuranceReportedOn','')::date,updated_at=now()
   where id=rec.id returning * into rec;
  end if;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'safety.saved',jsonb_build_object('id',rec.id,'kind',rec.kind,'severity',rec.severity));
  return jsonb_build_object('id',rec.id);
 end if;

 if action in('close','reopen')then
  if not can_all then raise exception 'FORBIDDEN';end if;
  update attend_private.safety_incidents set status=case when action='close'then 'closed'else 'open'end,closed_at=case when action='close'then now()end,updated_at=now()
  where tenant_id=t and id=(b->>'id')::uuid returning * into rec;
  if rec.id is null then raise exception 'NOT_FOUND';end if;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'safety.'||action,jsonb_build_object('id',rec.id));
  return jsonb_build_object('id',rec.id,'status',rec.status);
 end if;
 raise exception 'INVALID_ACTION';
end$function$;

create or replace function public.hodoory_safety(p_tenant uuid, p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.safety(p_tenant,p_action,coalesce(p_body,'{}'::jsonb))$function$;

revoke all on function attend_private.safety(uuid,text,jsonb) from public;
grant execute on function attend_private.safety(uuid,text,jsonb) to authenticated;
revoke all on function public.hodoory_safety(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_safety(uuid,text,jsonb) to authenticated,service_role;