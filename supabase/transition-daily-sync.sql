-- Temporary, one-way source reconciliation for the private internal company only.
create table attend_private.transition_sync_items(tenant_id uuid not null,entity text not null,id text not null,payload jsonb not null,primary key(tenant_id,entity,id));
alter table attend_private.transition_sync_items enable row level security;
revoke all on attend_private.transition_sync_items from public,anon,authenticated;
create function attend_private.transition_merge(cur jsonb,prev jsonb,nxt jsonb)returns jsonb language plpgsql immutable set search_path=''as $$declare k text;v jsonb;outv jsonb:=cur;begin
for k,v in select *from jsonb_each(nxt)loop if not(cur?k)or cur->k is not distinct from prev->k then outv:=outv||jsonb_build_object(k,v);end if;end loop;return outv;end$$;
revoke all on function attend_private.transition_merge(jsonb,jsonb,jsonb)from public,anon,authenticated;
create function attend_private.transition_sync(action text,b jsonb)returns jsonb language plpgsql security definer set search_path=''as $$
#variable_conflict use_variable
declare cfg jsonb;t uuid;sync jsonb;item jsonb;prev jsonb;cur jsonb;val jsonb;pol jsonb;entity text;sid text;eid uuid;rid uuid;raw jsonb;cnt int:=0;skipped int:=0;localnow timestamp;cycle date;begin
select payload into cfg from attend_private.worker_config where key='transition-migration';t:=(cfg->>'tenantId')::uuid;
if not exists(select from attend_private.internal_companies where tenant_id=t)then raise exception 'INTERNAL_COMPANY_REQUIRED';end if;
select payload into sync from attend_private.worker_config where key='transition-sync';
if action='config'then return cfg||jsonb_build_object('enabled',coalesce(sync->'enabled','false'::jsonb),'baseline',case when not exists(select from attend_private.transition_sync_items where tenant_id=t)then(select jsonb_object_agg(source_table,rows)from(select source_table,jsonb_agg(payload)rows from attend_private.transition_import_rows where tenant_id=t group by source_table)x)else null end);
elsif action='failure'then
 insert into attend_private.worker_config(key,payload)values('transition-sync',jsonb_build_object('lastError','SYNC_FAILED','lastAttempt',now()))on conflict(key)do update set payload=worker_config.payload||excluded.payload;return '{"ok":true}';
elsif action<>'apply'then raise exception 'UNKNOWN_ACTION';end if;
if sync->'enabled'is distinct from'true'::jsonb then raise exception 'SYNC_DISABLED';end if;
perform 1 from attend_private.tenants where id=t for update;
if b->>'schemaVersion'<>'1'or jsonb_typeof(b->'data')<>'object'or jsonb_typeof(b->'source')<>'object'or jsonb_array_length(b->'data'->'employees')<1 then raise exception 'INVALID_SNAPSHOT';end if;
-- Seed the comparison baseline from the original immutable import, never from
-- today's local state: Hodoory edits are protected on the first sync as well.
if not exists(select from attend_private.transition_sync_items where tenant_id=t)then
 foreach entity in array array['branches','employees','records','adjustments','requests','history']loop
 for item in select *from jsonb_array_elements(coalesce(b->'baseline'->entity,'[]'))loop
 sid:=case when entity='history'then(item->>'employee_id')||':'||(item->>'month')else item->>'id'end;
 insert into attend_private.transition_sync_items values(t,entity,sid,item)on conflict do nothing;
 end loop;end loop;end if;
foreach entity in array array['branches','employees','history','records','adjustments','requests']loop
 for item in select *from jsonb_array_elements(b->'data'->entity)loop
 sid:=case when entity='history'then(item->>'employee_id')||':'||(item->>'month')else item->>'id'end;
 select payload into prev from attend_private.transition_sync_items where tenant_id=t and transition_sync_items.entity=entity and id=sid;
 if item=prev then continue;end if;
 if entity='branches'then
  select payload into cur from attend_private.branches where tenant_id=t and id=sid::uuid;
  val:=case when cur is null then item->'payload'else attend_private.transition_merge(cur,prev->'payload',item->'payload')end;
  insert into attend_private.branches(id,tenant_id,payload)values(sid::uuid,t,val)on conflict(id)do update set payload=excluded.payload;
 elsif entity='employees'then
  select payload into cur from attend_private.employees where tenant_id=t and id=sid::uuid;
  -- Allowances and delegates always belong to Hodoory. Imported credentials and
  -- legacy role scope do not grant HR/financial administration to a manager.
  val:=(item->'payload')-array['leaveBalance','permissionBalance','leaveAllowanceBase','permissionAllowanceBase','leaveConsumed','permissionConsumed','canWaiveDeductions','canManageEmployeeFiles','canApproveRequests'];
  if cur is null then
   pol:=attend_private.policy_for(t,(now()at time zone'Africa/Cairo')::date);
   val:=val||jsonb_build_object('leaveBalance',pol->'leaveDays','permissionBalance',pol->'permissionHours','leaveAllowanceBase',pol->'leaveDays','permissionAllowanceBase',pol->'permissionHours','leaveConsumed',0,'permissionConsumed',0);
  else val:=attend_private.transition_merge(cur,prev->'payload',val);if cur?'archivedAt'then val:=val||jsonb_build_object('active',false);end if;end if;
  if cur is not null and cur->>'email'is distinct from val->>'email'then
   delete from attend_private.members where tenant_id=t and employee_id=sid::uuid;
   val:=val-'userId';
  end if;
  insert into attend_private.employees(id,tenant_id,payload)values(sid::uuid,t,val)on conflict(id)do update set payload=excluded.payload;
  update attend_private.members set role=val->>'role',branch_id=(val->>'branchId')::uuid where tenant_id=t and employee_id=sid::uuid;
  select u into raw from jsonb_array_elements(b->'source'->'users')u where u->>'id'=item->'payload'->>'legacyId';
  if raw is not null then insert into attend_private.transition_users(tenant_id,employee_id,source_id,email,password_hash,salt)values(t,sid::uuid,raw->>'id',lower(raw->>'email'),raw->>'password_hash',raw->>'salt')on conflict(tenant_id,employee_id)do nothing;
   if cur is not null and cur->>'email'is distinct from val->>'email'then
    update attend_private.transition_users set email=val->>'email',target_user_id=null,password_hash=raw->>'password_hash',salt=raw->>'salt',password_fingerprint=null,migrated_at=null,lease=null,leased_at=null where tenant_id=t and employee_id=sid::uuid;
   end if;
  end if;
 elsif entity='history'then
  if exists(select from attend_private.month_locks where tenant_id=t and month=item->>'month')then skipped:=skipped+1;continue;end if;
  select to_jsonb(amount)into cur from attend_private.transition_salary_history where tenant_id=t and employee_id=(item->>'employee_id')::uuid and month=item->>'month';
  if cur is null or cur=prev->'amount'then insert into attend_private.transition_salary_history values(t,(item->>'employee_id')::uuid,item->>'month',(item->>'amount')::numeric)on conflict(tenant_id,employee_id,month)do update set amount=excluded.amount;end if;
 elsif entity='records'then
  if exists(select from attend_private.month_locks where tenant_id=t and month=left(item->>'day',7))then skipped:=skipped+1;continue;end if;
  select id,payload into rid,cur from attend_private.records where tenant_id=t and employee_id=(item->>'employee_id')::uuid and day=(item->>'day')::date;
  if cur is not null and not(cur?'legacyId')and coalesce(cur->>'inTime','')<>''then skipped:=skipped+1;continue;end if;
  val:=case when cur is null then item->'payload'else attend_private.transition_merge(cur,coalesce(prev->'payload',cur),item->'payload')end;
  insert into attend_private.records(id,tenant_id,employee_id,day,payload)values(coalesce(rid,sid::uuid),t,(item->>'employee_id')::uuid,(item->>'day')::date,val)on conflict(tenant_id,employee_id,day)do update set payload=excluded.payload;
 elsif entity='adjustments'then
  if exists(select from attend_private.month_locks where tenant_id=t and month=item->>'month')then skipped:=skipped+1;continue;end if;
  select payload into cur from attend_private.adjustments where tenant_id=t and id=sid::uuid;
  val:=case when cur is null then item->'payload'else attend_private.transition_merge(cur,prev->'payload',item->'payload')end;
  insert into attend_private.adjustments(id,tenant_id,employee_id,month,payload)values(sid::uuid,t,(item->>'employee_id')::uuid,item->>'month',val)on conflict(id)do update set payload=excluded.payload;
 elsif entity='requests'then
  select payload into cur from attend_private.requests where tenant_id=t and id=sid::uuid;
  if cur->'legacyManagedLocally'='true'::jsonb then skipped:=skipped+1;continue;end if;
  val:=case when cur is null then item->'payload'else attend_private.transition_merge(cur,prev->'payload',item->'payload')end;
  insert into attend_private.requests(id,tenant_id,employee_id,created_at,payload)values(sid::uuid,t,(item->>'employee_id')::uuid,(item->>'created_at')::timestamptz,val)on conflict(id)do update set payload=excluded.payload;
 end if;
 insert into attend_private.transition_sync_items values(t,entity,sid,item)on conflict on constraint transition_sync_items_pkey do update set payload=excluded.payload;cnt:=cnt+1;
 end loop;
 -- Source withdrawals are retained as audit-visible rows, not silently deleted.
 if entity in('requests','adjustments')then
 for sid,prev in select id,payload from attend_private.transition_sync_items z where tenant_id=t and z.entity=entity and not exists(select from jsonb_array_elements(b->'data'->entity)n where n->>'id'=z.id)loop
 if entity='requests'then update attend_private.requests set payload=payload||jsonb_build_object('status','rejected','decision','تم سحب أو مراجعة الطلب في النظام السابق')where tenant_id=t and id=sid::uuid and payload->'legacyManagedLocally'is distinct from'true'::jsonb;
 else update attend_private.adjustments set payload=payload||jsonb_build_object('amount',0,'value',0,'reason','ألغي في النظام السابق')where tenant_id=t and id=sid::uuid and payload=prev->'payload'and not exists(select from attend_private.month_locks l where l.tenant_id=t and l.month=adjustments.month);end if;
 end loop;end if;
end loop;
for item in select *from jsonb_array_elements(b->'data'->'photos')loop
 insert into attend_private.transition_photos(tenant_id,source_id,employee_id,day,kind)values(t,item->>'source_id',(item->>'employee_id')::uuid,(item->>'day')::date,item->>'kind')on conflict do nothing;
end loop;
-- Preserve the restricted source archive for reconciliation; no user table is exposed.
for entity,raw in select *from jsonb_each(b->'source')loop
 for item in select *from jsonb_array_elements(raw)loop
 if entity='users'then
  update attend_private.transition_users m set password_hash=item->>'password_hash',salt=item->>'salt'
  where m.tenant_id=t and m.source_id=item->>'id'and m.email=lower(trim(item->>'email'))and m.migrated_at is null
  and exists(select from attend_private.employees e where e.tenant_id=t and e.id=m.employee_id and lower(e.payload->>'email')=m.email)
  and(m.target_user_id is null or exists(select from auth.users au where au.id=m.target_user_id and au.raw_app_meta_data->'transition_import'='true'::jsonb and to_jsonb(au)->>'last_sign_in_at'is null and au.encrypted_password is not distinct from m.password_fingerprint))
  and(m.password_hash is distinct from item->>'password_hash'or m.salt is distinct from item->>'salt');
  if found then cnt:=cnt+1;end if;
 end if;
 sid:=coalesce(item->>'id',(item->>'user_id')||':'||(item->>'month'));
 if sid is not null then insert into attend_private.transition_import_rows values(t,entity,sid,item)on conflict(tenant_id,source_table,source_id)do update set payload=excluded.payload;end if;
 end loop;
end loop;
perform attend_private.seed_leave(t);
localnow:=now()at time zone'Africa/Cairo';cycle:=localnow::date-case when extract(hour from localnow)<23 then 1 else 0 end;
val:=jsonb_build_object('lastSuccess',now(),'lastCycle',cycle,'lastError',null,'changed',cnt,'protectedOrLocked',skipped,'exportedAt',b->'exportedAt');
update attend_private.worker_config set payload=payload||val where key='transition-sync';
update attend_private.tenants set payload=jsonb_set(payload,'{revision}',to_jsonb(coalesce((payload->>'revision')::int,0)+1))where id=t;
return val;end$$;
create function public.hodoory_transition_sync(p_action text,p_body jsonb default'{}')returns jsonb language sql security invoker set search_path=''as $$select attend_private.transition_sync(p_action,p_body)$$;
revoke all on function attend_private.transition_sync(text,jsonb),public.hodoory_transition_sync(text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.transition_sync(text,jsonb),public.hodoory_transition_sync(text,jsonb)to service_role;
-- While staff still clock in on the source, its daily transfer owns absence
-- records and reminders too. Resume native reconciliation when sync is disabled.
do $source_authority$declare def text;begin
select pg_get_functiondef('attend_private.reconcile()'::regprocedure)into def;
def:=replace(def,'for co in select *from attend_private.tenants for update skip locked loop',$a$for co in select *from attend_private.tenants for update skip locked loop
if co.id=(select(payload->>'tenantId')::uuid from attend_private.worker_config where key='transition-migration')and exists(select from attend_private.worker_config where key='transition-sync'and payload->'enabled'='true'::jsonb)then continue;end if;$a$);execute def;
end$source_authority$;
