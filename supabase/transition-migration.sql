-- Internal company membership and imported credentials are never client writable.
create table attend_private.internal_companies(tenant_id uuid primary key references attend_private.tenants(id),owner_id uuid not null references auth.users(id),created_at timestamptz not null default now());
create table attend_private.transition_import_rows(tenant_id uuid not null references attend_private.tenants(id),source_table text not null,source_id text not null,payload jsonb not null,primary key(tenant_id,source_table,source_id));
create table attend_private.transition_salary_history(tenant_id uuid not null,employee_id uuid not null,month text not null,amount numeric not null,primary key(tenant_id,employee_id,month),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create table attend_private.transition_users(tenant_id uuid not null,employee_id uuid not null,source_id text not null,email text not null,target_user_id uuid references auth.users(id),password_hash text,salt text,password_fingerprint text,migrated_at timestamptz,lease uuid,leased_at timestamptz,primary key(tenant_id,employee_id),unique(email),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create table attend_private.transition_photos(tenant_id uuid not null,source_id text not null,employee_id uuid not null,day date not null,kind text not null,object_path text,state text not null default 'pending',primary key(tenant_id,source_id),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
alter table attend_private.internal_companies enable row level security;
alter table attend_private.transition_import_rows enable row level security;
alter table attend_private.transition_salary_history enable row level security;
alter table attend_private.transition_users enable row level security;
alter table attend_private.transition_photos enable row level security;
revoke all on attend_private.internal_companies,attend_private.transition_import_rows,attend_private.transition_salary_history,attend_private.transition_users,attend_private.transition_photos from public,anon,authenticated;

create or replace function attend_private.is_live(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select exists(select from attend_private.internal_companies where tenant_id=t)or(select (payload->>'expiresAt')::timestamptz+case when payload->>'billingStatus'='trial'then interval '0 days'else interval '3 days'end>now()from attend_private.tenants where id=t)
$$;
create or replace function attend_private.identity()returns jsonb language plpgsql security definer set search_path='' as $$
declare pr text;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
pr:=attend_private.platform_role();
return jsonb_build_object('role',coalesce(pr,'customer'),'companies',case when pr='platform_owner'then(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.payload->>'name','plan',t.payload->>'plan')order by t.created_at desc),'[]')from attend_private.tenants t where not exists(select from attend_private.internal_companies i where i.tenant_id=t.id))else'[]'::jsonb end,
'internalCompany',(select jsonb_build_object('id',t.id,'name',t.payload->>'name')from attend_private.internal_companies i join attend_private.tenants t on t.id=i.tenant_id where i.owner_id=auth.uid()order by i.created_at limit 1));end$$;
create function attend_private.transition_salary(t uuid,e uuid,mon text)returns numeric language sql stable security definer set search_path='' as $$
select coalesce((select amount from attend_private.transition_salary_history where tenant_id=t and employee_id=e and month<=mon order by month desc limit 1),(select case when payload?'legacyId'then 0 else(payload->>'salary')::numeric end from attend_private.employees where tenant_id=t and id=e),0)
$$;
create function attend_private.transition_operations(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id join attend_private.internal_companies i on i.tenant_id=m.tenant_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->>'legacyRole'='head_of_operations'and(e.payload->>'active')::boolean)
$$;
revoke all on function attend_private.transition_salary(uuid,uuid,text),attend_private.transition_operations(uuid)from public,anon,authenticated;

-- Patch the current workspace in place, retaining all installed HR/report extensions.
do $$declare def text;begin
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
if position('TRANSITION_MIGRATION_V1'in def)=0 then
 def:=replace(def,'r=''manager''and payload->>''branchId''=bid::text','r=''manager''and (payload->>''branchId''=bid::text or attend_private.transition_operations(t))');
 def:=replace(def,'r=''manager''and employee_id in(select id from attend_private.employees where tenant_id=t and payload->>''branchId''=bid::text)','r=''manager''and employee_id in(select id from attend_private.employees where tenant_id=t and (payload->>''branchId''=bid::text or attend_private.transition_operations(t)))');
 def:=replace(def,'or id=bid','or id=bid or attend_private.transition_operations(t)');
 def:=replace(def,'return outjson;',E'-- TRANSITION_MIGRATION_V1\nif exists(select from attend_private.internal_companies where tenant_id=t)then\n outjson:=jsonb_set(outjson,''{company}'',(outjson->''company'')||jsonb_build_object(''billingStatus'',''exempt'',''subscriptionExempt'',true));\n outjson:=jsonb_set(outjson,''{employees}'',coalesce((select jsonb_agg(case when r in(''owner'',''platform_owner'',''hr'')or r=''employee''and x->>''id''=emp::text then x||jsonb_build_object(''salary'',attend_private.transition_salary(t,(x->>''id'')::uuid,nowmonth))else x end)from jsonb_array_elements(outjson->''employees'')x),''[]''));\n if attend_private.transition_operations(t)then\n outjson:=jsonb_set(outjson,''{me}'',(outjson->''me'')||jsonb_build_object(''operationsViewer'',true));\n outjson:=jsonb_set(outjson,''{employees}'',coalesce((select jsonb_agg(x-''salary''-''leaveBalance''-''permissionBalance''-''leaveAllowanceBase''-''permissionAllowanceBase''-''requestException''-''leaveConsumed''-''permissionConsumed'')from jsonb_array_elements(outjson->''employees'')x),''[]''));\n outjson:=jsonb_set(outjson,''{records}'',coalesce((select jsonb_agg(x-''deduction''-''calculationSalary''-''overtime''-''policy'')from jsonb_array_elements(outjson->''records'')x),''[]''));\n end if;\nend if;\nreturn outjson;');
 execute def;
end if;end$$;
-- Historical salaries must be identical in SQL payroll and natural-language reports.
do $$declare def text;begin
select pg_get_functiondef('attend_private.ask_payroll(uuid,date,date,uuid,uuid)'::regprocedure)into def;
def:=replace(def,'(e.payload->>''salary'')::numeric base','case when exists(select from attend_private.internal_companies where tenant_id=t)then attend_private.transition_salary(t,e.id,m)else(e.payload->>''salary'')::numeric end base');execute def;
select pg_get_functiondef('attend_private.freeze_payroll(uuid,text)'::regprocedure)into def;
def:=replace(def,'base:=(e.payload->>''salary'')::numeric;','base:=case when exists(select from attend_private.internal_companies where tenant_id=t)then attend_private.transition_salary(t,e.id,mon)else(e.payload->>''salary'')::numeric end;');execute def;
end$$;

create function attend_private.transition_service(action text,body jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare row attend_private.transition_users;u auth.users;target uuid;t uuid;n int;k text;token uuid;begin
if action='authorize'then return to_jsonb(coalesce(length(body->>'key')>40 and body->>'key'=(select payload->>'key'from attend_private.worker_config where key='transition-migration'),false));
elsif action='pending'then return(select coalesce(jsonb_agg(jsonb_build_object('tenantId',x.tenant_id,'employeeId',x.employee_id,'email',x.email,'name',e.payload->>'name','existingUserId',(select au.id from auth.users au where lower(au.email)=x.email and au.email_confirmed_at is not null))),'[]')from(select *from attend_private.transition_users where target_user_id is null order by email limit 10)x join attend_private.employees e on e.id=x.employee_id and e.tenant_id=x.tenant_id);
elsif action='attach'then
 select *into row from attend_private.transition_users where employee_id=(body->>'employeeId')::uuid for update;if row.employee_id is null then raise exception 'NOT_FOUND';end if;
 select *into u from auth.users where id=(body->>'userId')::uuid and lower(email)=row.email and email_confirmed_at is not null;if u.id is null then raise exception 'INVALID_IDENTITY';end if;
 if row.target_user_id is not null and row.target_user_id<>u.id then raise exception 'ALREADY_LINKED';end if;
 update attend_private.transition_users set target_user_id=u.id,password_fingerprint=u.encrypted_password where employee_id=row.employee_id;
 update attend_private.employees set payload=payload||jsonb_build_object('userId',u.id)where id=row.employee_id and tenant_id=row.tenant_id;
 insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)select row.tenant_id,u.id,e.id,e.payload->>'role',(e.payload->>'branchId')::uuid from attend_private.employees e where e.id=row.employee_id on conflict(tenant_id,user_id)do nothing;return '{"ok":true}';
elsif action='credentials'then
 foreach k in array array[body->>'emailKey',body->>'ipKey']loop
 if k!~'^[a-f0-9]{64}$'then raise exception 'INVALID_RATE_KEY';end if;
 insert into attend_private.portal_rate_limits values('migration:'||k,1,now()+interval '15 minutes')on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '15 minutes'else attend_private.portal_rate_limits.expires_at end returning hits into n;
 if n>(case when k=body->>'emailKey'then 10 else 100 end)then return '{"limited":true}';end if;
 end loop;
 select m.*into row from attend_private.transition_users m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id join auth.users au on au.id=m.target_user_id where m.email=lower(trim(body->>'email'))and m.migrated_at is null and m.password_hash is not null and coalesce((e.payload->>'active')::boolean,false)and au.encrypted_password is not distinct from m.password_fingerprint;
 if row.employee_id is null then return null;end if;
 return jsonb_build_object('tenantId',row.tenant_id,'employeeId',row.employee_id,'userId',row.target_user_id,'passwordHash',row.password_hash,'salt',row.salt);
elsif action='lease'then
 token:=gen_random_uuid();update attend_private.transition_users m set lease=token,leased_at=now()where employee_id=(body->>'employeeId')::uuid and migrated_at is null and(leased_at is null or leased_at<now()-interval '1 minute')and password_fingerprint is not distinct from(select encrypted_password from auth.users where id=m.target_user_id)returning *into row;
 if row.employee_id is null then return null;end if;return to_jsonb(token);
elsif action='complete'then
 update attend_private.transition_users set migrated_at=now(),password_hash=null,salt=null,password_fingerprint=null,lease=null,leased_at=null where employee_id=(body->>'employeeId')::uuid and lease=(body->>'lease')::uuid;return '{"ok":true}';
elsif action='release'then update attend_private.transition_users set lease=null,leased_at=null where employee_id=(body->>'employeeId')::uuid and lease=(body->>'lease')::uuid;return '{"ok":true}';
elsif action='photo.pending'then return(select coalesce(jsonb_agg(to_jsonb(x)),'[]')from(select *from attend_private.transition_photos where state='pending'order by source_id limit 12)x);
elsif action='photo.done'then
 update attend_private.transition_photos set state=body->>'state',object_path=body->>'path'where source_id=body->>'sourceId';
 if body->>'state'='copied'then
 insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at,used_at)select m.tenant_id,m.target_user_id,m.employee_id,body->>'path',body->>'kind',now()+interval '72 hours',now()from attend_private.transition_users m where m.tenant_id=(body->>'tenantId')::uuid and m.employee_id=(body->>'employeeId')::uuid on conflict(object_path)do nothing;
 end if;
 if body->>'state'='copied'and body->>'kind'='in'then update attend_private.records set payload=payload||jsonb_build_object('photoPath',body->>'path','photoExpiresAt',now()+interval '72 hours')where tenant_id=(body->>'tenantId')::uuid and employee_id=(body->>'employeeId')::uuid and day=(body->>'day')::date;end if;return '{"ok":true}';
elsif action='source.config'then return(select payload from attend_private.worker_config where key='transition-migration');
end if;raise exception 'UNKNOWN_ACTION';end$$;
create function public.hodoory_transition_service(p_action text,p_body jsonb default '{}')returns jsonb language sql security invoker set search_path='' as $$select attend_private.transition_service(p_action,p_body)$$;
revoke all on function attend_private.transition_service(text,jsonb),public.hodoory_transition_service(text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.transition_service(text,jsonb),public.hodoory_transition_service(text,jsonb)to service_role;

create function attend_private.transition_salary_changed()returns trigger language plpgsql security definer set search_path='' as $$begin
if new.payload->'salary'is distinct from old.payload->'salary'and exists(select from attend_private.internal_companies where tenant_id=new.tenant_id)then
insert into attend_private.transition_salary_history(tenant_id,employee_id,month,amount)values(new.tenant_id,new.id,to_char(now()at time zone'Africa/Cairo','YYYY-MM'),(new.payload->>'salary')::numeric)on conflict(tenant_id,employee_id,month)do update set amount=excluded.amount;
end if;return new;end$$;
revoke all on function attend_private.transition_salary_changed()from public,anon,authenticated;
create trigger transition_salary_history_changed after update of payload on attend_private.employees for each row execute function attend_private.transition_salary_changed();
-- Management accounts in the source are attendance-exempt and read only.
do $$declare def text;begin
select pg_get_functiondef('attend_private.employee_policy(uuid,uuid,date)'::regprocedure)into def;
def:=replace(def,'p:=coalesce(',E'if exists(select from attend_private.internal_companies i join attend_private.employees x on x.tenant_id=i.tenant_id where i.tenant_id=t and x.id=e and x.payload->>''legacyRole''in(''head_of_operations'',''branch_manager'',''admin''))then\n return coalesce(attend_private.policy_for(t,d),(select payload->''policy''from attend_private.tenants where id=t))||jsonb_build_object(''absenceUnits'',0,''lateMode'',''fixed'',''fixedPenalty'',0);end if;\np:=coalesce(');execute def;
select pg_get_functiondef('attend_private.employee_file_scope(uuid,uuid)'::regprocedure)into def;
def:=replace(def,'begin',E'begin\nif attend_private.transition_operations(t)and exists(select from attend_private.employees where tenant_id=t and id=e)then return ''work'';end if;');execute def;
end$$;

create function attend_private.transition_sales_context(t uuid,mon text)returns jsonb language plpgsql security definer set search_path='' as $$
declare r text;begin
r:=attend_private.role_for(t);if r is null or not exists(select from attend_private.internal_companies where tenant_id=t)then raise exception 'FORBIDDEN';end if;
if mon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'then raise exception 'INVALID_MONTH';end if;
return jsonb_build_object('tenantId',t,'month',mon,'scope',case when r in('owner','platform_owner')then'all'else'own'end,'email',(select lower(email)from auth.users where id=auth.uid()),'refresh',not exists(select from attend_private.worker_runs where job='transition-sales:'||t::text||':'||mon and at>now()-interval '60 seconds'));
end$$;
create function public.hodoory_transition_sales_context(p_tenant uuid,p_month text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.transition_sales_context(p_tenant,p_month)$$;
revoke all on function attend_private.transition_sales_context(uuid,text),public.hodoory_transition_sales_context(uuid,text)from public,anon;
grant execute on function attend_private.transition_sales_context(uuid,text),public.hodoory_transition_sales_context(uuid,text)to authenticated;

create function attend_private.transition_sales_apply(t uuid,mon text,accounts jsonb)returns void language plpgsql security definer set search_path='' as $$
declare a jsonb;e attend_private.employees;delta numeric;aid uuid;begin
if not exists(select from attend_private.internal_companies where tenant_id=t)then raise exception 'FORBIDDEN';end if;
for a in select *from jsonb_array_elements(accounts)loop
select *into e from attend_private.employees where tenant_id=t and payload->>'legacyRole'='sales'and lower(payload->>'email')=lower(a->>'email');if e.id is null then continue;end if;
if(a->>'balance')::numeric<>(a->>'total')::numeric-(a->>'paid')::numeric or(a->>'base')::numeric<0 then raise exception 'INVALID_SALES_DATA';end if;
insert into attend_private.transition_salary_history values(t,e.id,mon,(a->>'base')::numeric/100)on conflict(tenant_id,employee_id,month)do update set amount=excluded.amount;
if mon=to_char(now()at time zone'Africa/Cairo','YYYY-MM')then update attend_private.employees set payload=payload||jsonb_build_object('salary',(a->>'base')::numeric/100)where id=e.id;end if;
delta:=((a->>'balance')::numeric-(a->>'base')::numeric)/100;
select id into aid from attend_private.adjustments where tenant_id=t and employee_id=e.id and month=mon and payload->'legacySales'='true'::jsonb limit 1;
aid:=coalesce(aid,md5(t::text||':sales:'||e.id::text||':'||mon)::uuid);
insert into attend_private.adjustments(id,tenant_id,employee_id,month,payload)values(aid,t,e.id,mon,jsonb_build_object('kind',case when delta>=0 then'bonus'else'deduction'end,'mode','cash','value',abs(delta),'amount',abs(delta),'reason','مستحقات السيلز والعمولات والمدفوعات — من نظام السيلز','legacySales',true))on conflict(id)do update set payload=excluded.payload;
end loop;
insert into attend_private.worker_runs(job,ok,detail)values('transition-sales:'||t::text||':'||mon,true,'{}');
end$$;
create function public.hodoory_transition_sales_apply(p_tenant uuid,p_month text,p_accounts jsonb)returns void language sql security invoker set search_path='' as $$select attend_private.transition_sales_apply(p_tenant,p_month,p_accounts)$$;
revoke all on function attend_private.transition_sales_apply(uuid,text,jsonb),public.hodoory_transition_sales_apply(uuid,text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.transition_sales_apply(uuid,text,jsonb),public.hodoory_transition_sales_apply(uuid,text,jsonb)to service_role;
-- Imported photos use the same 72-hour lifecycle and normal capture limits.

