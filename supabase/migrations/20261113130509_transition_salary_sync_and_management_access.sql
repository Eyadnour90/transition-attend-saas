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
aid:=coalesce(aid,gen_random_uuid());
insert into attend_private.adjustments(id,tenant_id,employee_id,month,payload)values(aid,t,e.id,mon,jsonb_build_object('kind',case when delta>=0 then'bonus'else'deduction'end,'mode','cash','value',abs(delta),'amount',abs(delta),'reason','مستحقات السيلز والعمولات والمدفوعات — من نظام السيلز','legacySales',true))on conflict(id)do update set payload=excluded.payload;
end loop;
insert into attend_private.worker_runs(job,ok,detail)values('transition-sales:'||t::text||':'||mon,true,'{}');
end$$;
create function public.hodoory_transition_sales_apply(p_tenant uuid,p_month text,p_accounts jsonb)returns void language sql security invoker set search_path='' as $$select attend_private.transition_sales_apply(p_tenant,p_month,p_accounts)$$;
revoke all on function attend_private.transition_sales_apply(uuid,text,jsonb),public.hodoory_transition_sales_apply(uuid,text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.transition_sales_apply(uuid,text,jsonb),public.hodoory_transition_sales_apply(uuid,text,jsonb)to service_role;
