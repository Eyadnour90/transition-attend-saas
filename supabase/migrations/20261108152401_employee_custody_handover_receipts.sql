-- Assets are private, tenant scoped, and changed only through the existing
-- serialized/idempotent command boundary. Receipts retain immutable snapshots.
create table attend_private.custody_assets(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),
 code text not null check(length(code)between 1 and 60),name text not null check(length(name)between 1 and 160),
 serial text not null default '' check(length(serial)<=160),category text not null default '' check(length(category)<=80),
 condition text not null check(condition in('new','good','worn','damaged')),notes text not null default '' check(length(notes)<=1000),
 status text not null default 'available' check(status in('available','assigned','maintenance','retired')),
 employee_id uuid,revision integer not null default 0,created_at timestamptz not null default now(),
 unique(tenant_id,id),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id),
 check((status='assigned')=(employee_id is not null)));
create unique index custody_asset_code on attend_private.custody_assets(tenant_id,lower(code));
create unique index custody_asset_serial on attend_private.custody_assets(tenant_id,lower(serial))where serial<>'';
create index custody_holder on attend_private.custody_assets(tenant_id,employee_id);
create table attend_private.custody_events(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null,asset_id uuid not null,employee_id uuid,
 kind text not null check(kind in('create','edit','assign','return','status')),actor_id uuid not null,
 snapshot jsonb not null,created_at timestamptz not null default now(),
 foreign key(tenant_id,asset_id)references attend_private.custody_assets(tenant_id,id),
 foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create index custody_event_employee on attend_private.custody_events(tenant_id,employee_id,created_at desc,id);
create index custody_event_asset on attend_private.custody_events(tenant_id,asset_id,created_at desc,id);
alter table attend_private.custody_assets enable row level security;
alter table attend_private.custody_events enable row level security;
revoke all on attend_private.custody_assets,attend_private.custody_events from public,anon,authenticated;

create function attend_private.custody_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare a attend_private.custody_assets;oldrow jsonb;target uuid;event_id uuid;kind text:=substring(c->>'type'from 9);holder jsonb;company jsonb;actor text;begin
 if auth.uid()is null or not attend_private.can_manage_employee_files(t)then raise exception 'FORBIDDEN';end if;
 if attend_private.role_for(t)<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 if kind not in('create','edit','assign','return','status')or kind is null then raise exception 'UNKNOWN_COMMAND';end if;
 if kind in('create','edit')then
  perform attend_private.require_json(c,array['code','name','serial','category','condition','notes'],array['string','string','string','string','string','string'],'INVALID_CUSTODY');
  if length(trim(c->>'code'))not between 1 and 60 or length(trim(c->>'name'))not between 1 and 160 or length(trim(c->>'serial'))>160 or length(trim(c->>'category'))>80 or length(c->>'notes')>1000 or c->>'condition'not in('new','good','worn','damaged')then raise exception 'INVALID_CUSTODY';end if;
 end if;
 if kind='create'then
  insert into attend_private.custody_assets(tenant_id,code,name,serial,category,condition,notes)values(t,trim(c->>'code'),trim(c->>'name'),trim(c->>'serial'),trim(c->>'category'),c->>'condition',trim(c->>'notes'))returning *into a;
 else
  perform attend_private.require_json(c,array['id','revision'],array['string','number'],'INVALID_CUSTODY');
  select *into a from attend_private.custody_assets where tenant_id=t and id=(c->>'id')::uuid for update;
  if not found then raise exception 'CUSTODY_NOT_FOUND';end if;
  if(c->>'revision')::numeric<>a.revision then raise exception 'STALE_CUSTODY';end if;oldrow:=to_jsonb(a);
  if kind='edit'then
   if a.status='assigned'then raise exception 'CUSTODY_STATE';end if;
   update attend_private.custody_assets set code=trim(c->>'code'),name=trim(c->>'name'),serial=trim(c->>'serial'),category=trim(c->>'category'),condition=c->>'condition',notes=trim(c->>'notes'),revision=revision+1 where id=a.id returning *into a;
  elsif kind in('assign','return')then
   perform attend_private.require_json(c,array['condition','notes'],array['string','string'],'INVALID_CUSTODY');
   if c->>'condition'not in('new','good','worn','damaged')or length(c->>'notes')>1000 then raise exception 'INVALID_CUSTODY';end if;
   if kind='assign'then
    if a.status<>'available'then raise exception 'CUSTODY_STATE';end if;
    perform attend_private.require_json(c,array['employeeId'],array['string'],'INVALID_CUSTODY');target:=(c->>'employeeId')::uuid;
    select payload into holder from attend_private.employees where tenant_id=t and id=target and payload->'active'='true'::jsonb;
    if not found then raise exception 'EMPLOYEE_NOT_FOUND';end if;
   else
    if a.status<>'assigned'then raise exception 'CUSTODY_STATE';end if;target:=a.employee_id;
    select payload into holder from attend_private.employees where tenant_id=t and id=target;
    if c->>'status'is null or c->>'status'not in('available','maintenance','retired')then raise exception 'INVALID_CUSTODY';end if;
   end if;
   update attend_private.custody_assets set employee_id=case when kind='assign'then target else null end,status=case when kind='assign'then 'assigned'else c->>'status'end,condition=c->>'condition',notes=trim(c->>'notes'),revision=revision+1 where id=a.id returning *into a;
  else
   perform attend_private.require_json(c,array['status','notes'],array['string','string'],'INVALID_CUSTODY');
   if a.status='assigned'or c->>'status'not in('available','maintenance','retired')or c->>'status'=a.status or length(trim(c->>'notes'))not between 1 and 1000 then raise exception 'CUSTODY_STATE';end if;
   update attend_private.custody_assets set status=c->>'status',notes=trim(c->>'notes'),revision=revision+1 where id=a.id returning *into a;
  end if;
 end if;
 select payload into company from attend_private.tenants where id=t;
 select e.payload->>'name'into actor from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid();
 insert into attend_private.custody_events(tenant_id,asset_id,employee_id,kind,actor_id,snapshot)values(t,a.id,target,kind,auth.uid(),jsonb_build_object('asset',to_jsonb(a)-'tenant_id','before',oldrow-'tenant_id','employeeName',holder->>'name','companyName',company->>'name','actorName',coalesce(actor,'فريق حضوري / Hodoory team')))returning id into event_id;
 return jsonb_build_object('ok',true,'id',a.id,'eventId',event_id);
end$$;
revoke all on function attend_private.custody_command(uuid,jsonb)from public,anon,authenticated;

create function attend_private.custody_read(t uuid,e uuid default null)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);own uuid;branch uuid;begin
 if auth.uid()is null or r is null or r='support'then raise exception 'FORBIDDEN';end if;
 if r<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 select employee_id,branch_id into own,branch from attend_private.members where tenant_id=t and user_id=auth.uid();
 if e is not null then perform attend_private.employee_file_scope(t,e);
 elsif r not in('owner','platform_owner','hr','manager')then e:=own;if e is null then raise exception 'FORBIDDEN';end if;end if;
 return jsonb_build_object('canManage',attend_private.can_manage_employee_files(t),
 'assets',(select coalesce(jsonb_agg(row_data order by row_data->>'code'),'[]')from(
 select case when e is null or a.employee_id=e then to_jsonb(a)-'tenant_id'
 else (last_event.snapshot->'asset')||jsonb_build_object('employee_id',null,'status','returned','revision',null)end as row_data
 from attend_private.custody_assets a
 left join lateral(select v.snapshot from attend_private.custody_events v where v.tenant_id=t and v.asset_id=a.id and v.employee_id=e order by (v.snapshot->'asset'->>'revision')::integer desc,v.id desc limit 1)last_event on e is not null
 where a.tenant_id=t and(case when e is not null then a.employee_id=e or last_event.snapshot is not null else r in('owner','platform_owner','hr')or r='manager'and exists(select from attend_private.employees x where x.tenant_id=t and x.id=a.employee_id and x.payload->>'branchId'=branch::text)end))q),
 'events',(select coalesce(jsonb_agg(to_jsonb(q)order by q.created_at desc,q.id desc),'[]')from(
 select v.id,v.asset_id,v.employee_id,v.kind,v.snapshot,v.created_at from attend_private.custody_events v where v.tenant_id=t and
 (case when e is not null then v.employee_id=e else r in('owner','platform_owner','hr')or r='manager'and exists(select from attend_private.employees x where x.tenant_id=t and x.id=v.employee_id and x.payload->>'branchId'=branch::text)end))q));
end$$;
revoke all on function attend_private.custody_read(uuid,uuid)from public,anon;
grant execute on function attend_private.custody_read(uuid,uuid)to authenticated;
create function public.hodoory_custody(p_tenant uuid,p_employee uuid default null)returns jsonb language sql security invoker set search_path='' as $$select attend_private.custody_read(p_tenant,p_employee)$$;
revoke all on function public.hodoory_custody(uuid,uuid)from public,anon;
grant execute on function public.hodoory_custody(uuid,uuid)to authenticated;
do $patch$declare def text;anchor text:=$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 if position(anchor in def)=0 then raise exception 'CUSTODY_COMMAND_ANCHOR';end if;
 def:=replace(def,anchor,$n$elsif kind like 'custody.%'then result:=attend_private.custody_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$n$);execute def;
end$patch$;
