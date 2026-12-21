-- FILES_R2_V1 (2026-12-21)
-- Files move to Cloudflare R2 (bucket hodoory-files, key "<bucket>/<path>"). The edge functions
-- write to R2 and record each object here; anything stored before R2 stays in Supabase Storage
-- and is still found. Functions that looked only at storage.objects now look at both.
create table if not exists attend_private.r2_objects(
 bucket text not null check(bucket in('attend-attendance','attend-branding','attend-support','attend-employee-documents')),
 path text not null check(length(path) between 3 and 300),
 tenant_id uuid,
 size_bytes bigint not null default 0 check(size_bytes>=0),
 content_type text,
 created_at timestamptz not null default now(),
 primary key(bucket,path)
);
create index if not exists r2_objects_tenant_idx on attend_private.r2_objects(tenant_id);
alter table attend_private.r2_objects enable row level security;
revoke all on attend_private.r2_objects from public,anon,authenticated;

-- Every stored file of a company, wherever it lives.
create or replace function attend_private.stored_files(t uuid)
 returns table(bucket text,name text,bytes bigint) language sql stable security definer set search_path to ''
as $function$
select o.bucket,o.path,o.size_bytes from attend_private.r2_objects o where o.tenant_id=t
union all
select s.bucket_id,s.name,coalesce((s.metadata->>'size')::bigint,0) from storage.objects s where s.name like t::text||'/%'
$function$;

create or replace function attend_private.file_exists(b text,p text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
select exists(select from attend_private.r2_objects where bucket=b and path=p)
 or exists(select from storage.objects where bucket_id=b and name=p)
$function$;

create or replace function attend_private.files_service(action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare n integer;
begin
 if action='put'then
  insert into attend_private.r2_objects(bucket,path,tenant_id,size_bytes,content_type)
  values(b->>'bucket',b->>'path',nullif(b->>'tenantId','')::uuid,greatest(coalesce((b->>'size')::bigint,0),0),left(b->>'type',80))
  on conflict(bucket,path)do update set size_bytes=excluded.size_bytes,content_type=excluded.content_type,created_at=now();
  return '{"ok":true}';
 end if;
 if action='delete'then
  delete from attend_private.r2_objects where bucket=b->>'bucket'and path in(select jsonb_array_elements_text(coalesce(b->'paths','[]')));
  get diagnostics n=row_count;return jsonb_build_object('deleted',n);
 end if;
 if action='usage'then
  return(select jsonb_build_object('objects',count(*),'bytes',coalesce(sum(size_bytes),0))from attend_private.r2_objects);
 end if;
 raise exception 'INVALID_FILES_ACTION';
end$function$;

create or replace function public.hodoory_files_service(p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.files_service(p_action,coalesce(p_body,'{}'::jsonb))$function$;

-- The same rule as the old Storage read policy, plus the file must belong to the bucket asked for.
create or replace function public.hodoory_media_can_read(p_bucket text, p_path text)
 returns boolean language plpgsql stable security definer set search_path to ''
as $function$
declare k text;begin
 select kind into k from attend_private.media where object_path=p_path;
 if k is null then return false;end if;
 if(case k when 'logo'then 'attend-branding'when 'support'then 'attend-support'else 'attend-attendance'end)<>p_bucket then return false;end if;
 return attend_private.media_read(p_path);
end$function$;

revoke all on function attend_private.stored_files(uuid) from public;
revoke all on function attend_private.file_exists(text,text) from public;
revoke all on function attend_private.files_service(text,jsonb) from public;
revoke all on function public.hodoory_files_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.hodoory_files_service(text,jsonb) to service_role;
grant execute on function attend_private.files_service(text,jsonb) to service_role;
revoke all on function public.hodoory_media_can_read(text,text) from public,anon;
grant execute on function public.hodoory_media_can_read(text,text) to authenticated;

CREATE OR REPLACE FUNCTION attend_private.employee_document(t uuid, e uuid, action text, b jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare scope text:=attend_private.employee_file_scope(t,e);d attend_private.employee_documents;doc_id uuid:=(b->>'id')::uuid;r text:=attend_private.role_for(t);path text;expiration date;begin
if action='open'then
 if scope<>'full'then raise exception 'FORBIDDEN';end if;
 select *into d from attend_private.employee_documents where tenant_id=t and employee_id=e and employee_documents.id=doc_id and state='ready';
 if not found then raise exception 'DOCUMENT_NOT_FOUND';end if;return jsonb_build_object('path',d.object_path);
end if;
if not attend_private.can_manage_employee_files(t)or(r='hr'and exists(select from attend_private.employees where tenant_id=t and employees.id=e and payload->>'role'='owner'))then raise exception 'FORBIDDEN';end if;
perform 1 from attend_private.tenants where tenants.id=t for update;
if action='reserve'then
 -- DOCUMENT_RETRY_V1: the same ID is reusable only for identical content and metadata.
 if b?'contentHash'and coalesce(b->>'contentHash','')!~'^[a-f0-9]{64}$'then raise exception 'INVALID_DOCUMENT';end if;
 select *into d from attend_private.employee_documents where employee_documents.id=doc_id for update;
 if found then
 if d.tenant_id<>t or d.employee_id<>e or d.created_by<>auth.uid()or d.content_hash is null or d.content_hash is distinct from b->>'contentHash'or d.title is distinct from trim(b->>'title')or d.category is distinct from b->>'category'or d.file_name is distinct from b->>'fileName'or d.size_bytes::text is distinct from b->>'size'or coalesce(d.expires_on::text,'')is distinct from coalesce(b->>'expiresOn','')or d.state='deleting'then raise exception 'INVALID_DOCUMENT';end if;
 if d.state='pending'and d.created_at<now()-interval '15 minutes'then raise exception 'INVALID_DOCUMENT';end if;
 return jsonb_build_object('path',d.object_path,'id',d.id,'state',d.state);
 end if;
 
 perform attend_private.require_json(b,array['id','title','category','fileName','size'],array['string','string','string','string','number'],'INVALID_DOCUMENT');
 if length(trim(b->>'title'))not between 1 and 100 or length(b->>'fileName')not between 1 and 160 or b->>'size'!~'^[0-9]+$'or(b->>'size')::numeric not between 1 and 2097152 or b->>'category'not in('contract','identity','insurance','qualification','other')then raise exception 'INVALID_DOCUMENT';end if;
 if (select count(*)from attend_private.employee_documents where tenant_id=t and employee_id=e)>=20 or(select coalesce(sum(size_bytes),0)from attend_private.employee_documents where tenant_id=t)+(b->>'size')::integer>104857600 then raise exception 'DOCUMENT_LIMIT';end if;
 if coalesce(b->>'expiresOn','')<>''then begin expiration:=(b->>'expiresOn')::date;exception when others then raise exception 'INVALID_DOCUMENT';end;end if;
 path:=t::text||'/'||e::text||'/'||doc_id::text||'.pdf';
 insert into attend_private.employee_documents(id,tenant_id,employee_id,title,category,file_name,object_path,size_bytes,expires_on,created_by)values(doc_id,t,e,trim(b->>'title'),b->>'category',b->>'fileName',path,(b->>'size')::integer,expiration,auth.uid());
 update attend_private.employee_documents set content_hash=b->>'contentHash'where employee_documents.id=doc_id;
 return jsonb_build_object('path',path,'id',doc_id,'state','pending');
end if;
select *into d from attend_private.employee_documents where tenant_id=t and employee_id=e and employee_documents.id=doc_id for update;
if not found then raise exception 'DOCUMENT_NOT_FOUND';end if;
if action='complete'then
 if d.state='ready'and d.created_by=auth.uid()then return '{"ok":true}';end if;
 
 if d.state<>'pending'or d.created_by<>auth.uid()or d.created_at<now()-interval '15 minutes'or not attend_private.file_exists('attend-employee-documents',d.object_path)then raise exception 'INVALID_DOCUMENT';end if;
 update attend_private.employee_documents set state='ready'where employee_documents.id=doc_id;
 insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,e,auth.uid(),'document.added',jsonb_build_object('title',d.title,'category',d.category));
 return '{"ok":true}';
elsif action='remove'then
 update attend_private.employee_documents set state='deleting',deleted_by=auth.uid()where employee_documents.id=doc_id;
 return jsonb_build_object('path',d.object_path,'id',d.id);
else raise exception 'INVALID_DOCUMENT';end if;
end$function$;

CREATE OR REPLACE FUNCTION attend_private.retention_service(action text, b jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record;s timestamptz;age interval;st smallint;address text;oid bigint;warned integer:=0;due jsonb:='[]';t uuid;users uuid[];company text;pass integer;remaining integer;counts jsonb:='{}';n integer;
begin
 if action='scan'then
  for r in select id,payload,created_at from attend_private.tenants loop
   if attend_private.is_live(r.id)or attend_private.is_special(r.id)then continue;end if;
   s:=attend_private.retention_stop(r.id);age:=now()-s;
   for st in 1..3 loop
    exit when age<case st when 1 then interval '30 days'when 2 then interval '60 days'else interval '80 days'end;
    continue when exists(select from attend_private.retention_notices where tenant_id=r.id and stop_at=s and stage=st);
    select u.email into address from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=r.id and m.role='owner'order by u.created_at limit 1;
    exit when address is null;
    insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload)
    values(r.id,address,'retention_warning',jsonb_build_object('stage',st,'company',r.payload->>'name','stoppedAt',s,'deleteAt',s+interval '90 days','warningsLeft',3-st))returning id into oid;
    insert into attend_private.retention_notices(tenant_id,stop_at,stage,outbox_id)values(r.id,s,st,oid);
    insert into attend_private.notices(tenant_id,user_id,title,body)
    select r.id,m.user_id,'تنبيه حذف البيانات · Data deletion notice',
     'اشتراك الشركة متوقف. لو ماجدّدتش، كل بيانات الشركة هتتحذف نهائيًا يوم '||to_char((s+interval '90 days')at time zone 'Africa/Cairo','YYYY-MM-DD')||'. · If you do not renew, all company data will be permanently deleted on '||to_char((s+interval '90 days')at time zone 'Africa/Cairo','YYYY-MM-DD')||'.'
    from attend_private.members m where m.tenant_id=r.id and m.role='owner';
    insert into attend_private.audit(tenant_id,event,after_value)values(r.id,'retention.warning',jsonb_build_object('stage',st,'deleteAt',s+interval '90 days'));
    warned:=warned+1;
   end loop;
   if attend_private.retention_due(r.id)then due:=due||to_jsonb(r.id);end if;
  end loop;
  return jsonb_build_object('warned',warned,'due',due);
 end if;

 t:=(b->>'tenant')::uuid;
 if action='plan'then
  if not attend_private.retention_due(t)then raise exception 'NOT_DUE';end if;
  return jsonb_build_object('objects',coalesce((select jsonb_agg(jsonb_build_object('bucket',f.bucket,'name',f.name))from attend_private.stored_files(t)f),'[]'),
   'users',to_jsonb(attend_private.retention_users(t)));
 end if;

 if action='purge'then
  perform 1 from attend_private.tenants where id=t for update;
  if not attend_private.retention_due(t)then raise exception 'NOT_DUE';end if;
  if exists(select from attend_private.stored_files(t))then raise exception 'FILES_REMAIN';end if;
  users:=attend_private.retention_users(t);
  s:=attend_private.retention_stop(t);
  select payload->>'name' into company from attend_private.tenants where id=t;
  -- Accounting record without personal data.
  insert into attend_private.billing_archive(attempt_id,tenant_id,company,receipt_no,purpose,plan,amount_minor,paid_at,period_start,period_end,transaction_id)
  select a.id,t,company,a.receipt_no,a.purpose,a.plan,a.amount_minor,a.applied_at,a.period_start,a.period_end,a.applied_transaction_id
  from attend_private.billing_attempts a where a.tenant_id=t and a.applied_at is not null on conflict do nothing;
  -- Rows linked through another table first.
  delete from attend_private.messages where ticket_id in(select id from attend_private.tickets where tenant_id=t);
  delete from attend_private.saved_cards where tenant_id=t or attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.paymob_transactions where attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.enrollments where attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.push_jobs where user_id=any(users);
  delete from attend_private.push_subscriptions where user_id=any(users);
  -- Every company table, retried until foreign keys allow it.
  for pass in 1..10 loop
   remaining:=0;
   for r in select c.table_name tbl,c.column_name col from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name
    where c.table_schema='attend_private'and x.table_type='BASE TABLE'and c.column_name in('tenant_id','tenant','t')
    and c.table_name not in('tenants','purge_log','billing_archive')order by c.table_name loop
    begin
     execute format('delete from attend_private.%I where %I::text=$1',r.tbl,r.col)using t::text;
     get diagnostics n=row_count;
     if n>0 then counts:=counts||jsonb_build_object(r.tbl,coalesce((counts->>r.tbl)::integer,0)+n);end if;
    exception when foreign_key_violation then remaining:=remaining+1;
    end;
   end loop;
   exit when remaining=0;
  end loop;
  if remaining>0 then raise exception 'PURGE_INCOMPLETE';end if;
  delete from attend_private.tenants where id=t;
  insert into attend_private.purge_log(tenant_id,company,stop_at,detail)values(t,company,s,jsonb_build_object('rows',counts,'users',coalesce(array_length(users,1),0)));
  return jsonb_build_object('ok',true,'users',to_jsonb(users));
 end if;
 raise exception 'INVALID_RETENTION_ACTION';
end$function$;

CREATE OR REPLACE FUNCTION public.hodoory_health(p_tenant uuid, p_event text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text:=attend_private.role_for(p_tenant); n integer; result jsonb;
begin
 if r is null or not attend_private.session_is_current() then raise exception 'FORBIDDEN';end if;
 if p_event is not null then
 if p_event not in ('runtime','promise','write') then raise exception 'EVENT_INVALID';end if;
 insert into attend_private.client_health as c(tenant_id,code,hour_at)values(p_tenant,p_event,date_trunc('hour',now()))
 on conflict(tenant_id,hour_at,code) do update set hits=c.hits+1 where c.hits<10000 returning hits into n;
 if n=3 then
 insert into attend_private.notices(tenant_id,user_id,title,body)select p_tenant,user_id,'تنبيه أعطال · App alert','تكرر خطأ بالتطبيق خلال الساعة الحالية · '||p_event from attend_private.members where tenant_id=p_tenant and role='owner';
 end if;
 if n=1 then delete from attend_private.client_health where tenant_id=p_tenant and hour_at<now()-interval '30 days';end if;
 return '{}'::jsonb;
 end if;
 select jsonb_build_object('sessions',(select jsonb_agg(jsonb_build_object('agent',left(user_agent,100),'since',created_at,'current',id::text=auth.jwt()->>'session_id') order by created_at desc) from auth.sessions where user_id=auth.uid() and (not_after is null or not_after>now()))) into result;
 if r in ('owner','platform_owner') then
 result:=result||jsonb_build_object('errors',(select coalesce(sum(hits),0) from attend_private.client_health where tenant_id=p_tenant and hour_at>=date_trunc('hour',now())-interval '23 hours'),
 'storage',(select jsonb_object_agg(bucket,bytes) from(select f.bucket,sum(f.bytes) bytes from attend_private.stored_files(p_tenant)f group by f.bucket)x),
 'changes',(select jsonb_agg(x) from(select created_at,event,before_value,after_value from attend_private.audit where tenant_id=p_tenant and event='staff.access.changed' order by created_at desc limit 20)x));
 end if;
 return result;
end$function$;
