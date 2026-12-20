-- Flexible hours, finance privacy and authorized read-only role previews.
-- Historical attendance keeps the policy captured on its day.
do $patch$declare def text;begin
select pg_get_functiondef('attend_private.valid_policy(jsonb)'::regprocedure)into def;
def:=replace(def,'perform attend_private.valid_request_limits', $n$if p?'flexMinutes'and(jsonb_typeof(p->'flexMinutes')is distinct from'number'or(p->>'flexMinutes')::numeric not between 0 and 240 or(p->>'flexMinutes')::numeric<>trunc((p->>'flexMinutes')::numeric))then raise exception 'INVALID_POLICY';end if;
perform attend_private.valid_request_limits$n$);execute def;
select pg_get_functiondef('attend_private.calculate(jsonb,numeric,text,text,integer)'::regprocedure)into def;
def:=replace(def,'declare scheduled int', 'declare duration int;offsetm int;flex int:=coalesce((p->>''flexMinutes'')::int,0);scheduled int');
def:=replace(def,'late:=greatest(0,actual-startm-', $n$duration:=endm-scheduled;offsetm:=least(flex,greatest(0,actual-scheduled));endm:=endm+offsetm;if allowed is null then startm:=scheduled+flex;end if;
late:=greatest(0,actual-startm-$n$);
def:=replace(def,'*(endm-scheduled)', '*duration');
def:=replace(def,$anchor$return jsonb_build_object('lateMinutes'$anchor$, $n$return jsonb_build_object('expectedOutTime',lpad((mod(endm,1440)/60)::text,2,'0')||':'||lpad(mod(endm,60)::text,2,'0'),'early',coalesce(outm<endm,false),'earlyMinutes',case when outm is null then 0 else greatest(0,endm-outm)end,'lateMinutes'$n$);execute def;
-- Never disclose salaries, adjustments or financial derivatives to branch managers.
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'return outjson;end', $n$
if r='manager'then
 outjson:=jsonb_set(outjson,'{employees}',coalesce((select jsonb_agg(x-'salary')from jsonb_array_elements(outjson->'employees')x),'[]'));
 outjson:=jsonb_set(outjson,'{records}',coalesce((select jsonb_agg(x-'deduction'-'overtime'-'calculationSalary'-'missionBaseAbsenceDeduction')from jsonb_array_elements(outjson->'records')x),'[]'));
 outjson:=outjson||jsonb_build_object('adjustments','[]'::jsonb,'frozenPayroll','{}'::jsonb,'loanDeductions','{}'::jsonb,'salaryDisbursements','[]'::jsonb);
 if outjson->'activeAttendance'<>'null'::jsonb then outjson:=jsonb_set(outjson,'{activeAttendance}',(outjson->'activeAttendance')-'deduction'-'overtime'-'calculationSalary'-'missionBaseAbsenceDeduction');end if;
 outjson:=jsonb_set(outjson,'{waiverRequests}',coalesce((select jsonb_agg(x-'amount')from jsonb_array_elements(outjson->'waiverRequests')x),'[]'));
end if;
return outjson;end$n$);
def:=replace(def,$anchor$'scheduleId',p->>'scheduleId'$anchor$, $anchor$'flexMinutes',coalesce(p->'flexMinutes','0'::jsonb),'scheduleId',p->>'scheduleId'$anchor$);execute def;
-- A manager's own employee file is also financial-data-free.
select pg_get_functiondef('attend_private.employee_file_read(uuid,uuid)'::regprocedure)into def;
def:=replace(def,$anchor$if scope='work'then$anchor$, $anchor$if r='manager'then scope:='work';end if;if scope='work'then$anchor$);execute def;
-- HR may record bonuses/deductions, never manage owner-level configuration.
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,$anchor$if kind='employee.save'and attend_private.can_manage_employee_files(t)then$anchor$, $anchor$if kind='adjustment.add'and role='hr'then null;elsif kind='employee.save'and attend_private.can_manage_employee_files(t)then$anchor$);
def:=replace(def,$anchor$elsif kind='push.subscribe'then$anchor$, $n$elsif kind='push.test'then
if exists(select from attend_private.notices where tenant_id=t and user_id=auth.uid()and title='إشعار تجريبي من حضوري'and created_at>now()-interval'1 minute')then raise exception 'PUSH_TEST_RATE_LIMIT';end if;
if not exists(select from attend_private.push_subscriptions where user_id=auth.uid())then raise exception 'PUSH_NOT_SAVED';end if;
insert into attend_private.notices(tenant_id,user_id,title,body)values(t,auth.uid(),'إشعار تجريبي من حضوري','التنبيهات مفعّلة على حسابك.');
elsif kind='push.subscribe'then$n$);execute def;
end$patch$;
create or replace function attend_private.push_status(t uuid,endpoint text)returns boolean language plpgsql stable security definer set search_path=''as $$begin
if attend_private.role_for(t)is null then raise exception 'FORBIDDEN';end if;
return exists(select from attend_private.push_subscriptions s where s.user_id=auth.uid()and s.endpoint=push_status.endpoint);end$$;
revoke all on function attend_private.push_status(uuid,text)from public,anon;
grant execute on function attend_private.push_status(uuid,text)to authenticated;
create or replace function public.hodoory_push_status(p_tenant uuid,p_endpoint text)returns boolean language sql stable security invoker set search_path=''as $$select attend_private.push_status(p_tenant,p_endpoint)$$;
revoke all on function public.hodoory_push_status(uuid,text)from public,anon;
grant execute on function public.hodoory_push_status(uuid,text)to authenticated;

-- Preview context exists only inside the checked RPC below, in this transaction.
-- The caller's Auth session/token is never changed or handed to another account.
create or replace function attend_private.preview_employee()returns uuid language sql stable set search_path=''as $$select nullif(current_setting('hodoory.preview_employee',true),'')::uuid$$;
revoke all on function attend_private.preview_employee()from public,anon,authenticated;
create or replace view attend_private.viewer_members as
select *from attend_private.members
union all
select e.tenant_id,coalesce((e.payload->>'userId')::uuid,e.id),e.id,e.payload->>'role',(e.payload->>'branchId')::uuid
from attend_private.employees e where e.id=attend_private.preview_employee()
and not exists(select from attend_private.members m where m.tenant_id=e.tenant_id and m.employee_id=e.id);
revoke all on attend_private.viewer_members from public,anon,authenticated;
do $patch$declare def text;f record;begin
-- Read scopes, including delegated HR permissions, reuse a virtual member for an
-- employee who has been added but has not activated their login yet.
for f in select oid from pg_proc where pronamespace='attend_private'::regnamespace and prokind='f'and proname not in('preview_employee','role_for','platform_role')and(prosrc like '%from attend_private.members%'or prosrc like '%join attend_private.members%')loop
 select pg_get_functiondef(f.oid)into def;
 -- Replace SELECT relations only; never INSERT/UPDATE/DELETE targets.
 def:=replace(replace(def,'from attend_private.members','from attend_private.viewer_members'),'join attend_private.members','join attend_private.viewer_members');def:=replace(def,'delete from attend_private.viewer_members','delete from attend_private.members');execute def;
end loop;
select pg_get_functiondef('attend_private.platform_role()'::regprocedure)into def;
def:=replace(def,'where ps.user_id=', 'where attend_private.preview_employee()is null and ps.user_id=');execute def;
select pg_get_functiondef('attend_private.role_for(uuid)'::regprocedure)into def;
def:=replace(def,'select coalesce(', $n$select coalesce((select e.payload->>'role'from attend_private.employees e where e.id=attend_private.preview_employee()and e.tenant_id=t),$n$);execute def;
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'perform attend_private.seed_leave(t);','if attend_private.preview_employee()is null then perform attend_private.seed_leave(t);end if;');execute def;
end$patch$;
create or replace function attend_private.preview_read(t uuid,e uuid,rpc text,args jsonb)returns jsonb language plpgsql security definer set search_path=''as $$
declare actor uuid:=auth.uid();r text:=attend_private.role_for(t);target attend_private.employees;claims text:=current_setting('request.jwt.claims',true);sub text:=current_setting('request.jwt.claim.sub',true);result jsonb;signature text;param record;expressions text[]:='{}';body jsonb;begin
if actor is null or r is null or r not in('owner','platform_owner','hr')or attend_private.preview_employee()is not null then raise exception 'FORBIDDEN';end if;
if not attend_private.is_live(t)and r<>'platform_owner'then raise exception 'SUBSCRIPTION_BLOCKED';end if;
select *into target from attend_private.employees where tenant_id=t and id=e and payload->'active'='true'::jsonb and coalesce(payload->>'archivedAt','')='';
if not found or target.payload->>'role'='owner' then raise exception 'FORBIDDEN';end if;
-- Finite allowlist: read operations only. No command, claim, Auth, payment,
-- subscription, phrase teaching, file upload or Edge Function may be invoked.
if rpc not in('attend_workspace','hodoory_employee_file','hodoory_reports','hodoory_ask_payroll','hodoory_ask_operational','hodoory_ask_policy','hodoory_custody','hodoory_approvals','hodoory_hr_desk','hodoory_hr_thread','hodoory_ask_phrase')or rpc='hodoory_ask_phrase'and coalesce(args->>'p_action','list')<>'list' then raise exception 'PREVIEW_READ_ONLY';end if;
body:=coalesce(args,'{}')||jsonb_build_object('p_tenant',t);
for param in select n.name,format_type(p.proargtypes[n.ord::int-1],null)typ from pg_proc p cross join lateral unnest(p.proargnames)with ordinality n(name,ord)where p.pronamespace='public'::regnamespace and p.proname=rpc loop
 if body?param.name then
 if param.typ not in('uuid','text','date','integer','bigint','jsonb','boolean')then raise exception 'PREVIEW_READ_ONLY';end if;
 expressions:=array_append(expressions,format('%I => ($1->>%L)::%s',param.name,param.name,param.typ));end if;
end loop;
perform set_config('hodoory.preview_employee',e::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',coalesce(target.payload->>'userId',e::text),'role','authenticated')::text,true);
perform set_config('request.jwt.claim.sub',coalesce(target.payload->>'userId',e::text),true);
execute format('select public.%I(%s)',rpc,array_to_string(expressions,','))into result using body;
if rpc='attend_workspace'then result:=result||jsonb_build_object('preview',true);end if;
perform set_config('hodoory.preview_employee','',true);perform set_config('request.jwt.claims',coalesce(claims,''),true);perform set_config('request.jwt.claim.sub',coalesce(sub,''),true);
return result;
exception when others then
 perform set_config('hodoory.preview_employee','',true);perform set_config('request.jwt.claims',coalesce(claims,''),true);perform set_config('request.jwt.claim.sub',coalesce(sub,''),true);raise;
end$$;
revoke all on function attend_private.preview_read(uuid,uuid,text,jsonb)from public,anon;
grant execute on function attend_private.preview_read(uuid,uuid,text,jsonb)to authenticated;
create or replace function public.hodoory_preview(p_tenant uuid,p_employee uuid,p_rpc text,p_args jsonb default '{}')returns jsonb language sql security invoker set search_path=''as $$select attend_private.preview_read(p_tenant,p_employee,p_rpc,p_args)$$;
revoke all on function public.hodoory_preview(uuid,uuid,text,jsonb)from public,anon;
grant execute on function public.hodoory_preview(uuid,uuid,text,jsonb)to authenticated;
notify pgrst,'reload schema';
