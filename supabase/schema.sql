-- Apply only to a NEW dedicated Supabase project after its identity is verified.
-- Production state lives in a non-exposed schema. Public RPC wrappers are invokers.
create schema if not exists attend_private;
revoke all on schema attend_private from public,anon;
grant usage on schema attend_private to authenticated,service_role;
create table attend_private.tenants(id uuid primary key default gen_random_uuid(),payload jsonb not null,created_at timestamptz not null default now());
create table attend_private.policy_versions(tenant_id uuid not null references attend_private.tenants(id),effective_from date not null,payload jsonb not null,primary key(tenant_id,effective_from));
create table attend_private.members(tenant_id uuid not null references attend_private.tenants(id),user_id uuid not null references auth.users(id),employee_id uuid,role text not null check(role in('owner','manager','employee')),branch_id uuid,primary key(tenant_id,user_id));
create index attend_members_user on attend_private.members(user_id,tenant_id);
create table attend_private.platform_staff(user_id uuid primary key references auth.users(id),role text not null check(role in('platform_owner','support')),active boolean not null default true);
create unique index one_platform_owner on attend_private.platform_staff(role) where role='platform_owner' and active;
create table attend_private.employees(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),payload jsonb not null,unique(tenant_id,id));
create index attend_employees_tenant on attend_private.employees(tenant_id);
create unique index attend_employee_email on attend_private.employees(tenant_id,lower(payload->>'email'));
create table attend_private.branches(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),payload jsonb not null,unique(tenant_id,id));
create index attend_branches_tenant on attend_private.branches(tenant_id);
create table attend_private.records(id uuid primary key default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,day date not null,payload jsonb not null,foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id),unique(tenant_id,employee_id,day));
create index attend_records_month on attend_private.records(tenant_id,day,employee_id);
create table attend_private.requests(id uuid primary key default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,payload jsonb not null,created_at timestamptz not null default now(),foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id));
create index attend_requests_tenant on attend_private.requests(tenant_id,created_at desc);
create table attend_private.adjustments(id uuid primary key default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,month text not null,payload jsonb not null,foreign key(tenant_id,employee_id) references attend_private.employees(tenant_id,id));
create index attend_adjustments_month on attend_private.adjustments(tenant_id,month,employee_id);
create table attend_private.closed_payroll(tenant_id uuid not null references attend_private.tenants(id),month text not null,employee_id uuid not null references attend_private.employees(id),payload jsonb not null,primary key(tenant_id,month,employee_id));
create table attend_private.month_locks(tenant_id uuid references attend_private.tenants(id),month text not null,primary key(tenant_id,month));
create table attend_private.tickets(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),creator_id uuid not null references auth.users(id),subject text not null,status text not null default 'open' check(status in('open','active','resolved')),assigned_to uuid references auth.users(id),created_at timestamptz not null default now());
create index attend_tickets_tenant on attend_private.tickets(tenant_id,created_at desc);
create table attend_private.messages(id uuid primary key default gen_random_uuid(),ticket_id uuid not null references attend_private.tickets(id),user_id uuid not null references auth.users(id),author text not null check(author in('customer','support')),name text not null,body text not null check(length(body) between 1 and 4000),created_at timestamptz not null default now());
create index attend_messages_ticket on attend_private.messages(ticket_id,created_at);
create table attend_private.notices(id uuid primary key default gen_random_uuid(),tenant_id uuid references attend_private.tenants(id),user_id uuid references auth.users(id),title text not null,body text not null,read_at timestamptz,created_at timestamptz not null default now());
create index attend_notices_user on attend_private.notices(user_id,created_at desc);
create table attend_private.audit(id bigint generated always as identity primary key,tenant_id uuid references attend_private.tenants(id),actor_id uuid references auth.users(id),event text not null,before_value jsonb,after_value jsonb,created_at timestamptz not null default now());
create index attend_audit_tenant on attend_private.audit(tenant_id,created_at desc);
create table attend_private.receipts(tenant_id uuid not null references attend_private.tenants(id),request_id uuid not null,actor_id uuid not null,payload jsonb not null,result jsonb not null,created_at timestamptz not null default now(),primary key(tenant_id,request_id));
create table attend_private.media(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),user_id uuid not null,employee_id uuid not null,object_path text not null unique,kind text not null check(kind in('in','out','support','logo')),expires_at timestamptz,used_at timestamptz,created_at timestamptz not null default now());
create index attend_media_expiry on attend_private.media(expires_at) where expires_at is not null;
create table attend_private.push_subscriptions(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),endpoint text not null unique,keys jsonb not null,created_at timestamptz not null default now());
create table attend_private.push_jobs(id bigint generated always as identity primary key,user_id uuid not null,title text not null,body text not null,path text not null default '/',attempts int not null default 0,sent_at timestamptz,created_at timestamptz not null default now());
create table attend_private.payment_events(provider text not null,event_id text not null,tenant_id uuid not null references attend_private.tenants(id),amount_minor bigint not null,currency text not null,created_at timestamptz not null default now(),primary key(provider,event_id));
-- Defense in depth: no direct client grants; RLS remains enabled on all data tables.
do $$declare r record;begin for r in select tablename from pg_tables where schemaname='attend_private' loop execute format('alter table attend_private.%I enable row level security',r.tablename);end loop;end$$;
revoke all on all tables in schema attend_private from public,anon,authenticated;
revoke all on all sequences in schema attend_private from public,anon,authenticated;

create function attend_private.platform_role()returns text language sql stable security definer set search_path='' as $$select role from attend_private.platform_staff where user_id=(select auth.uid()) and active$$;
create function attend_private.role_for(t uuid)returns text language sql stable security definer set search_path='' as $$select coalesce((select role from attend_private.platform_staff where user_id=(select auth.uid()) and active and role='platform_owner'),(select m.role from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id where m.tenant_id=t and m.user_id=(select auth.uid())and(e.payload->>'active')::boolean))$$;
create function attend_private.is_live(t uuid)returns boolean language sql stable security definer set search_path='' as $$select (payload->>'expiresAt')::timestamptz+interval '3 days'>now() from attend_private.tenants where id=t$$;
create function attend_private.require_owner(t uuid)returns void language plpgsql security definer set search_path='' as $$begin if auth.uid() is null or coalesce(attend_private.role_for(t),'') not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;end$$;
create function attend_private.policy_for(t uuid,d date)returns jsonb language sql stable security definer set search_path='' as $$select payload from attend_private.policy_versions where tenant_id=t and effective_from<=d order by effective_from desc limit 1$$;
create function attend_private.minute(v text)returns int language plpgsql immutable set search_path='' as $$begin if v is null or v!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'then raise exception 'INVALID_TIME';end if;return split_part(v,':',1)::int*60+split_part(v,':',2)::int;end$$;
create function attend_private.valid_policy(p jsonb)returns void language plpgsql set search_path='' as $$declare x jsonb;begin
if p is null or not p ?& array['start','end','weekdays','grace','lateMode','tiers','minuteRate','fixedPenalty','dayDivisor','absenceUnits','permissionHours','leaveDays','overtimeEnabled','overtimeAfter','overtimeFactor','overtimeApproval','timezone','currency','effectiveFrom']then raise exception 'INVALID_POLICY';end if;
if attend_private.minute(p->>'start')>=attend_private.minute(p->>'end')then raise exception 'INVALID_SHIFT';end if;
if jsonb_array_length(p->'weekdays')not between 1 and 7 then raise exception 'INVALID_WORKDAYS';end if;
if exists(select from jsonb_array_elements_text(p->'weekdays')d where d::int not between 0 and 6)or(select count(*)<>count(distinct value)from jsonb_array_elements(p->'weekdays'))then raise exception 'INVALID_WORKDAYS';end if;
if p->>'lateMode' not in('tiers','minute','fixed')or(p->>'dayDivisor')::numeric not between 1 and 31 or(p->>'grace')::numeric not between 0 and 120 or(p->>'overtimeFactor')::numeric not between 0 and 5 then raise exception 'INVALID_POLICY';end if;
foreach x in array array[p->'grace',p->'dayDivisor',p->'overtimeFactor',p->'minuteRate',p->'fixedPenalty',p->'absenceUnits',p->'leaveDays',p->'permissionHours',p->'overtimeAfter'] loop if x is null or jsonb_typeof(x)<>'number' or x::text::numeric<0 then raise exception 'INVALID_POLICY';end if;end loop;
if not exists(select from pg_timezone_names where name=p->>'timezone')or p->>'currency'!~'^[A-Z]{3}$'then raise exception 'INVALID_POLICY';end if;
if jsonb_array_length(p->'tiers') not between 1 and 10 then raise exception 'INVALID_POLICY';end if;
for x in select * from jsonb_array_elements(p->'tiers')loop if(x->>'after')::numeric<0 or(x->>'units')::numeric not between 0 and 3 then raise exception 'INVALID_POLICY';end if;end loop;
end$$;
create function attend_private.calculate(p jsonb,salary numeric,it text,ot text,allowed int default null)returns jsonb language plpgsql immutable set search_path='' as $$declare startm int:=coalesce(allowed,attend_private.minute(p->>'start'));actual int:=attend_private.minute(it);late int;ded numeric:=0;units numeric:=0;overpay numeric:=0;endm int:=attend_private.minute(p->>'end');begin
late:=greatest(0,actual-startm-(p->>'grace')::int);
if p->>'lateMode'='minute'then ded:=late*(p->>'minuteRate')::numeric;elsif p->>'lateMode'='fixed'then if late>0 then ded:=(p->>'fixedPenalty')::numeric;end if;else select(x->>'units')::numeric into units from jsonb_array_elements(p->'tiers')x where actual-startm>=greatest((p->>'grace')::int,(x->>'after')::int)order by(x->>'after')::int desc limit 1;ded:=salary/(p->>'dayDivisor')::numeric*coalesce(units,0);end if;
if ot<>''then if attend_private.minute(ot)<actual then raise exception 'INVALID_DEPARTURE';end if;if(p->>'overtimeEnabled')::boolean and attend_private.minute(ot)-endm>=(p->>'overtimeAfter')::int then overpay:=(attend_private.minute(ot)-endm)/60.0*(salary/(p->>'dayDivisor')::numeric/((endm-attend_private.minute(p->>'start'))/60.0))*(p->>'overtimeFactor')::numeric;end if;end if;
return jsonb_build_object('lateMinutes',greatest(0,actual-startm),'deduction',round(ded,2),'overtime',round(overpay,2));end$$;
create function attend_private.unlocked(t uuid,d text)returns void language plpgsql security definer set search_path='' as $$begin if exists(select from attend_private.month_locks where tenant_id=t and month=left(d,7))then raise exception 'MONTH_CLOSED';end if;end$$;

create function attend_private.onboard(n text,plan text)returns uuid language plpgsql security definer set search_path='' as $$declare t uuid;b uuid:=gen_random_uuid();e uuid:=gen_random_uuid();p jsonb;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;if plan not in('standard','premium')or length(trim(n))not between 1 and 80 then raise exception 'INVALID_COMPANY';end if;
perform pg_advisory_xact_lock(hashtext(auth.uid()::text));if exists(select from attend_private.members where user_id=auth.uid() and role='owner')then raise exception 'COMPANY_ALREADY_EXISTS';end if;
p:='{"start":"09:00","end":"17:00","weekdays":[0,1,2,3,4],"grace":10,"lateMode":"tiers","tiers":[{"after":5,"units":0.25},{"after":20,"units":0.5},{"after":60,"units":1}],"minuteRate":0,"fixedPenalty":0,"dayDivisor":30,"absenceUnits":1,"permissionHours":4,"leaveDays":21,"overtimeEnabled":false,"overtimeAfter":30,"overtimeFactor":1.5,"overtimeApproval":true,"timezone":"Africa/Cairo","currency":"EGP"}'::jsonb;
p:=p||jsonb_build_object('effectiveFrom',current_date);
insert into attend_private.tenants(payload)values(jsonb_build_object('name',trim(n),'logo','','theme','gold','plan',plan,'expiresAt','2000-01-01T00:00:00Z','setupDone',false,'policy',p,'regulationsAr','','regulationsEn','','revision',0))returning id into t;
insert into attend_private.policy_versions values(t,current_date,p);
insert into attend_private.branches(id,tenant_id,payload)values(b,t,jsonb_build_object('name','Main branch','lat',0,'lng',0,'radius',100));
insert into attend_private.employees(id,tenant_id,payload)values(e,t,jsonb_build_object('name',trim(n),'email',(select email from auth.users where id=auth.uid()),'title','CEO','branchId',b,'role','owner','salary',0,'leaveBalance',21,'permissionBalance',4,'active',true,'userId',auth.uid()));
insert into attend_private.members values(t,auth.uid(),e,'owner',b);return t;
end$$;
create function public.attend_onboard(p_name text,p_plan text)returns uuid language sql security invoker set search_path='' as $$select attend_private.onboard(p_name,p_plan)$$;

create function attend_private.workspace(t uuid,mon text)returns jsonb language plpgsql security definer set search_path='' as $$declare r text;pr text:=attend_private.platform_role();c jsonb;me attend_private.members;emp uuid;bid uuid;outjson jsonb;nowmonth text;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
if t is null then select tenant_id into t from attend_private.members where user_id=auth.uid()limit 1;if t is null and pr='support'then select tenant_id into t from attend_private.tickets where assigned_to=auth.uid()or assigned_to is null order by created_at desc limit 1;end if;if t is null and pr='platform_owner'then select id into t from attend_private.tenants order by created_at limit 1;end if;end if;
if t is null then return null;end if;r:=attend_private.role_for(t);
if r is null and pr='support'then r:='support';end if;if r is null then raise exception 'FORBIDDEN';end if;
select payload||jsonb_build_object('id',id)into c from attend_private.tenants where id=t;if c is null then raise exception 'TENANT_NOT_FOUND';end if;
select * into me from attend_private.members where tenant_id=t and user_id=auth.uid();emp:=me.employee_id;bid:=me.branch_id;
nowmonth:=coalesce(mon,to_char(now()at time zone(c->'policy'->>'timezone'),'YYYY-MM'));if nowmonth!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'then raise exception 'INVALID_MONTH';end if;
outjson:=jsonb_build_object('company',c,'me',jsonb_build_object('id',auth.uid(),'role',r,'employeeId',coalesce(emp::text,''),'branchId',coalesce(bid::text,''),'name',coalesce((select payload->>'name'from attend_private.employees where id=emp),'Transition')),'employees','[]'::jsonb,'branches','[]'::jsonb,'records','[]'::jsonb,'requests','[]'::jsonb,'adjustments','[]'::jsonb,'tickets','[]'::jsonb,'notices','[]'::jsonb,'audit','[]'::jsonb,'closedMonths','[]'::jsonb);
if pr='platform_owner'then outjson:=outjson||jsonb_build_object('companies',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.payload->>'name','plan',x.payload->>'plan','expiresAt',x.payload->>'expiresAt','employees',(select count(*)from attend_private.employees where tenant_id=x.id))),'[]')from attend_private.tenants x));insert into attend_private.audit(tenant_id,actor_id,event)values(t,auth.uid(),'platform.workspace.open');end if;
if pr in('platform_owner','support')then
outjson:=outjson||jsonb_build_object('supportInbox',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'tenantId',q.tenant_id,'companyName',x.payload->>'name','subject',q.subject,'status',q.status,'assignedTo',coalesce(q.assigned_to::text,''))),'[]')from attend_private.tickets q join attend_private.tenants x on x.id=q.tenant_id where pr='platform_owner'or q.assigned_to=auth.uid()or q.assigned_to is null));
end if;
if pr='platform_owner'then outjson:=outjson||jsonb_build_object('supportStaff',(select coalesce(jsonb_agg(jsonb_build_object('id',ps.user_id,'email',u.email,'role',ps.role)),'[]')from attend_private.platform_staff ps join auth.users u on u.id=ps.user_id where ps.active));end if;
if attend_private.is_live(t)or pr='platform_owner'then
if r<>'support'then
outjson:=outjson||jsonb_build_object('employees',(select coalesce(jsonb_agg((case when r in('owner','platform_owner')or id=emp then payload else payload-'salary'-'leaveBalance'-'permissionBalance' end)||jsonb_build_object('id',id)),'[]')from attend_private.employees where tenant_id=t and(r in('owner','platform_owner')or r='manager'and payload->>'branchId'=bid::text or id=emp)),
'branches',(select coalesce(jsonb_agg(payload||jsonb_build_object('id',id)),'[]')from attend_private.branches where tenant_id=t and(r in('owner','platform_owner')or id=bid)),
'records',(select coalesce(jsonb_agg((case when r in('owner','platform_owner')or employee_id=emp then payload else payload-'deduction'-'overtime'-'policy' end)||jsonb_build_object('id',id,'employeeId',employee_id,'day',day)),'[]')from attend_private.records where tenant_id=t and day>=to_date(nowmonth||'-01','YYYY-MM-DD')and day<(to_date(nowmonth||'-01','YYYY-MM-DD')+interval '1 month')and(r in('owner','platform_owner')or employee_id=emp or r='manager'and employee_id in(select id from attend_private.employees where tenant_id=t and payload->>'branchId'=bid::text))),
'requests',(select coalesce(jsonb_agg(q.payload||jsonb_build_object('id',q.id,'employeeId',q.employee_id)),'[]')from(select *from attend_private.requests where tenant_id=t and(r in('owner','platform_owner')or employee_id=emp or r='manager'and employee_id in(select id from attend_private.employees where tenant_id=t and payload->>'branchId'=bid::text))order by created_at desc limit 200)q),
'adjustments',(select coalesce(jsonb_agg(payload||jsonb_build_object('id',id,'employeeId',employee_id,'month',month)),'[]')from attend_private.adjustments where tenant_id=t and month=nowmonth and(r in('owner','platform_owner')or employee_id=emp)),
'frozenPayroll',(select coalesce(jsonb_object_agg(employee_id::text,payload),'{}')from attend_private.closed_payroll where tenant_id=t and month=nowmonth and(r in('owner','platform_owner')or employee_id=emp)),
'closedMonths',(select coalesce(jsonb_agg(month),'[]')from attend_private.month_locks where tenant_id=t));
end if;
else outjson:=jsonb_set(outjson,'{company}',(c-'policy'-'regulationsAr'-'regulationsEn')||jsonb_build_object('policy','{}'::jsonb,'regulationsAr','','regulationsEn',''));end if;
outjson:=outjson||jsonb_build_object('tickets',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'tenantId',q.tenant_id,'subject',q.subject,'status',q.status,'assignedTo',coalesce(q.assigned_to::text,''),'messages',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'author',m.author,'name',m.name,'body',m.body,'at',m.created_at)order by m.created_at),'[]')from(select *from attend_private.messages where ticket_id=q.id order by created_at desc limit 100)m))),'[]')from(select *from attend_private.tickets where tenant_id=t and(pr='platform_owner'or pr='support'and(assigned_to=auth.uid()or assigned_to is null)or r='owner'or creator_id=auth.uid())order by created_at desc limit 50)q),
'notices',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'body',body,'read',read_at is not null,'at',created_at)),'[]')from(select *from attend_private.notices where user_id=auth.uid()and(tenant_id=t or tenant_id is null)order by created_at desc limit 50)n));
if r in('owner','platform_owner')and(attend_private.is_live(t)or pr='platform_owner')then outjson:=outjson||jsonb_build_object('audit',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'at',created_at,'actor',actor_id,'event',event,'before',before_value,'after',after_value)),'[]')from(select *from attend_private.audit where tenant_id=t order by created_at desc limit 100)a));end if;
return outjson;end$$;
create function public.attend_workspace(p_tenant uuid default null,p_month text default null)returns jsonb language sql security invoker set search_path='' as $$select attend_private.workspace(p_tenant,p_month)$$;

create function attend_private.command(t uuid,k uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare role text;pr text:=attend_private.platform_role();tenant jsonb;cached attend_private.receipts;kind text:=c->>'type';eid uuid;rid uuid;bid uuid;emp jsonb;old jsonb;val jsonb;p jsonb;calc jsonb;d date;mon text;it text;ot text;allowed int;dep int;amount numeric;days numeric;hours numeric;n int;lim int;req attend_private.requests;ticket attend_private.tickets;u uuid;media attend_private.media;loc jsonb;distance numeric;lat numeric;lng numeric;bdata jsonb;result jsonb:='{"ok":true}'::jsonb;active boolean;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
select payload into tenant from attend_private.tenants where id=t for update;if tenant is null then raise exception 'TENANT_NOT_FOUND';end if;
role:=attend_private.role_for(t);if role is null and pr='support'then role:='support';end if;if role is null then raise exception 'FORBIDDEN';end if;
select *into cached from attend_private.receipts where tenant_id=t and request_id=k;
if found then if cached.actor_id<>auth.uid()or cached.payload<>c then raise exception 'IDEMPOTENCY_MISMATCH';end if;return cached.result;end if;
if role='support'and kind not in('support.send','support.status','push.subscribe','notice.read')then raise exception 'FORBIDDEN';end if;
if not attend_private.is_live(t)and pr is distinct from'platform_owner'and kind not in('support.send','support.status','notice.read','push.subscribe')then raise exception 'SUBSCRIPTION_BLOCKED';end if;
if kind in('company.save','policy.save','regulations.save','employee.save','branch.save','attendance.manual','attendance.waive','overtime.approve','request.decide','adjustment.add','month.close','month.reopen','member.attach')then perform attend_private.require_owner(t);end if;

if kind='company.save'then
val:=jsonb_build_object('name',trim(c->>'name'),'theme',c->>'theme','logo',coalesce(c->>'logo',''),'setupDone',true);
if length(val->>'name')not between 1 and 80 or val->>'theme' not in('gold','green','yellow','red','blue','purple','sky','orange')then raise exception 'INVALID_COMPANY';end if;
if tenant->>'plan'='standard'and val->>'theme'not in('gold','blue')then raise exception 'PLAN_LIMIT';end if;
if val->>'logo'<>''and not exists(select from attend_private.media where tenant_id=t and kind='logo'and object_path=val->>'logo')then raise exception 'INVALID_LOGO';end if;
update attend_private.tenants set payload=payload||val where id=t;old:=tenant;
elsif kind='policy.save'then
p:=c->'policy';perform attend_private.valid_policy(p);if(p->>'effectiveFrom')::date<(now()at time zone(p->>'timezone'))::date then raise exception 'POLICY_DATE_IN_PAST';end if;
-- New policy applies to future captures; each existing attendance row retains its policy snapshot.
insert into attend_private.policy_versions values(t,(p->>'effectiveFrom')::date,p)on conflict(tenant_id,effective_from)do update set payload=excluded.payload;
update attend_private.tenants set payload=payload||jsonb_build_object('policy',p,'setupDone',true)where id=t;old:=tenant->'policy';
elsif kind='regulations.save'then
if length(coalesce(c->>'ar',''))>20000 or length(coalesce(c->>'en',''))>20000 then raise exception 'TEXT_TOO_LONG';end if;
update attend_private.tenants set payload=payload||jsonb_build_object('regulationsAr',coalesce(c->>'ar',''),'regulationsEn',coalesce(c->>'en',''))where id=t;
elsif kind='regulations.read'then null;
elsif kind='employee.save'then
rid:=coalesce(nullif(c->>'id','')::uuid,gen_random_uuid());select payload into old from attend_private.employees where id=rid and tenant_id=t;
if exists(select from attend_private.employees where id=rid and tenant_id<>t)then raise exception 'FORBIDDEN';end if;
lim:=case when tenant->>'plan'='premium'then 100 else 30 end;active:=coalesce((c->>'active')::boolean,true);
if active and(old is null or not(old->>'active')::boolean)and(select count(*)from attend_private.employees where tenant_id=t and(payload->>'active')::boolean)>=lim then raise exception 'PLAN_LIMIT';end if;
bid:=(c->>'branchId')::uuid;if not exists(select from attend_private.branches where id=bid and tenant_id=t)then raise exception 'BRANCH_NOT_FOUND';end if;
if not c ?& array['role','name','email','salary','leaveBalance','permissionBalance']then raise exception 'INVALID_EMPLOYEE';end if;
if c->>'role'not in('employee','manager','owner')or length(trim(c->>'name'))not between 1 and 100 or coalesce(c->>'email','')!~'^[^ @]+@[^ @]+\.[^ @]+$'or(c->>'salary')::numeric not between 0 and 10000000 or(c->>'leaveBalance')::numeric not between 0 and 366 or(c->>'permissionBalance')::numeric not between 0 and 1000 then raise exception 'INVALID_EMPLOYEE';end if;
if old->>'role'='owner'and(c->>'role'<>'owner'or not active)then raise exception 'OWNER_PROTECTED';end if;
if c->>'role'='owner'and coalesce(old->>'role','')<>'owner'then raise exception 'OWNER_PROTECTED';end if;
if old is not null and lower(old->>'email')<>lower(trim(c->>'email'))then
if old->>'role'='owner'then raise exception 'OWNER_PROTECTED';end if;
delete from attend_private.members where tenant_id=t and employee_id=rid;old:=old-'userId';
end if;
val:=jsonb_build_object('name',trim(c->>'name'),'email',lower(trim(c->>'email')),'title',left(c->>'title',100),'branchId',bid,'role',c->>'role','salary',round((c->>'salary')::numeric,2),'leaveBalance',(c->>'leaveBalance')::numeric,'permissionBalance',(c->>'permissionBalance')::numeric,'active',active);
insert into attend_private.employees(id,tenant_id,payload)values(rid,t,coalesce(old,'{}')||val)on conflict(id)do update set payload=excluded.payload;
update attend_private.members set role=c->>'role',branch_id=bid where tenant_id=t and employee_id=rid;
elsif kind='member.attach'then
rid:=(c->>'employeeId')::uuid;select payload into emp from attend_private.employees where id=rid and tenant_id=t;if emp is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
select id into u from auth.users where lower(email)=lower(emp->>'email')and email_confirmed_at is not null;if u is null then raise exception 'ACCOUNT_NOT_VERIFIED';end if;
if exists(select from attend_private.members where tenant_id=t and user_id=u and employee_id<>rid)then raise exception 'EMAIL_ALREADY_LINKED';end if;
insert into attend_private.members values(t,u,rid,emp->>'role',(emp->>'branchId')::uuid)on conflict(tenant_id,user_id)do update set employee_id=excluded.employee_id,role=excluded.role,branch_id=excluded.branch_id;
update attend_private.employees set payload=payload||jsonb_build_object('userId',u)where id=rid;
elsif kind='branch.save'then
rid:=coalesce(nullif(c->>'id','')::uuid,gen_random_uuid());select payload into old from attend_private.branches where id=rid and tenant_id=t;
if exists(select from attend_private.branches where id=rid and tenant_id<>t)then raise exception 'FORBIDDEN';end if;
lim:=case when tenant->>'plan'='premium'then 5 else 1 end;if old is null and(select count(*)from attend_private.branches where tenant_id=t)>=lim then raise exception 'PLAN_LIMIT';end if;
if not c ?& array['name','lat','lng','radius']then raise exception 'INVALID_BRANCH';end if;
if length(trim(c->>'name'))not between 1 and 80 or(c->>'lat')::numeric not between -90 and 90 or(c->>'lng')::numeric not between -180 and 180 or(c->>'radius')::numeric not between 50 and 500 then raise exception 'INVALID_BRANCH';end if;
val:=jsonb_build_object('name',trim(c->>'name'),'lat',(c->>'lat')::numeric,'lng',(c->>'lng')::numeric,'radius',(c->>'radius')::int);
insert into attend_private.branches(id,tenant_id,payload)values(rid,t,val)on conflict(id)do update set payload=excluded.payload;
elsif kind in('attendance.manual','attendance.clock')then
eid:=(c->>'employeeId')::uuid;if role not in('owner','platform_owner')and not exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=eid)then raise exception 'FORBIDDEN';end if;
select payload into emp from attend_private.employees where id=eid and tenant_id=t;if emp is null or not(emp->>'active')::boolean then raise exception 'EMPLOYEE_NOT_FOUND';end if;
p:=tenant->'policy';
if kind='attendance.clock'then
if tenant->>'plan'<>'premium'then raise exception 'PREMIUM_ONLY';end if;
d:=(now()at time zone(p->>'timezone'))::date;it:=to_char(now()at time zone(p->>'timezone'),'HH24:MI');
select *into media from attend_private.media where id=(c->>'mediaId')::uuid and tenant_id=t and user_id=auth.uid()and employee_id=eid and kind=c->>'action'and used_at is null and created_at>now()-interval '2 minutes';if not found then raise exception 'LIVE_PHOTO_REQUIRED';end if;
loc:=c->'position';lat:=(loc->>'latitude')::numeric;lng:=(loc->>'longitude')::numeric;
if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 or coalesce((loc->>'accuracy')::numeric,0)<=0 or(loc->>'accuracy')::numeric>50 or abs(extract(epoch from now())*1000-(loc->>'timestamp')::numeric)>120000 or loc->>'timestamp'is null then raise exception 'INVALID_LOCATION';end if;
select payload into bdata from attend_private.branches where id=(emp->>'branchId')::uuid and tenant_id=t;
if not exists(select from attend_private.requests where tenant_id=t and employee_id=eid and payload->>'status'='approved'and payload->>'kind'='remote'and(payload->>'start')::date<=d and(payload->>'end')::date>=d and(jsonb_array_length(payload->'weekdays')=0 or payload->'weekdays'@>jsonb_build_array(extract(dow from d)::int)))then
 distance:=6371000*2*asin(sqrt(least(1,power(sin(radians(((bdata->>'lat')::numeric-lat)/2)),2)+cos(radians(lat))*cos(radians((bdata->>'lat')::numeric))*power(sin(radians(((bdata->>'lng')::numeric-lng)/2)),2))));
 if distance+(loc->>'accuracy')::numeric>(bdata->>'radius')::numeric then raise exception 'OUTSIDE_BRANCH';end if;
end if;
else d:=(c->>'day')::date;it:=c->>'inTime';end if;
perform attend_private.unlocked(t,d::text);p:=coalesce(attend_private.policy_for(t,d),p);
if not p->'weekdays'@>jsonb_build_array(extract(dow from d)::int)then raise exception 'NON_WORKDAY';end if;
if exists(select from attend_private.requests where tenant_id=t and employee_id=eid and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=d and(payload->>'end')::date>=d)then raise exception 'ON_LEAVE';end if;
select id,payload into rid,old from attend_private.records where tenant_id=t and employee_id=eid and day=d;
if kind='attendance.clock'and c->>'action'='in'and old is not null then raise exception 'ALREADY_CHECKED_IN';end if;
if kind='attendance.clock'and c->>'action'='out'then if old is null or old->>'outTime'<>''then raise exception 'NO_CHECKIN';end if;ot:=it;it:=old->>'inTime';elsif kind='attendance.clock'then ot:='';else ot:=coalesce(c->>'outTime','');end if;
if kind='attendance.manual'and old is not null and length(trim(coalesce(c->>'reason','')))=0 then raise exception 'REASON_REQUIRED';end if;
p:=coalesce(old->'policy',p);
select(payload->>'minutes')::int into allowed from attend_private.requests where tenant_id=t and employee_id=eid and payload->>'kind'='arrival'and payload->>'status'='approved'and(payload->>'start')::date<=d and(payload->>'end')::date>=d and(jsonb_array_length(payload->'weekdays')=0 or payload->'weekdays'@>jsonb_build_array(extract(dow from d)::int))order by created_at desc limit 1;
calc:=attend_private.calculate(p,(emp->>'salary')::numeric,it,ot,allowed);rid:=coalesce(rid,gen_random_uuid());
val:=coalesce(old,'{}')||calc||jsonb_build_object('inTime',it,'outTime',ot,'source',case when kind='attendance.manual'then'manual'else'photo'end,'waived',coalesce((old->>'waived')::boolean,false),'reason',coalesce(c->>'reason',''),'policy',p,'overtimeApproved',not(p->>'overtimeApproval')::boolean);
if kind='attendance.clock'then val:=val||jsonb_build_object('photoPath',media.object_path,'photoExpiresAt',media.expires_at,'position',loc);update attend_private.media set used_at=now()where id=media.id;end if;
insert into attend_private.records(id,tenant_id,employee_id,day,payload)values(rid,t,eid,d,val)on conflict(tenant_id,employee_id,day)do update set payload=excluded.payload;
elsif kind in('attendance.waive','overtime.approve')then
rid:=(c->>'id')::uuid;select payload,day into old,d from attend_private.records where id=rid and tenant_id=t;if old is null then raise exception 'RECORD_NOT_FOUND';end if;perform attend_private.unlocked(t,d::text);
if length(trim(coalesce(c->>'reason','')))=0 then raise exception 'REASON_REQUIRED';end if;
val:=case when kind='attendance.waive'then jsonb_build_object('waived',true,'reason',c->>'reason')else jsonb_build_object('overtimeApproved',(c->>'approve')::boolean)end;
update attend_private.records set payload=payload||val where id=rid;
elsif kind='request.add'then
eid:=(c->>'employeeId')::uuid;select payload into emp from attend_private.employees where tenant_id=t and id=eid;if emp is null or not(emp->>'active')::boolean then raise exception 'EMPLOYEE_NOT_FOUND';end if;
if role not in('owner','platform_owner')and not exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=eid)then raise exception 'FORBIDDEN';end if;
if c->>'kind'not in('leave','arrival','departure','remote','correction')or length(trim(coalesce(c->>'reason','')))not between 1 and 1000 then raise exception 'INVALID_REQUEST';end if;
if(c->>'end')::date<(c->>'start')::date or(c->>'end')::date-(c->>'start')::date>366 then raise exception 'INVALID_DATES';end if;perform attend_private.unlocked(t,c->>'start');perform attend_private.unlocked(t,c->>'end');
if(c->>'minutes')::int not between 0 and 1439 or(c->>'days')::numeric not between 0 and 366 then raise exception 'INVALID_REQUEST';end if;
if c->>'kind'='correction'then if c->>'start'<>c->>'end'then raise exception 'INVALID_DATES';end if;perform attend_private.minute(c->>'correctedIn');if coalesce(c->>'correctedOut','')<>''then perform attend_private.minute(c->>'correctedOut');end if;end if;
val:=jsonb_build_object('correctedIn',coalesce(c->>'correctedIn',''),'correctedOut',coalesce(c->>'correctedOut',''),'kind',c->>'kind','start',(c->>'start')::date,'end',(c->>'end')::date,'minutes',coalesce((c->>'minutes')::int,0),'days',coalesce((c->>'days')::numeric,0),'reason',trim(c->>'reason'),'status','pending','decision','','weekdays',coalesce(c->'weekdays','[]'));
insert into attend_private.requests(tenant_id,employee_id,payload)values(t,eid,val)returning id into rid;
insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'طلب جديد / New request',emp->>'name'from attend_private.members m where m.tenant_id=t and m.role='owner';
elsif kind='request.decide'then
select *into req from attend_private.requests where id=(c->>'id')::uuid and tenant_id=t for update;if not found or req.payload->>'status'<>'pending'then raise exception 'REQUEST_ALREADY_DECIDED';end if;
old:=req.payload;perform attend_private.unlocked(t,old->>'start');if length(trim(coalesce(c->>'reason','')))not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
if(c->>'approve')::boolean then
select payload into emp from attend_private.employees where id=req.employee_id and tenant_id=t;
if old->>'kind'='correction'then
select id,payload into rid,val from attend_private.records where tenant_id=t and employee_id=req.employee_id and day=(old->>'start')::date;
p:=coalesce(val->'policy',attend_private.policy_for(t,(old->>'start')::date),tenant->'policy');calc:=attend_private.calculate(p,(emp->>'salary')::numeric,old->>'correctedIn',coalesce(old->>'correctedOut',''));
val:=coalesce(val,'{}')||calc||jsonb_build_object('inTime',old->>'correctedIn','outTime',coalesce(old->>'correctedOut',''),'source','manual','waived',false,'overtimeApproved',not(p->>'overtimeApproval')::boolean,'reason',old->>'reason','policy',p);
insert into attend_private.records(id,tenant_id,employee_id,day,payload)values(coalesce(rid,gen_random_uuid()),t,req.employee_id,(old->>'start')::date,val)on conflict(tenant_id,employee_id,day)do update set payload=excluded.payload;
elsif old->>'kind'='leave'then
-- Calculate workdays on the server rather than trusting a client-supplied day count.
select count(*)into n from generate_series((old->>'start')::date,(old->>'end')::date,interval '1 day')dd where tenant->'policy'->'weekdays'@>jsonb_build_array(extract(dow from dd)::int);
if n<1 or(emp->>'leaveBalance')::numeric<n then raise exception 'BALANCE_INSUFFICIENT';end if;
if exists(select from attend_private.requests where tenant_id=t and employee_id=req.employee_id and id<>req.id and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=(old->>'end')::date and(payload->>'end')::date>=(old->>'start')::date)then raise exception 'OVERLAPPING_LEAVE';end if;
update attend_private.employees set payload=jsonb_set(payload,'{leaveBalance}',to_jsonb((emp->>'leaveBalance')::numeric-n))where id=req.employee_id;old:=old||jsonb_build_object('days',n);
elsif old->>'kind'in('arrival','departure')then
-- Convert approved schedule difference into hours, including repeated weekdays.
select count(*)into n from generate_series((old->>'start')::date,(old->>'end')::date,interval '1 day')dd where tenant->'policy'->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)and(jsonb_array_length(old->'weekdays')=0 or old->'weekdays'@>jsonb_build_array(extract(dow from dd)::int));
hours:=greatest(0,case when old->>'kind'='arrival'then(old->>'minutes')::int-attend_private.minute(tenant->'policy'->>'start')else attend_private.minute(tenant->'policy'->>'end')-(old->>'minutes')::int end)/60.0*n;
if(emp->>'permissionBalance')::numeric<hours then raise exception 'BALANCE_INSUFFICIENT';end if;
update attend_private.employees set payload=jsonb_set(payload,'{permissionBalance}',to_jsonb(round((emp->>'permissionBalance')::numeric-hours,2)))where id=req.employee_id;
end if;end if;
val:=old||jsonb_build_object('status',case when(c->>'approve')::boolean then'approved'else'rejected'end,'decision',trim(c->>'reason'));
update attend_private.requests set payload=val where id=req.id;
insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'تمت مراجعة طلبك / Request reviewed',trim(c->>'reason')from attend_private.members where tenant_id=t and employee_id=req.employee_id;
elsif kind='adjustment.add'then
eid:=(c->>'employeeId')::uuid;select payload into emp from attend_private.employees where tenant_id=t and id=eid;if emp is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
mon:=c->>'month';if mon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'then raise exception 'INVALID_MONTH';end if;perform attend_private.unlocked(t,mon);
if c->>'kind'not in('bonus','deduction')or c->>'mode'not in('cash','days')or(c->>'value')::numeric<=0 or(c->>'value')::numeric>10000000 or length(trim(coalesce(c->>'reason','')))not between 1 and 1000 then raise exception 'INVALID_AMOUNT';end if;
amount:=case when c->>'mode'='days'then(emp->>'salary')::numeric/(tenant->'policy'->>'dayDivisor')::numeric*(c->>'value')::numeric else(c->>'value')::numeric end;
insert into attend_private.adjustments(tenant_id,employee_id,month,payload)values(t,eid,mon,jsonb_build_object('kind',c->>'kind','mode',c->>'mode','value',(c->>'value')::numeric,'amount',round(amount,2),'reason',trim(c->>'reason')));
elsif kind in('month.close','month.reopen')then
mon:=c->>'month';if mon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'or length(trim(coalesce(c->>'reason','')))=0 then raise exception 'REASON_REQUIRED';end if;
if kind='month.close'then
perform attend_private.freeze_payroll(t,mon);
insert into attend_private.month_locks values(t,mon)on conflict do nothing;
else delete from attend_private.month_locks where tenant_id=t and month=mon;delete from attend_private.closed_payroll where tenant_id=t and month=mon;end if;
elsif kind='support.send'then
rid:=nullif(c->>'ticketId','')::uuid;
if rid is not null then select *into ticket from attend_private.tickets where id=rid and tenant_id=t;if not found then raise exception 'TICKET_NOT_FOUND';end if;
if pr='support'and ticket.assigned_to is not null and ticket.assigned_to<>auth.uid()then raise exception 'FORBIDDEN';end if;
if role not in('owner','platform_owner','support')and ticket.creator_id<>auth.uid()then raise exception 'FORBIDDEN';end if;
else if role='support'then raise exception 'FORBIDDEN';end if;insert into attend_private.tickets(tenant_id,creator_id,subject)values(t,auth.uid(),left(coalesce(nullif(c->>'subject',''),'Support'),150))returning id into rid;end if;
if length(trim(coalesce(c->>'body','')))not between 1 and 4000 then raise exception 'INVALID_MESSAGE';end if;
insert into attend_private.messages(ticket_id,user_id,author,name,body)values(rid,auth.uid(),case when pr in('platform_owner','support')then'support'else'customer'end,coalesce((select e.payload->>'name'from attend_private.members m join attend_private.employees e on e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid()),'Transition'),trim(c->>'body'));
update attend_private.tickets set status=case when status='resolved'then'open'else status end where id=rid;
insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'رسالة دعم جديدة / Support message',left(c->>'body',120)from attend_private.platform_staff ps where ps.active and ps.role in('platform_owner','support')and ps.user_id<>auth.uid()and(ps.role='platform_owner'or exists(select from attend_private.tickets where id=rid and(assigned_to is null or assigned_to=ps.user_id)));
if pr in('platform_owner','support')then insert into attend_private.notices(tenant_id,user_id,title,body)select t,creator_id,'رد الدعم الفني / Support reply',left(c->>'body',120)from attend_private.tickets where id=rid;end if;
result:=jsonb_build_object('ok',true,'id',rid);
elsif kind='support.status'then
if pr not in('platform_owner','support')or pr is null then raise exception 'FORBIDDEN';end if;rid:=(c->>'id')::uuid;select *into ticket from attend_private.tickets where id=rid and tenant_id=t;if not found then raise exception 'TICKET_NOT_FOUND';end if;
if pr='support'and ticket.assigned_to is not null and ticket.assigned_to<>auth.uid()then raise exception 'FORBIDDEN';end if;
u:=nullif(c->>'assignedTo','')::uuid;if u is not null and not exists(select from attend_private.platform_staff ps where ps.user_id=u and ps.active)then raise exception 'INVALID_ASSIGNEE';end if;
if c->>'status'not in('open','active','resolved')then raise exception 'INVALID_STATUS';end if;update attend_private.tickets set status=c->>'status',assigned_to=u where id=rid;
elsif kind='platform.staff'then
if pr is distinct from'platform_owner'then raise exception 'FORBIDDEN';end if;
select id into u from auth.users where lower(email)=lower(c->>'email')and email_confirmed_at is not null;if u is null then raise exception 'ACCOUNT_NOT_VERIFIED';end if;
if exists(select from attend_private.platform_staff ps where ps.user_id=u and ps.role='platform_owner')then raise exception 'OWNER_PROTECTED';end if;
insert into attend_private.platform_staff(user_id,role,active)values(u,'support',coalesce((c->>'active')::boolean,true))on conflict(user_id)do update set active=excluded.active;
elsif kind='notice.read'then update attend_private.notices set read_at=now()where user_id=auth.uid()and(tenant_id=t or tenant_id is null);
elsif kind='push.subscribe'then
if c->>'endpoint'!~'^https://([a-zA-Z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'or length(c->>'endpoint')>2000 or length(c->'keys'->>'p256dh')not between 20 and 200 or length(c->'keys'->>'auth')not between 10 and 100 then raise exception 'INVALID_PUSH';end if;
insert into attend_private.push_subscriptions(user_id,endpoint,keys)values(auth.uid(),c->>'endpoint',c->'keys')on conflict(endpoint)do update set user_id=excluded.user_id,keys=excluded.keys;
else raise exception 'UNKNOWN_COMMAND';end if;
update attend_private.tenants set payload=jsonb_set(payload,'{revision}',to_jsonb(coalesce((payload->>'revision')::int,0)+1))where id=t;
insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)values(t,auth.uid(),kind,old,c-'position'-'keys'-'endpoint');
insert into attend_private.receipts values(t,k,auth.uid(),c,result,now());return result;
end$$;
create function public.attend_command(p_tenant uuid,p_request uuid,p_body jsonb)returns jsonb language sql security invoker set search_path='' as $$select attend_private.command(p_tenant,p_request,p_body)$$;
-- Explicit grants only for checked entry points. Helpers and tables are not directly available.
revoke all on all functions in schema attend_private from public,anon,authenticated;
grant execute on function attend_private.onboard(text,text),attend_private.workspace(uuid,text),attend_private.command(uuid,uuid,jsonb)to authenticated;
revoke all on function public.attend_onboard(text,text),public.attend_workspace(uuid,text),public.attend_command(uuid,uuid,jsonb)from public,anon;
grant execute on function public.attend_onboard(text,text),public.attend_workspace(uuid,text),public.attend_command(uuid,uuid,jsonb)to authenticated;
-- Service-only API. No authenticated grant, including the platform-owner browser.
create function public.attend_service(p_action text,p_body jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare t uuid;u uuid;rid uuid;outdata jsonb;begin
if p_action='media.register'then
 t:=(p_body->>'tenantId')::uuid;u:=(p_body->>'userId')::uuid;
 if not exists(select from attend_private.members where tenant_id=t and user_id=u and employee_id=(p_body->>'employeeId')::uuid)and not(p_body->>'kind'='logo'and exists(select from attend_private.platform_staff where user_id=u and role='platform_owner'and active))then raise exception 'FORBIDDEN';end if;
 if not attend_private.is_live(t)and not exists(select from attend_private.platform_staff where user_id=u and role='platform_owner'and active)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 if p_body->>'kind'='logo'then if not exists(select from attend_private.members where tenant_id=t and user_id=u and role='owner')and not exists(select from attend_private.platform_staff where user_id=u and role='platform_owner'and active)then raise exception 'FORBIDDEN';end if;
 elsif(select payload->>'plan'from attend_private.tenants where id=t)<>'premium'then raise exception 'PREMIUM_ONLY';end if;
 if(select count(*)from attend_private.media where user_id=u and created_at>now()-interval '5 minutes')>=20 then raise exception 'MEDIA_RATE_LIMIT';end if;
 insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at)values(t,u,(p_body->>'employeeId')::uuid,p_body->>'path',p_body->>'kind',case when p_body->>'kind'='logo'then null else now()+interval '72 hours'end)returning id into rid;
 return jsonb_build_object('id',rid);
 elsif p_action='media.expired'then return(select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',object_path)),'[]')from(select *from attend_private.media where expires_at<=now()order by expires_at limit 200)x);
 elsif p_action='media.deleted'then
 delete from attend_private.media where id in(select value::uuid from jsonb_array_elements_text(p_body->'ids'))and expires_at<=now();return '{"ok":true}';
 elsif p_action='payment.apply'then
 t:=(p_body->>'tenantId')::uuid;perform 1 from attend_private.tenants where id=t for update;
 if p_body->>'plan'not in('standard','premium')or(p_body->>'expiresAt')::timestamptz<=now()or(p_body->>'amountMinor')::bigint<=0 then raise exception 'INVALID_PAYMENT';end if;
 if p_body->>'plan'='standard'and((select count(*)from attend_private.employees where tenant_id=t and(payload->>'active')::boolean)>30 or(select count(*)from attend_private.branches where tenant_id=t)>1)then raise exception 'DOWNGRADE_REQUIRES_SELECTION';end if;
 insert into attend_private.payment_events(provider,event_id,tenant_id,amount_minor,currency)values(p_body->>'provider',p_body->>'eventId',t,(p_body->>'amountMinor')::bigint,p_body->>'currency')on conflict do nothing;
 if not found then return '{"ok":true,"replayed":true}';end if;
 update attend_private.tenants set payload=payload||jsonb_build_object('plan',p_body->>'plan','expiresAt',greatest((payload->>'expiresAt')::timestamptz,(p_body->>'expiresAt')::timestamptz),'theme',case when p_body->>'plan'='standard'and payload->>'theme'not in('gold','blue')then'gold'else payload->>'theme'end)where id=t;
 insert into attend_private.audit(tenant_id,event,after_value)values(t,'subscription.renewed',p_body);return '{"ok":true}';
 elsif p_action='push.jobs'then return(select coalesce(jsonb_agg(to_jsonb(x)),'[]')from(select *from attend_private.push_jobs where sent_at is null and attempts<5 order by id limit 50)x);
 elsif p_action='push.endpoints'then return(select coalesce(jsonb_agg(jsonb_build_object('endpoint',endpoint,'keys',keys)),'[]')from attend_private.push_subscriptions where user_id=(p_body->>'userId')::uuid);
 elsif p_action='push.remove'then delete from attend_private.push_subscriptions where endpoint=p_body->>'endpoint';return '{"ok":true}';
 elsif p_action='push.retry'then update attend_private.push_jobs set attempts=attempts+1 where id=(p_body->>'id')::bigint;return '{"ok":true}';
 elsif p_action='daily.reconcile'then return attend_private.reconcile();
 elsif p_action='push.sent'then update attend_private.push_jobs set sent_at=now()where id=(p_body->>'id')::bigint;return '{"ok":true}';
 else raise exception 'UNKNOWN_SERVICE_ACTION';end if;end$$;
revoke all on function public.attend_service(text,jsonb)from public,anon,authenticated;
grant execute on function public.attend_service(text,jsonb)to service_role;
create function attend_private.enqueue_notice()returns trigger language plpgsql security definer set search_path='' as $$begin if new.user_id is not null then insert into attend_private.push_jobs(user_id,title,body)values(new.user_id,new.title,new.body);end if;return new;end$$;
revoke all on function attend_private.enqueue_notice()from public,anon,authenticated;
create trigger attend_notice_push after insert on attend_private.notices for each row execute function attend_private.enqueue_notice();
-- Periodic absence/remainder work. Idempotent, tenant-clock based, no retroactive
-- absence before the employee was created. Photos are deleted by Storage API, not SQL.
alter table attend_private.employees add column created_at timestamptz not null default now();
create function attend_private.reconcile()returns jsonb language plpgsql security definer set search_path='' as $$declare co record;e record;dd date;tz text;pol jsonb;localnow timestamp;missing int:=0;recipients record;cutoff int;allowm int;val jsonb;begin
for co in select *from attend_private.tenants for update skip locked loop
pol:=co.payload->'policy';tz:=pol->>'timezone';localnow:=now()at time zone tz;pol:=coalesce(attend_private.policy_for(co.id,localnow::date),pol);
if(co.payload->>'expiresAt')::timestamptz+interval '3 days'<=now()then continue;end if;
for dd in select generate_series(localnow::date-6,localnow::date,interval '1 day')::date loop
if not pol->'weekdays'@>jsonb_build_array(extract(dow from dd)::int)or exists(select from attend_private.month_locks where tenant_id=co.id and month=to_char(dd,'YYYY-MM'))then continue;end if;
for e in select *from attend_private.employees where tenant_id=co.id and(payload->>'active')::boolean and(created_at at time zone tz)::date<=dd loop
if exists(select from attend_private.records where tenant_id=co.id and employee_id=e.id and day=dd)or exists(select from attend_private.requests where tenant_id=co.id and employee_id=e.id and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=dd and(payload->>'end')::date>=dd)then continue;end if;
select(payload->>'minutes')::int into allowm from attend_private.requests where tenant_id=co.id and employee_id=e.id and payload->>'kind'='arrival'and payload->>'status'='approved'and(payload->>'start')::date<=dd and(payload->>'end')::date>=dd and(jsonb_array_length(payload->'weekdays')=0 or payload->'weekdays'@>jsonb_build_array(extract(dow from dd)::int))order by created_at desc limit 1;
cutoff:=greatest(attend_private.minute(pol->>'end'),coalesce(allowm,0));if dd=localnow::date and extract(hour from localnow)*60+extract(minute from localnow)<cutoff then continue;end if;
val:=jsonb_build_object('inTime','','outTime','','source','manual','deduction',round((e.payload->>'salary')::numeric/(pol->>'dayDivisor')::numeric*(pol->>'absenceUnits')::numeric,2),'lateMinutes',0,'overtime',0,'overtimeApproved',false,'waived',false,'reason','No attendance recorded / لم يسجل حضورًا','policy',pol);
insert into attend_private.records(tenant_id,employee_id,day,payload)values(co.id,e.id,dd,val)on conflict do nothing;if found then missing:=missing+1;end if;
end loop;end loop;
-- Server-driven attendance reminders; no open browser is required.
if pol->'weekdays'@>jsonb_build_array(extract(dow from localnow)::int)then
for recipients in select m.user_id,m.employee_id from attend_private.members m join attend_private.employees e on e.id=m.employee_id where m.tenant_id=co.id and(e.payload->>'active')::boolean loop
if not exists(select from attend_private.requests where tenant_id=co.id and employee_id=recipients.employee_id and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=localnow::date and(payload->>'end')::date>=localnow::date)then
select(payload->>'minutes')::int into allowm from attend_private.requests where tenant_id=co.id and employee_id=recipients.employee_id and payload->>'kind'='arrival'and payload->>'status'='approved'and(payload->>'start')::date<=localnow::date and(payload->>'end')::date>=localnow::date order by created_at desc limit 1;
cutoff:=coalesce(allowm,attend_private.minute(pol->>'start'));
if extract(hour from localnow)*60+extract(minute from localnow)between cutoff-15 and cutoff+15 and not exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=localnow::date and payload->>'inTime'<>'')and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='تذكير الحضور / Check-in reminder'and(created_at at time zone tz)::date=localnow::date)then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'تذكير الحضور / Check-in reminder','موعد حضورك اقترب، لا تنس تسجيل الحضور. / Your shift is starting. Remember to check in.');end if;
cutoff:=attend_private.minute(pol->>'end');
if extract(hour from localnow)*60+extract(minute from localnow)between cutoff-15 and cutoff+15 and exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=localnow::date and payload->>'inTime'<>''and payload->>'outTime'='')and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='تذكير الانصراف / Check-out reminder'and(created_at at time zone tz)::date=localnow::date)then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'تذكير الانصراف / Check-out reminder','قبل ما تنهي يومك، سجّل انصرافك. / Remember to check out before finishing your day.');end if;
end if;end loop;end if;
-- Renewal reminders, one per day per user. Thresholds are configurable in a later release.
if(co.payload->>'expiresAt')::timestamptz<now()+interval '3 days'then
for recipients in select user_id from attend_private.members where tenant_id=co.id and role='owner'loop
if not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='تجديد الاشتراك / Subscription renewal'and created_at::date=current_date)then
insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'تجديد الاشتراك / Subscription renewal','يرجى مراجعة الاشتراك لتجنب توقف الوصول. / Please review your subscription to keep access.');end if;
end loop;end if;
end loop;return jsonb_build_object('missingCreated',missing);end$$;
revoke all on function attend_private.reconcile()from public,anon,authenticated;
create function attend_private.freeze_payroll(t uuid,mon text)returns void language plpgsql security definer set search_path='' as $$declare e record;ded numeric;bon numeric;overpay numeric;base numeric;begin
for e in select *from attend_private.employees where tenant_id=t loop
base:=(e.payload->>'salary')::numeric;
select coalesce(sum(case when(payload->>'waived')::boolean then 0 else(payload->>'deduction')::numeric end),0),coalesce(sum(case when(payload->>'overtimeApproved')::boolean then(payload->>'overtime')::numeric else 0 end),0)into ded,overpay from attend_private.records where tenant_id=t and employee_id=e.id and day>=to_date(mon||'-01','YYYY-MM-DD')and day<(to_date(mon||'-01','YYYY-MM-DD')+interval '1 month');
select coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='bonus'),0),ded+coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='deduction'),0)into bon,ded from attend_private.adjustments where tenant_id=t and employee_id=e.id and month=mon;
insert into attend_private.closed_payroll values(t,mon,e.id,jsonb_build_object('base',base,'deduction',ded,'bonus',bon,'overtime',overpay,'net',base-ded+bon+overpay))on conflict do nothing;
end loop;end$$;
revoke all on function attend_private.freeze_payroll(uuid,text)from public,anon,authenticated;
