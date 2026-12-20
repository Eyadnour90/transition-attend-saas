create or replace function attend_private.transition_sales_apply(t uuid,mon text,accounts jsonb)returns void language plpgsql security definer set search_path='' as $$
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
