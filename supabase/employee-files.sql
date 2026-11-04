-- Comprehensive employee files for both plans. Sensitive data is loaded on demand,
-- never appended to the general workspace snapshot.
create table attend_private.employee_profiles(
 tenant_id uuid not null,employee_id uuid not null,
 payload jsonb not null default '{}',revision integer not null default 0,
 updated_at timestamptz not null default now(),
 primary key(tenant_id,employee_id),
 foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create unique index employee_number_unique on attend_private.employee_profiles(tenant_id,(payload->>'employeeNumber'))where coalesce(payload->>'employeeNumber','')<>'';
create table attend_private.employee_history(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,
 actor_id uuid,event text not null,changes jsonb not null,created_at timestamptz not null default now(),
 foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create index employee_history_lookup on attend_private.employee_history(tenant_id,employee_id,created_at desc);
create table attend_private.employee_documents(
 id uuid primary key,tenant_id uuid not null,employee_id uuid not null,
 title text not null check(length(title)between 1 and 100),category text not null check(category in('contract','identity','insurance','qualification','other')),
 file_name text not null check(length(file_name)between 1 and 160),object_path text not null unique,
 size_bytes integer not null check(size_bytes between 1 and 2097152),expires_on date,
 state text not null default 'pending' check(state in('pending','ready','deleting')),
 created_by uuid not null,deleted_by uuid,created_at timestamptz not null default now(),
 foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create index employee_documents_lookup on attend_private.employee_documents(tenant_id,employee_id,state);
do $$declare n text;begin foreach n in array array['employee_profiles','employee_history','employee_documents']loop execute format('alter table attend_private.%I enable row level security',n);execute format('revoke all on attend_private.%I from public,anon,authenticated',n);end loop;end$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)values('attend-employee-documents','attend-employee-documents',false,2097152,array['application/pdf'])on conflict(id)do nothing;
create function attend_private.can_manage_employee_files(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->'canManageEmployeeFiles'='true'::jsonb)),false)$$;
revoke all on function attend_private.can_manage_employee_files(uuid)from public,anon;
grant execute on function attend_private.can_manage_employee_files(uuid)to authenticated;
-- Return 'full' for HR/owner/self, 'work' for the branch manager's team.
create function attend_private.employee_file_scope(t uuid,e uuid)returns text language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);target jsonb;m attend_private.members;begin
if auth.uid()is null or r is null or r='support'then raise exception 'FORBIDDEN';end if;
if r<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
select payload into target from attend_private.employees where tenant_id=t and id=e;if not found then raise exception 'FORBIDDEN';end if;
select *into m from attend_private.members where tenant_id=t and user_id=auth.uid();
if r in('owner','platform_owner','hr')or m.employee_id=e then return 'full';end if;
if r='manager'and target->>'branchId'=m.branch_id::text then return 'work';end if;
raise exception 'FORBIDDEN';end$$;
revoke all on function attend_private.employee_file_scope(uuid,uuid)from public,anon,authenticated;
create function attend_private.employee_file_read(t uuid,e uuid)returns jsonb language plpgsql security definer set search_path='' as $$
declare scope text:=attend_private.employee_file_scope(t,e);r text:=attend_private.role_for(t);p jsonb;core jsonb;rev integer;work jsonb;begin
select payload||jsonb_build_object('id',id,'createdAt',created_at)into core from attend_private.employees where tenant_id=t and id=e;
select payload,revision into p,rev from attend_private.employee_profiles where tenant_id=t and employee_id=e;p:=coalesce(p,'{}');
work:=jsonb_build_object('employeeNumber',p->>'employeeNumber','department',p->>'department','managerId',p->>'managerId','hireDate',p->>'hireDate','employmentType',p->>'employmentType','probationEnd',p->>'probationEnd','contractStart',p->>'contractStart','contractEnd',p->>'contractEnd','workPhone',p->>'workPhone');
if scope='work'then core:=core-'salary'-'leaveBalance'-'permissionBalance'-'canWaiveDeductions'-'canManageEmployeeFiles';p:=work;
elsif r not in('owner','platform_owner','hr')then p:=p-'hrNotes';end if;
return jsonb_build_object('employee',core,'profile',p,'revision',coalesce(rev,0),'scope',scope,
'canEdit',attend_private.can_manage_employee_files(t)and(core->>'role'<>'owner'or r in('owner','platform_owner')),
'documents',case when scope='full'then(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'category',category,'fileName',file_name,'size',size_bytes,'expiresOn',expires_on,'state',state,'createdAt',created_at)order by created_at desc),'[]')from attend_private.employee_documents where tenant_id=t and employee_id=e and state in('ready','deleting'))else '[]'::jsonb end,
'history',case when scope='full'then(select coalesce(jsonb_agg(to_jsonb(h)),'[]')from(select id,event,changes,created_at as "at" from attend_private.employee_history where tenant_id=t and employee_id=e order by created_at desc,id desc limit 100)h)else '[]'::jsonb end);
end$$;
create function public.hodoory_employee_file(p_tenant uuid,p_employee uuid)returns jsonb language sql security invoker set search_path='' as $$select attend_private.employee_file_read(p_tenant,p_employee)$$;
revoke all on function attend_private.employee_file_read(uuid,uuid),public.hodoory_employee_file(uuid,uuid)from public,anon;
grant execute on function attend_private.employee_file_read(uuid,uuid),public.hodoory_employee_file(uuid,uuid)to authenticated;
create function attend_private.employee_profile_save(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare eid uuid:=(c->>'employeeId')::uuid;p jsonb:=c->'profile';old attend_private.employee_profiles;clean jsonb:='{}';k text;v text;d date;r text:=attend_private.role_for(t);begin
perform attend_private.employee_file_scope(t,eid);
if not attend_private.can_manage_employee_files(t)or(r='hr'and exists(select from attend_private.employees where tenant_id=t and id=eid and payload->>'role'='owner'))then raise exception 'FORBIDDEN';end if;
perform attend_private.require_json(c,array['profile','revision'],array['object','number'],'INVALID_PROFILE');
if c->>'revision'!~'^[0-9]+$'then raise exception 'INVALID_PROFILE';end if;
select *into old from attend_private.employee_profiles where tenant_id=t and employee_id=eid for update;
if coalesce(old.revision,0)<>(c->>'revision')::integer then raise exception 'STALE_EMPLOYEE';end if;
foreach k in array array['employeeNumber','department','managerId','hireDate','employmentType','probationEnd','contractStart','contractEnd','workPhone','personalPhone','personalEmail','address','nationalId','birthDate','emergencyName','emergencyPhone','bankName','bankAccount','iban','insuranceNumber','insuranceDate','hrNotes']loop
 if p?k and jsonb_typeof(p->k)is distinct from'string'then raise exception 'INVALID_PROFILE';end if;
 v:=trim(coalesce(p->>k,''));if length(v)>(case when k='hrNotes'then 2000 when k='address'then 500 else 160 end)then raise exception 'INVALID_PROFILE';end if;
 if k in('hireDate','probationEnd','contractStart','contractEnd','birthDate','insuranceDate')and v<>''then
  if v!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'and not(k='birthDate'and v~'^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$')then raise exception 'INVALID_PROFILE';end if;
  begin d:=v::date;exception when others then raise exception 'INVALID_PROFILE';end;
 end if;
 if k='employmentType'and v not in('','full_time','part_time','contract','intern')then raise exception 'INVALID_PROFILE';end if;
 if k='managerId'and v<>''then
  if v=eid::text or not exists(select from attend_private.employees where tenant_id=t and id::text=v and payload->'active'='true'::jsonb)then raise exception 'INVALID_PROFILE';end if;
 end if;
 if k='personalEmail'and v<>''and v!~'^[^ @]+@[^ @]+[.][^ @]+$'then raise exception 'INVALID_PROFILE';end if;
 clean:=clean||jsonb_build_object(k,v);
end loop;
if nullif(clean->>'contractEnd','')::date<nullif(clean->>'contractStart','')::date or nullif(clean->>'probationEnd','')::date<nullif(clean->>'hireDate','')::date then raise exception 'INVALID_PROFILE';end if;
insert into attend_private.employee_profiles(tenant_id,employee_id,payload,revision)values(t,eid,clean,1)on conflict(tenant_id,employee_id)do update set payload=excluded.payload,revision=attend_private.employee_profiles.revision+1,updated_at=now();
insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,eid,auth.uid(),'profile.updated',jsonb_build_object('fields',(select jsonb_agg(key)from jsonb_each(clean)where value is distinct from coalesce(old.payload,'{}')->key)));
return '{"ok":true}';end$$;
revoke all on function attend_private.employee_profile_save(uuid,jsonb)from public,anon,authenticated;
-- Salary, role and branch history is kept for every edit, including the original form.
create function attend_private.track_employee_history()returns trigger language plpgsql security definer set search_path='' as $$
declare k text;changes jsonb:='{}';before jsonb:=case when TG_OP='UPDATE'then OLD.payload else '{}'::jsonb end;begin
foreach k in array array['name','email','salary','title','branchId','role','active','canWaiveDeductions','canManageEmployeeFiles']loop
 if NEW.payload->k is distinct from before->k then changes:=changes||jsonb_build_object(k,jsonb_build_object('before',before->k,'after',NEW.payload->k));end if;
end loop;
if changes<>'{}'::jsonb then insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(NEW.tenant_id,NEW.id,auth.uid(),case when TG_OP='INSERT'then'employee.created'else'employee.updated'end,changes);end if;return NEW;end$$;
revoke all on function attend_private.track_employee_history()from public,anon,authenticated;
create trigger employee_history_change after insert or update on attend_private.employees for each row execute function attend_private.track_employee_history();
-- Extend the existing idempotent command pipeline; granting this permission never
-- grants owner powers, waiver rights, or permission to edit the owner/other HRs.
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:='then perform attend_private.require_owner(t);end if;';
 if position(anchor in def)=0 then raise exception 'EMPLOYEE_PERMISSION_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,'then if kind=''employee.save''and attend_private.can_manage_employee_files(t)then null;else perform attend_private.require_owner(t);end if;end if;');
 anchor:=$find$val:=jsonb_build_object('canWaiveDeductions'$find$;
 if position(anchor in def)=0 then raise exception 'EMPLOYEE_PROFILE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$new$
if c?'canManageEmployeeFiles'and jsonb_typeof(c->'canManageEmployeeFiles')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if role='hr'then
 if old->>'role'in('owner','hr')or c->>'role'not in('employee','manager')or (old is not null and c->>'role'is distinct from old->>'role')or coalesce((c->>'canWaiveDeductions')::boolean,false)is distinct from coalesce((old->>'canWaiveDeductions')::boolean,false)or coalesce((c->>'canManageEmployeeFiles')::boolean,false)then raise exception 'FORBIDDEN';end if;
 if old is not null and lower(trim(c->>'email'))is distinct from lower(old->>'email')then raise exception 'FORBIDDEN';end if;
end if;
if coalesce((c->>'canManageEmployeeFiles')::boolean,false)and c->>'role'<>'hr'then raise exception 'INVALID_PERMISSION';end if;
val:=jsonb_build_object('canManageEmployeeFiles',case when c->>'role'='hr'then coalesce((c->>'canManageEmployeeFiles')::boolean,(old->>'canManageEmployeeFiles')::boolean,false)else false end,'canWaiveDeductions'$new$);
 def:=replace(def,$find$else raise exception 'UNKNOWN_COMMAND';end if;$find$,$new$elsif kind='employee.profile.save'then result:=attend_private.employee_profile_save(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$new$);
 def:=replace(def,$find$c-'position'-'keys'-'endpoint'$find$,$new$case when kind='employee.profile.save'then jsonb_build_object('employeeId',c->>'employeeId','revision',c->'revision')else c-'position'-'keys'-'endpoint'end$new$);
 execute def;
end$patch$;
-- Metadata reservations are bound to tenant + employee; no direct Storage writes.
create function attend_private.employee_document(t uuid,e uuid,action text,b jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare scope text:=attend_private.employee_file_scope(t,e);d attend_private.employee_documents;doc_id uuid:=(b->>'id')::uuid;r text:=attend_private.role_for(t);path text;expiration date;begin
if action='open'then
 if scope<>'full'then raise exception 'FORBIDDEN';end if;
 select *into d from attend_private.employee_documents where tenant_id=t and employee_id=e and employee_documents.id=doc_id and state='ready';
 if not found then raise exception 'DOCUMENT_NOT_FOUND';end if;return jsonb_build_object('path',d.object_path);
end if;
if not attend_private.can_manage_employee_files(t)or(r='hr'and exists(select from attend_private.employees where tenant_id=t and employees.id=e and payload->>'role'='owner'))then raise exception 'FORBIDDEN';end if;
perform 1 from attend_private.tenants where tenants.id=t for update;
if action='reserve'then
 perform attend_private.require_json(b,array['id','title','category','fileName','size'],array['string','string','string','string','number'],'INVALID_DOCUMENT');
 if length(trim(b->>'title'))not between 1 and 100 or length(b->>'fileName')not between 1 and 160 or b->>'size'!~'^[0-9]+$'or(b->>'size')::numeric not between 1 and 2097152 or b->>'category'not in('contract','identity','insurance','qualification','other')then raise exception 'INVALID_DOCUMENT';end if;
 if (select count(*)from attend_private.employee_documents where tenant_id=t and employee_id=e)>=20 or(select coalesce(sum(size_bytes),0)from attend_private.employee_documents where tenant_id=t)+(b->>'size')::integer>104857600 then raise exception 'DOCUMENT_LIMIT';end if;
 if coalesce(b->>'expiresOn','')<>''then begin expiration:=(b->>'expiresOn')::date;exception when others then raise exception 'INVALID_DOCUMENT';end;end if;
 path:=t::text||'/'||e::text||'/'||doc_id::text||'.pdf';
 insert into attend_private.employee_documents(id,tenant_id,employee_id,title,category,file_name,object_path,size_bytes,expires_on,created_by)values(doc_id,t,e,trim(b->>'title'),b->>'category',b->>'fileName',path,(b->>'size')::integer,expiration,auth.uid());
 return jsonb_build_object('path',path,'id',doc_id);
end if;
select *into d from attend_private.employee_documents where tenant_id=t and employee_id=e and employee_documents.id=doc_id for update;
if not found then raise exception 'DOCUMENT_NOT_FOUND';end if;
if action='complete'then
 if d.state<>'pending'or d.created_by<>auth.uid()or d.created_at<now()-interval '15 minutes'or not exists(select from storage.objects where bucket_id='attend-employee-documents'and name=d.object_path)then raise exception 'INVALID_DOCUMENT';end if;
 update attend_private.employee_documents set state='ready'where employee_documents.id=doc_id;
 insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,e,auth.uid(),'document.added',jsonb_build_object('title',d.title,'category',d.category));
 return '{"ok":true}';
elsif action='remove'then
 update attend_private.employee_documents set state='deleting',deleted_by=auth.uid()where employee_documents.id=doc_id;
 return jsonb_build_object('path',d.object_path,'id',d.id);
else raise exception 'INVALID_DOCUMENT';end if;
end$$;
create function public.hodoory_employee_document(p_tenant uuid,p_employee uuid,p_action text,p_body jsonb)returns jsonb language sql security invoker set search_path='' as $$select attend_private.employee_document(p_tenant,p_employee,p_action,p_body)$$;
revoke all on function attend_private.employee_document(uuid,uuid,text,jsonb),public.hodoory_employee_document(uuid,uuid,text,jsonb)from public,anon;
grant execute on function attend_private.employee_document(uuid,uuid,text,jsonb),public.hodoory_employee_document(uuid,uuid,text,jsonb)to authenticated;
-- Service-only metadata deletion happens AFTER successful physical Storage deletion.
create function attend_private.employee_document_cleanup(ids uuid[])returns jsonb language plpgsql security definer set search_path='' as $$
begin
if ids is null then return(select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',object_path)),'[]')from(select id,object_path from attend_private.employee_documents where state='deleting'or(state='pending'and created_at<now()-interval '15 minutes')order by created_at limit 100)d);end if;
insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)select tenant_id,employee_id,coalesce(deleted_by,created_by),'document.removed',jsonb_build_object('title',title)from attend_private.employee_documents where id=any(ids)and state='deleting';
delete from attend_private.employee_documents where id=any(ids)and(state='deleting'or(state='pending'and created_at<now()-interval '15 minutes'));
return '{"ok":true}';end$$;
create function public.hodoory_employee_document_cleanup(p_ids uuid[]default null)returns jsonb language sql security invoker set search_path='' as $$select attend_private.employee_document_cleanup(p_ids)$$;
revoke all on function attend_private.employee_document_cleanup(uuid[]),public.hodoory_employee_document_cleanup(uuid[])from public,anon,authenticated;
grant execute on function attend_private.employee_document_cleanup(uuid[]),public.hodoory_employee_document_cleanup(uuid[])to service_role;
