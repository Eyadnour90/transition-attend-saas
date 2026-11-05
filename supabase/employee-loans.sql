-- Premium employee advances. Ledger writes stay behind the existing checked command pipeline.
create table attend_private.employee_loans(id uuid primary key default gen_random_uuid(),tenant_id uuid not null,employee_id uuid not null,amount numeric(14,2)not null check(amount>0),installment_count integer not null check(installment_count between 1 and 60),currency text not null,status text not null default 'pending'check(status in('pending','approved','rejected','cancelled','disbursed','settled')),reason text not null,decision text not null default '',first_month text,revision integer not null default 1,requested_by uuid not null,requested_at timestamptz not null default now(),approved_by uuid,approved_at timestamptz,disbursed_by uuid,disbursed_at timestamptz,disbursement_method text,disbursement_reference text,foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id),unique(tenant_id,id));
alter table attend_private.employee_loans enable row level security;
create index employee_loans_tenant_employee on attend_private.employee_loans(tenant_id,employee_id,requested_at desc);
create unique index employee_loan_one_pending on attend_private.employee_loans(tenant_id,employee_id)where status='pending';
create table attend_private.loan_installments(tenant_id uuid not null,loan_id uuid not null,number integer not null,employee_id uuid not null,month text not null,amount numeric(14,2)not null check(amount>0),paid_at timestamptz,primary key(loan_id,number),foreign key(tenant_id,loan_id)references attend_private.employee_loans(tenant_id,id),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
alter table attend_private.loan_installments enable row level security;
create index loan_installments_due on attend_private.loan_installments(tenant_id,employee_id,month);
create table attend_private.salary_disbursements(tenant_id uuid not null,employee_id uuid not null,month text not null,net numeric(14,2)not null,loan_deduction numeric(14,2)not null,confirmed_by uuid not null,confirmed_at timestamptz not null default now(),reference text not null,primary key(tenant_id,employee_id,month),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
alter table attend_private.salary_disbursements enable row level security;
revoke all on attend_private.employee_loans,attend_private.loan_installments,attend_private.salary_disbursements from public,anon,authenticated;
create function attend_private.loan_authority(t uuid,permission text)returns boolean language sql stable security definer set search_path='' as $$select coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->permission='true'::jsonb)),false)$$;
revoke all on function attend_private.loan_authority(uuid,text)from public,anon,authenticated;
create function attend_private.loan_due(t uuid,e uuid,mon text)returns numeric language sql stable security definer set search_path='' as $$select coalesce(sum(amount),0)from attend_private.loan_installments where tenant_id=t and employee_id=e and month=mon$$;
revoke all on function attend_private.loan_due(uuid,uuid,text)from public,anon,authenticated;
create function attend_private.loan_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);kind text:=c->>'type';co jsonb;emp jsonb;l attend_private.employee_loans;target uuid;row_id uuid;amt numeric;cnt integer;firstmon text;currmon text;due numeric;frozen jsonb;part numeric;remaining numeric;i integer;mon text;begin
if auth.uid()is null or r is null or r='support'then raise exception 'FORBIDDEN';end if;
select payload into co from attend_private.tenants where id=t;currmon:=to_char(now()at time zone(co->'policy'->>'timezone'),'YYYY-MM');
if kind<>'payroll.paid'and co->>'plan'<>'premium'then raise exception 'LOANS_PREMIUM_ONLY';end if;
if kind='payroll.paid'then
 if r not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
 perform attend_private.require_json(c,array['employeeId','month','reference','confirmed'],array['string','string','string','boolean'],'INVALID_LOAN');target:=(c->>'employeeId')::uuid;mon:=c->>'month';
 if c->'confirmed'<>'true'::jsonb or mon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'or mon>currmon or length(trim(c->>'reference'))not between 1 and 200 then raise exception 'INVALID_LOAN';end if;
 if exists(select from attend_private.salary_disbursements where tenant_id=t and employee_id=target and month=mon)then raise exception 'PAYROLL_ALREADY_PAID';end if;
 if not exists(select from attend_private.month_locks where tenant_id=t and month=mon)then raise exception 'CLOSE_PAYROLL_FIRST';end if;
 select payload into frozen from attend_private.closed_payroll where tenant_id=t and employee_id=target and month=mon;if frozen is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 due:=attend_private.loan_due(t,target,mon);if co->>'plan'<>'premium'and due=0 then raise exception 'LOANS_PREMIUM_ONLY';end if;
 if(frozen->>'net')::numeric<0 then raise exception 'NEGATIVE_NET_PAY';end if;
 if due<>coalesce((frozen->>'loanDeduction')::numeric,0)then raise exception 'STALE_PAYROLL';end if;
 insert into attend_private.salary_disbursements(tenant_id,employee_id,month,net,loan_deduction,confirmed_by,reference)values(t,target,mon,(frozen->>'net')::numeric,due,auth.uid(),trim(c->>'reference'));
 update attend_private.loan_installments set paid_at=now()where tenant_id=t and employee_id=target and month=mon and paid_at is null;
 update attend_private.employee_loans ll set status='settled',revision=revision+1 where tenant_id=t and employee_id=target and status='disbursed'and not exists(select from attend_private.loan_installments ii where ii.loan_id=ll.id and ii.paid_at is null);
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'تأكيد صرف الراتب / Salary payment confirmed',mon||' · تم تسجيل صرف راتبك وتسوية أقساط الشهر. / Salary and this month’s installments recorded.'from attend_private.members where tenant_id=t and employee_id=target;
 return '{"ok":true}';
end if;
if kind='loan.request'then
 perform attend_private.require_json(c,array['employeeId','amount','installments','reason'],array['string','number','number','string'],'INVALID_LOAN');target:=(c->>'employeeId')::uuid;
 if r not in('owner','platform_owner')and not exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=target)then raise exception 'FORBIDDEN';end if;
 select payload into emp from attend_private.employees where tenant_id=t and id=target and payload->'active'='true'::jsonb;if emp is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 amt:=(c->>'amount')::numeric;cnt:=(c->>'installments')::numeric;
 if(c->>'installments')::numeric<>trunc((c->>'installments')::numeric)or cnt not between 1 and 60 or amt<=0 or amt>10000000 or amt<>round(amt,2)or amt*100<cnt or length(trim(c->>'reason'))not between 1 and 1000 then raise exception 'INVALID_LOAN';end if;
 if exists(select from attend_private.employee_loans where tenant_id=t and employee_id=target and status='pending')then raise exception 'LOAN_PENDING';end if;
 if(select count(*)from attend_private.employee_loans where tenant_id=t and employee_id=target and status in('approved','disbursed'))>=5 then raise exception 'LOAN_LIMIT';end if;
 insert into attend_private.employee_loans(tenant_id,employee_id,amount,installment_count,currency,reason,requested_by)values(t,target,amt,cnt,co->'policy'->>'currency',trim(c->>'reason'),auth.uid())returning id into row_id;
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'طلب سلفة جديد / New advance request',emp->>'name'from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and e.payload->'active'='true'::jsonb and(m.role='owner'or m.role='hr'and e.payload->'canApproveLoans'='true'::jsonb);
 return jsonb_build_object('ok',true,'id',row_id);
end if;
perform attend_private.require_json(c,array['id','revision'],array['string','number'],'INVALID_LOAN');select *into l from attend_private.employee_loans where tenant_id=t and id=(c->>'id')::uuid for update;if not found then raise exception 'LOAN_NOT_FOUND';end if;
if r not in('owner','platform_owner','hr')and not exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=l.employee_id)then raise exception 'FORBIDDEN';end if;
if(c->>'revision')::numeric<>l.revision then raise exception 'STALE_LOAN';end if;
if kind='loan.cancel'then
 if l.status<>'pending'and not(l.status='approved'and attend_private.loan_authority(t,'canApproveLoans'))then raise exception 'LOAN_STATE';end if;
 if not attend_private.loan_authority(t,'canApproveLoans')and not exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=l.employee_id)then raise exception 'FORBIDDEN';end if;
 update attend_private.employee_loans set status='cancelled',revision=revision+1 where id=l.id;return '{"ok":true}';
elsif kind='loan.review'then
 if not attend_private.loan_authority(t,'canApproveLoans')then raise exception 'FORBIDDEN';end if;
 if l.status<>'pending'then raise exception 'LOAN_STATE';end if;
 if r='hr'and exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=l.employee_id)then raise exception 'LOAN_SELF_APPROVAL';end if;
 perform attend_private.require_json(c,array['approve','reason'],array['boolean','string'],'INVALID_LOAN');if length(trim(c->>'reason'))not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
 if c->'approve'='true'::jsonb then
  if l.currency<>co->'policy'->>'currency'then raise exception 'LOAN_CURRENCY_CHANGED';end if;
  perform attend_private.require_json(c,array['amount','installments','firstMonth'],array['number','number','string'],'INVALID_LOAN');amt:=(c->>'amount')::numeric;cnt:=(c->>'installments')::numeric;firstmon:=c->>'firstMonth';
  if(c->>'installments')::numeric<>trunc((c->>'installments')::numeric)or cnt not between 1 and 60 or amt<=0 or amt>10000000 or amt<>round(amt,2)or amt*100<cnt or firstmon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'or firstmon<currmon or to_date(firstmon||'-01','YYYY-MM-DD')>to_date(currmon||'-01','YYYY-MM-DD')+interval '24 months'then raise exception 'INVALID_LOAN';end if;
  if exists(select from attend_private.month_locks where tenant_id=t and month>=firstmon and month<to_char(to_date(firstmon||'-01','YYYY-MM-DD')+cnt*interval '1 month','YYYY-MM'))then raise exception 'MONTH_CLOSED';end if;
  update attend_private.employee_loans set amount=amt,installment_count=cnt,first_month=firstmon,status='approved',decision=trim(c->>'reason'),approved_by=auth.uid(),approved_at=now(),revision=revision+1 where id=l.id;
 else update attend_private.employee_loans set status='rejected',decision=trim(c->>'reason'),approved_by=auth.uid(),approved_at=now(),revision=revision+1 where id=l.id;end if;
elsif kind='loan.disburse'then
 if not attend_private.loan_authority(t,'canDisburseLoans')then raise exception 'FORBIDDEN';end if;if l.status<>'approved'then raise exception 'LOAN_STATE';end if;
 if r='hr'and exists(select from attend_private.members where tenant_id=t and user_id=auth.uid()and employee_id=l.employee_id)then raise exception 'LOAN_SELF_APPROVAL';end if;
 perform attend_private.require_json(c,array['firstMonth','method','reference','confirmed'],array['string','string','string','boolean'],'INVALID_LOAN');firstmon:=c->>'firstMonth';
 if c->'confirmed'<>'true'::jsonb or c->>'method'not in('cash','bank')or length(trim(c->>'reference'))not between 1 and 200 or firstmon!~'^20[0-9]{2}-(0[1-9]|1[0-2])$'or firstmon<currmon or to_date(firstmon||'-01','YYYY-MM-DD')>to_date(currmon||'-01','YYYY-MM-DD')+interval '24 months'then raise exception 'INVALID_LOAN';end if;
 if not exists(select from attend_private.employees where tenant_id=t and id=l.employee_id and payload->'active'='true'::jsonb)then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 if l.currency<>co->'policy'->>'currency'then raise exception 'LOAN_CURRENCY_CHANGED';end if;
 part:=floor(l.amount*100/l.installment_count)/100;remaining:=l.amount;
 for i in 1..l.installment_count loop
  mon:=to_char(to_date(firstmon||'-01','YYYY-MM-DD')+(i-1)*interval '1 month','YYYY-MM');perform attend_private.unlocked(t,mon);
  if exists(select from attend_private.salary_disbursements where tenant_id=t and employee_id=l.employee_id and month=mon)then raise exception 'PAYROLL_ALREADY_PAID';end if;
  amt:=case when i=l.installment_count then remaining else part end;remaining:=remaining-amt;
  insert into attend_private.loan_installments(tenant_id,loan_id,number,employee_id,month,amount)values(t,l.id,i,l.employee_id,mon,amt);
 end loop;
 update attend_private.employee_loans set status='disbursed',first_month=firstmon,disbursed_by=auth.uid(),disbursed_at=now(),disbursement_method=c->>'method',disbursement_reference=trim(c->>'reference'),revision=revision+1 where id=l.id;
else raise exception 'UNKNOWN_COMMAND';end if;
insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'تحديث السلفة / Advance updated',case when kind='loan.disburse'then'تم تسجيل صرف السلفة. راجع جدول الأقساط. / Disbursement recorded; review your installments.'else'تمت مراجعة طلب السلفة. / Your advance request was reviewed.'end from attend_private.members where tenant_id=t and employee_id=l.employee_id;
return '{"ok":true}';end$$;
revoke all on function attend_private.loan_command(uuid,jsonb)from public,anon,authenticated;
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:=$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$;if position(anchor in def)=0 then raise exception 'LOANS_COMMAND_ANCHOR';end if;def:=replace(def,anchor,$n$elsif kind like 'loan.%'or kind='payroll.paid'then result:=attend_private.loan_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$n$);
 anchor:=$f$val:=jsonb_build_object('requestException'$f$;if position(anchor in def)=0 then raise exception 'LOANS_GRANT_ANCHOR';end if;
 def:=replace(def,anchor,$n$if c?'canApproveLoans'and jsonb_typeof(c->'canApproveLoans')is distinct from'boolean'or c?'canDisburseLoans'and jsonb_typeof(c->'canDisburseLoans')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if role='hr'and(coalesce(c->'canApproveLoans',old->'canApproveLoans','false')is distinct from coalesce(old->'canApproveLoans','false')or coalesce(c->'canDisburseLoans',old->'canDisburseLoans','false')is distinct from coalesce(old->'canDisburseLoans','false'))then raise exception 'FORBIDDEN';end if;
if c->>'role'<>'hr'and(c->'canApproveLoans'='true'::jsonb or c->'canDisburseLoans'='true'::jsonb)then raise exception 'INVALID_PERMISSION';end if;
val:=jsonb_build_object('canApproveLoans',case when c->>'role'='hr'then coalesce(c->'canApproveLoans',old->'canApproveLoans','false')else 'false'::jsonb end,'canDisburseLoans',case when c->>'role'='hr'then coalesce(c->'canDisburseLoans',old->'canDisburseLoans','false')else 'false'::jsonb end)||jsonb_build_object('requestException'$n$);
 anchor:=$f$else delete from attend_private.month_locks where tenant_id=t and month=mon;$f$;if position(anchor in def)=0 then raise exception 'LOANS_REOPEN_ANCHOR';end if;def:=replace(def,anchor,$n$else if exists(select from attend_private.salary_disbursements where tenant_id=t and month=mon)then raise exception 'PAYROLL_ALREADY_PAID';end if;delete from attend_private.month_locks where tenant_id=t and month=mon;$n$);
 -- Currency changes cannot silently re-denominate an outstanding balance.
 anchor:=$f$p:=c->'policy';perform attend_private.valid_policy(p);$f$;if position(anchor in def)=0 then raise exception 'LOANS_CURRENCY_ANCHOR';end if;def:=replace(def,anchor,anchor||$n$if exists(select from attend_private.employee_loans where tenant_id=t and status in('approved','disbursed')and currency<>p->>'currency')then raise exception 'LOAN_CURRENCY_CHANGED';end if;$n$);execute def;
 def:=pg_get_functiondef('attend_private.freeze_payroll(uuid,text)'::regprocedure);anchor:=$f$insert into attend_private.closed_payroll values(t,mon,e.id,jsonb_build_object($f$;if position(anchor in def)=0 then raise exception 'LOANS_PAYROLL_ANCHOR';end if;def:=replace(def,anchor,$n$ded:=ded+attend_private.loan_due(t,e.id,mon);
insert into attend_private.closed_payroll values(t,mon,e.id,(case when attend_private.loan_due(t,e.id,mon)>0 then jsonb_build_object('loanDeduction',attend_private.loan_due(t,e.id,mon))else '{}'::jsonb end)||jsonb_build_object($n$);execute def;
 def:=pg_get_functiondef('attend_private.track_employee_history()'::regprocedure);def:=replace(def,$f$'requestException']$f$,$n$'requestException','canApproveLoans','canDisburseLoans']$n$);execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);anchor:='return outjson;end';if position(anchor in def)=0 then raise exception 'LOANS_WORKSPACE_ANCHOR';end if;def:=replace(def,anchor,$n$
if r<>'support'and(attend_private.is_live(t)or pr='platform_owner')then
outjson:=outjson||jsonb_build_object('loanDeductionsMonth',nowmonth,'loanDeductions',(select coalesce(jsonb_object_agg(employee_id::text,total),'{}')from(select employee_id,sum(amount)total from attend_private.loan_installments where tenant_id=t and month=nowmonth and(r in('owner','platform_owner','hr')or employee_id=emp)group by employee_id)x),'salaryDisbursements',(select coalesce(jsonb_agg(jsonb_build_object('employeeId',employee_id,'month',month,'net',net,'loanDeduction',loan_deduction,'confirmedAt',confirmed_at,'reference',reference)),'[]')from attend_private.salary_disbursements where tenant_id=t and month=nowmonth and(r in('owner','platform_owner','hr')or employee_id=emp)));
if c->>'plan'='premium'then
 outjson:=outjson||jsonb_build_object('loans',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'employeeId',q.employee_id,'amount',q.amount,'installments',q.installment_count,'currency',q.currency,'status',q.status,'reason',q.reason,'decision',q.decision,'firstMonth',q.first_month,'revision',q.revision,'requestedAt',q.requested_at,'approvedAt',q.approved_at,'disbursedAt',q.disbursed_at,'paid',coalesce((select sum(i.amount)from attend_private.loan_installments i where i.loan_id=q.id and paid_at is not null),0))order by q.requested_at desc),'[]')from(select *from attend_private.employee_loans where tenant_id=t and(r in('owner','platform_owner','hr')or employee_id=emp)and(status in('pending','approved','disbursed')or id in(select id from attend_private.employee_loans where tenant_id=t and(r in('owner','platform_owner','hr')or employee_id=emp)order by requested_at desc limit 100)))q));
 outjson:=outjson||jsonb_build_object('loanInstallments',(select coalesce(jsonb_agg(jsonb_build_object('loanId',loan_id,'number',number,'employeeId',employee_id,'month',month,'amount',amount,'paidAt',paid_at)order by month,number),'[]')from attend_private.loan_installments where tenant_id=t and loan_id in(select(x->>'id')::uuid from jsonb_array_elements(outjson->'loans')x)));
end if;end if;
return outjson;end$n$);execute def;
end$patch$;
