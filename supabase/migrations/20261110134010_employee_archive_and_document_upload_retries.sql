-- Preserve former employees and their historical accounting; never physically delete.
alter table attend_private.employee_documents add column if not exists content_hash text;
create or replace function attend_private.archive_employee(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare target attend_private.employees;r text:=attend_private.role_for(t);reason text:=trim(coalesce(c->>'reason',''));begin
if not attend_private.can_manage_employee_files(t)then raise exception 'FORBIDDEN';end if;
select *into target from attend_private.employees where tenant_id=t and id=(c->>'employeeId')::uuid for update;
if not found then raise exception 'EMPLOYEE_NOT_FOUND';end if;
if target.payload->>'role'='owner'then raise exception 'OWNER_PROTECTED';end if;
if r='hr'and target.payload->>'role'='hr'then raise exception 'FORBIDDEN';end if;
if length(reason)not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
if target.payload->>'archivedAt'is not null then raise exception 'EMPLOYEE_ARCHIVED';end if;
if jsonb_typeof(c->'expectedEmployee')is distinct from'object'or(target.payload-'userId')is distinct from((c->'expectedEmployee')-'id'-'userId')then raise exception 'STALE_EMPLOYEE';end if;
update attend_private.employees set payload=payload||jsonb_build_object('active',false,'archivedAt',now(),'archiveReason',reason,'archivedBy',auth.uid())where tenant_id=t and id=target.id;
insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,target.id,auth.uid(),'employee.archived',jsonb_build_object('reason',reason));
return '{"ok":true}';end$$;
revoke all on function attend_private.archive_employee(uuid,jsonb)from public,anon,authenticated;
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 if position('EMPLOYEE_ARCHIVE_V1'in def)=0 then
 anchor:=$f$if exists(select from attend_private.employees where id=rid and tenant_id<>t)then raise exception 'FORBIDDEN';end if;$f$;
 if position(anchor in def)=0 then raise exception 'ARCHIVE_SAVE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,anchor||$n$
 -- EMPLOYEE_ARCHIVE_V1: a regular edit must never silently reactivate former staff.
 if old->>'archivedAt'is not null then raise exception 'EMPLOYEE_ARCHIVED';end if;
 $n$);
 anchor:=$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$;
 if position(anchor in def)=0 then raise exception 'ARCHIVE_COMMAND_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$elsif kind='employee.archive'then result:=attend_private.archive_employee(t,c);
 else raise exception 'UNKNOWN_COMMAND';end if;$n$);execute def;
 end if;
 -- Termination reasons are staff-only; branch managers keep historical employee IDs.
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);
 anchor:='return outjson;end';
 if position('EMPLOYEE_ARCHIVE_PRIVACY_V1'in def)=0 then
 if position(anchor in def)=0 then raise exception 'ARCHIVE_WORKSPACE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$-- EMPLOYEE_ARCHIVE_PRIVACY_V1
 if r not in('owner','platform_owner','hr')and outjson?'employees'then
 outjson:=jsonb_set(outjson,'{employees}',coalesce((select jsonb_agg(e-'archiveReason'-'archivedBy')from jsonb_array_elements(outjson->'employees')e),'[]'::jsonb));end if;
 return outjson;end$n$);execute def;end if;
 -- Managers may read historical work details but not staff termination reasons.
 def:=pg_get_functiondef('attend_private.employee_file_read(uuid,uuid)'::regprocedure);
 def:=replace(def,$f$core:=core-'salary'$f$,$n$core:=core-'archiveReason'-'archivedBy'-'salary'$n$);execute def;
 -- Stable document IDs make retries safe after an uploaded response is lost.
 def:=pg_get_functiondef('attend_private.employee_document(uuid,uuid,text,jsonb)'::regprocedure);
 if position('DOCUMENT_RETRY_V1'in def)=0 then
 anchor:=$f$if action='reserve'then$f$;
 def:=replace(def,anchor,anchor||$n$
 -- DOCUMENT_RETRY_V1: the same ID is reusable only for identical content and metadata.
 if b?'contentHash'and coalesce(b->>'contentHash','')!~'^[a-f0-9]{64}$'then raise exception 'INVALID_DOCUMENT';end if;
 select *into d from attend_private.employee_documents where employee_documents.id=doc_id for update;
 if found then
 if d.tenant_id<>t or d.employee_id<>e or d.created_by<>auth.uid()or d.content_hash is null or d.content_hash is distinct from b->>'contentHash'or d.title is distinct from trim(b->>'title')or d.category is distinct from b->>'category'or d.file_name is distinct from b->>'fileName'or d.size_bytes::text is distinct from b->>'size'or coalesce(d.expires_on::text,'')is distinct from coalesce(b->>'expiresOn','')or d.state='deleting'then raise exception 'INVALID_DOCUMENT';end if;
 if d.state='pending'and d.created_at<now()-interval '15 minutes'then raise exception 'INVALID_DOCUMENT';end if;
 return jsonb_build_object('path',d.object_path,'id',d.id,'state',d.state);
 end if;
 $n$);
 anchor:=$f$return jsonb_build_object('path',path,'id',doc_id);$f$;
 if position(anchor in def)=0 then raise exception 'DOCUMENT_RETRY_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,$n$update attend_private.employee_documents set content_hash=b->>'contentHash'where employee_documents.id=doc_id;
 return jsonb_build_object('path',path,'id',doc_id,'state','pending');$n$);
 anchor:=$f$if action='complete'then$f$;
 def:=replace(def,anchor,anchor||$n$
 if d.state='ready'and d.created_by=auth.uid()then return '{"ok":true}';end if;
 $n$);execute def;
 end if;
end$patch$;
