-- Independent owner-only grant, applied atomically with employee.save and its receipt.
create table attend_private.finance_readers(tenant uuid,employee uuid,granted_by uuid not null,granted_at timestamptz default now(),primary key(tenant,employee),foreign key(tenant,employee) references attend_private.employees(tenant_id,id) on delete cascade);
alter table attend_private.finance_readers enable row level security;
revoke all on attend_private.finance_readers from public,anon,authenticated;

create function attend_private.finance_grant()returns trigger language plpgsql security definer set search_path='' as $$
declare t uuid:=new.tenant_id; p jsonb:=new.payload; e uuid;
begin
 if tg_table_name='employees' then
 if p->>'role' is distinct from 'hr' or p->>'active' is distinct from 'true' or lower(p->>'email') is distinct from lower(old.payload->>'email') then
 delete from attend_private.finance_readers where tenant=t and employee=new.id;
 end if;return new;
 end if;
 if p->>'type'='employee.save' and p?'financeAccess' then
 if new.actor_id is distinct from auth.uid() or attend_private.role_for(t) is distinct from 'owner' or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 e:=(p->>'id')::uuid;
 if p->>'financeAccess'='confirm_financial_read_only' then
 if not exists(select from attend_private.employees where tenant_id=t and id=e and payload->>'role'='hr' and payload->>'active'='true')then raise exception 'FORBIDDEN';end if;
 insert into attend_private.finance_readers(tenant,employee,granted_by)values(t,e,new.actor_id)on conflict do nothing;
 elsif p->>'financeAccess'='revoke' then delete from attend_private.finance_readers where tenant=t and employee=e;
 else raise exception 'FORBIDDEN';end if;
 end if;return new;
end$$;
create trigger finance_access_saved after insert on attend_private.receipts for each row execute function attend_private.finance_grant();
create trigger finance_access_reset after update of payload on attend_private.employees for each row execute function attend_private.finance_grant();

revoke all on function attend_private.finance_grant() from public,anon,authenticated;

-- Read-only role projection. No payroll mutations, reviewer privileges or raw payment details.
create function public.hodoory_finance_access(t uuid,m text default null)returns jsonb
language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(t); allowed boolean; locked boolean; result jsonb;
begin
 if auth.uid() is null or r is null or r not in('hr','owner') or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) then raise exception 'FORBIDDEN';end if;
 allowed:=r='owner' or exists(select from attend_private.finance_readers g
 join attend_private.members a on a.tenant_id=g.tenant and a.employee_id=g.employee
 join attend_private.employees e on e.tenant_id=g.tenant and e.id=g.employee
 where g.tenant=t and a.user_id=auth.uid() and a.role='hr' and e.payload->>'role'='hr' and e.payload->>'active'='true');
 if m is null then return jsonb_build_object('allowed',allowed,'readers',case when r='owner' then coalesce((select jsonb_agg(employee) from attend_private.finance_readers where tenant=t),'[]') else '[]'::jsonb end);end if;
 if not allowed or m!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'FORBIDDEN';end if;
 locked:=exists(select from attend_private.month_locks where tenant_id=t and month=m);
 with source as (
 select b.id,b.payload,coalesce(i.items,'{}') v,prev.payload->'net' prior_net,
 case when locked then frozen.payload else attend_private.pay4_line(t,b.id,m) end as details,
 nullif(regexp_replace(lower(translate(i.items->>'account','٠١٢٣٤٥٦٧٨٩','0123456789')),'[[:space:]-]+','','g'),'') acct
 from attend_private.employees b
 left join attend_private.pay4_inputs i on i.tenant=t and i.employee=b.id and i.period=m
 left join attend_private.closed_payroll frozen on frozen.tenant_id=t and frozen.employee_id=b.id and frozen.month=m
 left join attend_private.closed_payroll prev on prev.tenant_id=t and prev.employee_id=b.id and prev.month=to_char(to_date(m||'-01','YYYY-MM-DD')-interval '1 month','YYYY-MM')
 where b.tenant_id=t and (not locked or frozen.employee_id is not null)
 ), safe as (
 select *,case when acct is not null then min(id::text) over(partition by acct) end account_group from source
 )
 select jsonb_build_object('locked',locked,'rows',coalesce(jsonb_agg(jsonb_build_object(
 'employee',id,'name',payload->>'name','active',payload->'active','previous',prior_net,
 'line',details-'items'-'account'-'bank'-'reason',
 'items',(v-'bank'-'account'-'reason'-'fineRef'-'expenseRef')||jsonb_build_object(
 'account',account_group,'bank',coalesce(v->>'bank','')<>'','fineRef',coalesce(v->>'fineRef','')<>'','expenseRef',coalesce(v->>'expenseRef','')<>'')
 ) order by id),'[]'),
 'contracts',coalesce((select jsonb_agg(jsonb_build_object('employee',employee,'starts',starts,'until_date',until_date)) from attend_private.hr5_cases where tenant=t and kind='contract' and status='done' and signature is not null and until_date is not null),'[]'))
 into result from safe;
 return result;
end$$;
revoke all on function public.hodoory_finance_access(uuid,text) from public,anon;
grant execute on function public.hodoory_finance_access(uuid,text) to authenticated;
notify pgrst,'reload schema';
