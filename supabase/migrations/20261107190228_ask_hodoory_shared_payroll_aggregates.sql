-- Read-only payroll aggregates: no workspace, support, entitlement or raw daily-record payloads.
create or replace function attend_private.ask_payroll(t uuid,date_from date,date_to date,branch uuid,employee uuid)returns jsonb
language plpgsql security definer set search_path=''as $$
declare r text;c jsonb;es jsonb;bs jsonb;pay jsonb;paid jsonb;locked boolean;mon date;m text;snapshots jsonb:='[]';
begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 r:=attend_private.role_for(t);if r is null or r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
 if not attend_private.is_live(t)and r<>'platform_owner'then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 if date_from is null or date_to is null or date_to<date_from or date_to-date_from>365 or date_from<'2000-01-01'::date or date_to>'2099-12-31'::date or date_from<>date_trunc('month',date_from)::date or date_to<>(date_trunc('month',date_to)+interval'1 month'-interval'1 day')::date then raise exception 'REPORT_FULL_MONTHS';end if;
 if branch is not null and not exists(select from attend_private.branches b where b.tenant_id=t and b.id=branch)then raise exception 'BRANCH_NOT_FOUND';end if;
 if employee is not null and not exists(select from attend_private.employees e where e.tenant_id=t and e.id=employee and(branch is null or e.payload->>'branchId'=branch::text))then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 select payload||jsonb_build_object('id',id)into c from attend_private.tenants where id=t;
 select coalesce(jsonb_agg((e.payload-'salary'-'email'-'userId'-'leaveBalance'-'permissionBalance'-'requestException')||jsonb_build_object('id',e.id)order by e.id),'[]')into es from attend_private.employees e where e.tenant_id=t and(branch is null or e.payload->>'branchId'=branch::text)and(employee is null or e.id=employee);
 select coalesce(jsonb_agg(b.payload||jsonb_build_object('id',b.id)order by b.id),'[]')into bs from attend_private.branches b where b.tenant_id=t;
 mon:=date_trunc('month',date_from)::date;
 while mon<=date_to loop
  m:=to_char(mon,'YYYY-MM');select exists(select from attend_private.month_locks where tenant_id=t and month=m)into locked;
  if locked then
   select coalesce(jsonb_object_agg(p.employee_id::text,p.payload),'{}')into pay from attend_private.closed_payroll p where p.tenant_id=t and p.month=m and p.employee_id in(select(x->>'id')::uuid from jsonb_array_elements(es)x);
  else
   with scoped as(select e.id,(e.payload->>'salary')::numeric base from attend_private.employees e where e.tenant_id=t and e.id in(select(x->>'id')::uuid from jsonb_array_elements(es)x)),
   rec as(select x.employee_id,sum(case when coalesce((x.payload->>'waived')::boolean,false)then 0 else coalesce((x.payload->>'deduction')::numeric,0)end)ded,sum(case when coalesce((x.payload->>'overtimeApproved')::boolean,false)then coalesce((x.payload->>'overtime')::numeric,0)else 0 end)overpay from attend_private.records x join scoped e on e.id=x.employee_id where x.tenant_id=t and x.day>=mon and x.day<mon+interval'1 month' group by x.employee_id),
   adj as(select x.employee_id,sum((x.payload->>'amount')::numeric)filter(where x.payload->>'kind'='bonus')bon,sum((x.payload->>'amount')::numeric)filter(where x.payload->>'kind'='deduction')ded from attend_private.adjustments x join scoped e on e.id=x.employee_id where x.tenant_id=t and x.month=m group by x.employee_id),
   loans as(select x.employee_id,sum(x.amount)due from attend_private.loan_installments x join scoped e on e.id=x.employee_id where x.tenant_id=t and x.month=m group by x.employee_id),
   totals as(select e.id,e.base,round(coalesce(rec.ded,0)+coalesce(adj.ded,0)+coalesce(loans.due,0),2)ded,round(coalesce(adj.bon,0),2)bon,round(coalesce(rec.overpay,0),2)overpay,coalesce(loans.due,0)due from scoped e left join rec on rec.employee_id=e.id left join adj on adj.employee_id=e.id left join loans on loans.employee_id=e.id)
   select coalesce(jsonb_object_agg(id::text,jsonb_build_object('base',base,'deduction',ded,'bonus',bon,'overtime',overpay,'loanDeduction',due,'net',round(base-ded+bon+overpay,2))),'{}')into pay from totals;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('employeeId',x.employee_id,'month',x.month,'net',x.net,'loanDeduction',x.loan_deduction,'confirmedAt',x.confirmed_at,'reference',x.reference)),'[]')into paid from attend_private.salary_disbursements x where x.tenant_id=t and x.month=m and x.employee_id in(select(z->>'id')::uuid from jsonb_array_elements(es)z);
  snapshots:=snapshots||jsonb_build_array(jsonb_build_object('month',m,'state',jsonb_build_object('company',c,'me',jsonb_build_object('id',auth.uid(),'role',r,'employeeId','','branchId','','name',''),'employees',es,'branches',bs,'reportPayrollMonth',m,'reportPayroll',pay,'frozenPayroll',case when locked then pay else '{}'::jsonb end,'closedMonths',case when locked then jsonb_build_array(m)else '[]'::jsonb end,'salaryDisbursements',paid,'records','[]'::jsonb,'requests','[]'::jsonb,'adjustments','[]'::jsonb,'tickets','[]'::jsonb,'notices','[]'::jsonb,'audit','[]'::jsonb)));
  mon:=(mon+interval'1 month')::date;
 end loop;
 return jsonb_build_object('from',date_from,'to',date_to,'generatedAt',now(),'snapshots',snapshots);
end$$;
revoke all on function attend_private.ask_payroll(uuid,date,date,uuid,uuid)from public,anon,authenticated;
grant execute on function attend_private.ask_payroll(uuid,date,date,uuid,uuid)to authenticated;
create or replace function public.hodoory_ask_payroll(p_tenant uuid,p_from date,p_to date,p_branch uuid default null,p_employee uuid default null)returns jsonb language sql security invoker set search_path=''as $$select attend_private.ask_payroll(p_tenant,p_from,p_to,p_branch,p_employee)$$;
revoke all on function public.hodoory_ask_payroll(uuid,date,date,uuid,uuid)from public,anon;
grant execute on function public.hodoory_ask_payroll(uuid,date,date,uuid,uuid)to authenticated;
