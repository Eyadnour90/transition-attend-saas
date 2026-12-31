-- All compensation is effective for one named monthly period. Existing months remain untouched.
create table attend_private.pay4_inputs(
 tenant uuid,employee uuid,period text,items jsonb not null,revision int default 1,changed_by uuid not null,changed_at timestamptz default now(),
 primary key(tenant,period,employee), foreign key(tenant,employee) references attend_private.employees(tenant_id,id));
create table attend_private.pay4_runs(
 tenant uuid references attend_private.tenants(id),period text,reviewer uuid,stage text default 'draft',signature text,approved_by uuid,note text,primary key(tenant,period));
create table attend_private.pay4_log(
 tenant uuid,employee uuid,period text,actor uuid,event text,stamp timestamptz default now(),before_data jsonb,after_data jsonb);
create index pay4_history on attend_private.pay4_log(tenant,employee,stamp desc);
alter table attend_private.pay4_inputs enable row level security;
alter table attend_private.pay4_runs enable row level security;
alter table attend_private.pay4_log enable row level security;
revoke all on attend_private.pay4_inputs,attend_private.pay4_runs,attend_private.pay4_log from public,anon,authenticated;

create table attend_private.pay4_claims(
 id uuid primary key,tenant uuid not null,employee uuid not null,period text not null,amount numeric(12,2) not null check(amount>0),ref text not null,
 submitted uuid not null,created_at timestamptz default now(),status text default 'pending' check(status in ('pending','approved','rejected')),decision text,decided_by uuid,decided_at timestamptz,
 foreign key(tenant,employee) references attend_private.employees(tenant_id,id),unique(tenant,employee,ref));
alter table attend_private.pay4_claims enable row level security;
revoke all on attend_private.pay4_claims from public,anon,authenticated;
create index pay4_claims_period on attend_private.pay4_claims(tenant,period,employee);
create function public.payroll_claim(t uuid,m text,op text default 'list',args jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();e uuid;r text;id0 uuid:=(args->>'id')::uuid;v attend_private.pay4_claims;amt numeric;memo text:=trim(args->>'note');
begin
 if m is null or m!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or u is null or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 if op<>'list' then perform 1 from attend_private.tenants where id=t for update;end if;
 r:=attend_private.role_for(t);
 if not attend_private.is_live(t) or r is null or r='support' then raise exception 'FORBIDDEN';end if;
 select employee_id into e from attend_private.members where tenant_id=t and user_id=u;
 if op='list' then return coalesce((select jsonb_agg(jsonb_build_object('id',id,'employee',employee,'amount',amount,'ref',ref,'status',status,'decision',decision)order by created_at desc) from attend_private.pay4_claims where tenant=t and period=m and (r in ('owner','platform_owner') or employee=e)),'[]');end if;
 perform attend_private.unlocked(t,m||'-01');
 if id0 is null or coalesce(length(memo),0) not between 1 and 180 then raise exception 'INVALID_CLAIM';end if;
 if op='add' and e is not null and r not in('owner','platform_owner')then
 amt:=(args->>'amount')::numeric;
 if amt is null or amt not between 0.01 and 99999999 or amt<>round(amt,2)then raise exception 'INVALID_CLAIM';end if;
 insert into attend_private.pay4_claims(id,tenant,employee,period,amount,ref,submitted)values(id0,t,e,m,amt,memo,u);
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'طلب استرداد مصروفات',m from attend_private.members where tenant_id=t and role='owner';
 elsif op in('approve','reject')and r in('owner','platform_owner')then
 update attend_private.pay4_claims set status=case when op='approve'then 'approved'else 'rejected'end,decision=memo,decided_by=u,decided_at=now()
 where id=id0 and tenant=t and period=m and status='pending' and submitted<>u returning * into v;
 if not found then raise exception 'STALE_CLAIM';end if;
 if op='approve' then
 insert into attend_private.pay4_inputs(tenant,employee,period,items,changed_by)values(t,v.employee,m,'{}',u) on conflict do nothing;
 update attend_private.pay4_runs set stage='draft',signature=null,approved_by=null where tenant=t and period=m;
 end if;
 insert into attend_private.notices(tenant_id,user_id,title,body)values(t,v.submitted,case when op='approve'then 'اعتماد المصروف'else 'رفض المصروف'end,memo);
 else raise exception 'FORBIDDEN';end if;
 return '{"ok":true}';
end$$;
revoke all on function public.payroll_claim(uuid,text,text,jsonb) from public,anon;
grant execute on function public.payroll_claim(uuid,text,text,jsonb) to authenticated;

create function attend_private.eg_salary_tax(annual numeric)returns numeric language plpgsql immutable set search_path='' as $$
declare x numeric:=greatest(0,floor(annual/10)*10); cut numeric[]:=array[40000,55000,70000,200000,400000,1200000];rates numeric[]:=array[0,.1,.15,.2,.225,.25];lo numeric:=0;due numeric:=0;first_i int;
begin
 first_i:=case when x>1200000 then 6 else 1 end;
 if x>600000 and x<=700000 then first_i:=2;
 elsif x>700000 and x<=800000 then first_i:=3;
 elsif x>800000 and x<=900000 then first_i:=4;
 elsif x>900000 and x<=1200000 then first_i:=5;end if;
 for i in first_i..6 loop
 due:=due+greatest(0,least(x,cut[i])-lo)*rates[i];lo:=cut[i];
 end loop;
 return round(due+greatest(0,x-1200000)*.275,2);
end$$;

create function attend_private.pay4_line(t uuid,e uuid,m text)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 profile jsonb;v jsonb;hourly jsonb;start_d date:=to_date(m||'-01','YYYY-MM-DD');last_d date:=(start_d+interval '1 month')::date-1;
 a date;z date; days int;attended int; normal numeric;raise_amt numeric;basic numeric;variable numeric;allowance numeric;incentives numeric;
 penalties numeric;otherded numeric;otherbon numeric;ot numeric;loan numeric;ins numeric:=0;org numeric:=0;tax numeric:=0;fund numeric:=0;
 gross numeric;net numeric;ded numeric;expenses numeric;finalpay numeric;insbase numeric;bonus numeric;pending int;
begin
 select payload into profile from attend_private.employees where tenant_id=t and id=e;
 if not found then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 select items into v from attend_private.pay4_inputs where tenant=t and employee=e and period=m;
 v:=coalesce(v,'{}');
 a:=greatest(start_d,(v->>'joined')::date);z:=least(last_d,(v->>'left')::date);days:=greatest(0,z-a+1);
 if to_regprocedure('attend_private.transition_salary(uuid,uuid,text)') is not null then
 execute 'select case when exists(select from attend_private.internal_companies where tenant_id=$1) then attend_private.transition_salary($1,$2,$3) end' into normal using t,e,m;
 end if;
 normal:=coalesce((v->>'basic')::numeric,normal,(profile->>'salary')::numeric,0);
 raise_amt:=round(normal*coalesce((v->>'raisePct')::numeric,0)/100,2);
 hourly:=attend_private.hourly_total(t,e,m);
 select count(*) filter(where attend_private.work_minutes(payload)>0 and day between a and z),
 coalesce(sum((payload->>'deduction')::numeric) filter(where not coalesce((payload->>'waived')::boolean,false) and day between a and z),0),
 coalesce(sum((payload->>'overtime')::numeric) filter(where payload->>'overtimeApproved'='true' and day between a and z),0),
 count(*) filter(where (coalesce(payload->>'inTime','')<>'' and (attend_private.work_minutes(payload)is null or day not between a and z)) or payload->>'reviewTravel'='true')
 into attended,penalties,ot,pending from attend_private.records where tenant_id=t and employee_id=e and day between start_d and last_d;
 if hourly is not null and v?'daily' then raise exception 'DAILY_HOURLY_CONFLICT';end if;
 if hourly is not null or v?'daily' then
 basic:=coalesce((hourly->>'base')::numeric,attended*(v->>'daily')::numeric);penalties:=0;ot:=0;
 else basic:=round((normal+raise_amt)*days/(last_d-start_d+1),2);end if;
 select coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='deduction'),0),
 coalesce(sum((payload->>'amount')::numeric)filter(where payload->>'kind'='bonus'),0) into otherded,otherbon from attend_private.adjustments where tenant_id=t and employee_id=e and month=m;
 loan:=attend_private.loan_due(t,e,m);
 allowance:=coalesce((v->>'transport')::numeric,0)+coalesce((v->>'housing')::numeric,0)+coalesce((v->>'meals')::numeric,0);
 variable:=coalesce((v->>'variable')::numeric,0)+coalesce((v->>'commission')::numeric,0)+round(coalesce((v->>'sales')::numeric,0)*coalesce((v->>'commissionPct')::numeric,0)/100,2);
 incentives:=coalesce((v->>'monthly')::numeric,0)+coalesce((v->>'quarterly')::numeric,0);
 finalpay:=coalesce((v->>'severance')::numeric,0)+coalesce((v->>'leavePay')::numeric,0);
 expenses:=coalesce((v->>'expenses')::numeric,0)+(select coalesce(sum(amount),0) from attend_private.pay4_claims where tenant=t and employee=e and period=m and status='approved');
 bonus:=otherbon+allowance+variable+incentives+coalesce((v->>'retroPlus')::numeric,0)+finalpay;
 gross:=basic+bonus+ot;
 if v?'insured' then
 insbase:=(v->>'insured')::numeric;
 ins:=round(insbase*.11,2);org:=round(insbase*.1875,2);
 end if;
 if v->>'tax'='true' then
 tax:=round(attend_private.eg_salary_tax((coalesce((v->>'taxable')::numeric,gross)-ins)*12-20000)/12,2);
 fund:=round(gross*.0005,2);
 end if;
 tax:=coalesce((v->>'taxOverride')::numeric,tax);
 ded:=penalties+otherded+loan+coalesce((v->>'fine')::numeric,0)+coalesce((v->>'retroMinus')::numeric,0)+ins+tax+fund;
 net:=gross+expenses-ded;
 return jsonb_build_object('base',basic,'bonus',bonus+expenses,'deduction',ded,'overtime',ot,'net',net,'loanDeduction',loan,
 'gross',gross,'employerCost',gross+org+expenses,'employerInsurance',org,'employeeInsurance',ins,'tax',tax,'fund',fund,'monthlyBase',normal,'raiseAmount',raise_amt,'allowance',allowance,'variable',variable,'incentive',incentives,'expenses',expenses,'finalPay',finalpay,'days',days,'attended',attended,'pending',pending,'month',m,'hourly',hourly,'items',v-'bank'-'account'-'reason');
end$$;

create function attend_private.pay4_digest(t uuid,m text)returns text language sql stable security definer set search_path='' as $$
 select md5(coalesce(jsonb_agg(jsonb_build_array(e.id,e.payload->'name',e.payload->'active',i.revision,attend_private.pay4_line(t,e.id,m)) order by e.id)::text,'[]'))
 from attend_private.employees e left join attend_private.pay4_inputs i on i.tenant=t and i.employee=e.id and i.period=m where e.tenant_id=t
$$;
create function attend_private.pay4_hr(t uuid,u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from attend_private.members a join attend_private.employees b on b.tenant_id=t and b.id=a.employee_id where a.tenant_id=t and a.user_id=u and a.role='hr' and b.payload->>'active'='true' and b.payload->'adminActions'?'month.close')
$$;
create function public.payroll_four(t uuid,m text,op text default 'view',args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();r text;own boolean;reviewer_ok boolean;e uuid:=(args->>'employee')::uuid;rev uuid;v jsonb:=args->'items';k text;x jsonb;oldrow attend_private.pay4_inputs;runrow attend_private.pay4_runs;digest text;result jsonb;lastmon text;locked boolean;reason text:=left(trim(args->>'reason'),300);h jsonb;
begin
 if m is null or m!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or u is null or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 if op<>'view' then perform 1 from attend_private.tenants where id=t for update;end if;
 r:=attend_private.role_for(t);own:=coalesce(r in('owner','platform_owner'),false);
 if not attend_private.is_live(t) or r is null then raise exception 'FORBIDDEN';end if;
 select * into runrow from attend_private.pay4_runs where tenant=t and period=m;
 reviewer_ok:=coalesce(r='hr' and runrow.reviewer=u and attend_private.pay4_hr(t,u),false);
 if not own and not reviewer_ok then raise exception 'FORBIDDEN';end if;
 locked:=exists(select from attend_private.month_locks where tenant_id=t and month=m);
 if op='view'then
 lastmon:=to_char(to_date(m||'-01','YYYY-MM-DD')-interval '1 month','YYYY-MM');
 digest:=attend_private.pay4_digest(t,m);
 select jsonb_build_object('locked',locked,'signature',digest,'stage',case when locked then 'closed' when runrow.signature is distinct from digest then 'draft' else coalesce(runrow.stage,'draft')end,
 'reviewer',runrow.reviewer,'note',runrow.note,'rows',coalesce(jsonb_agg(jsonb_build_object('employee',b.id,'name',b.payload->>'name','active',b.payload->'active','revision',coalesce(i.revision,0),
 'items',case when own then coalesce(i.items,'{}')else coalesce(i.items,'{}')-'account'-'bank' end,'previous',prev.payload->'net',
 'line',case when locked then frozen.payload else attend_private.pay4_line(t,b.id,m) end)order by b.id),'[]'))
 into result from attend_private.employees b
 left join attend_private.pay4_inputs i on i.tenant=t and i.employee=b.id and i.period=m
 left join attend_private.closed_payroll frozen on frozen.tenant_id=t and frozen.employee_id=b.id and frozen.month=m
 left join attend_private.closed_payroll prev on prev.tenant_id=t and prev.employee_id=b.id and prev.month=lastmon
 where b.tenant_id=t and (not locked or frozen.employee_id is not null);
 if own then
 result:=result||jsonb_build_object('reviewers',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'name',b.payload->>'name'))from attend_private.members a join attend_private.employees b on b.id=a.employee_id and b.tenant_id=t where a.tenant_id=t and attend_private.pay4_hr(t,a.user_id)),'[]'),
 'templates',coalesce((select jsonb_agg(z)from(select distinct on (items->>'grade') items->>'grade' as grade,items->'minimum' as minimum,items->'maximum' as maximum from attend_private.pay4_inputs where tenant=t and items?'grade' order by items->>'grade',changed_at desc)z),'[]'),
 'lastTerms',(select jsonb_strip_nulls(jsonb_build_object('grade',i.items->'grade','minimum',i.items->'minimum','maximum',i.items->'maximum','basic',(coalesce((i.items->>'basic')::numeric,(b.payload->>'salary')::numeric)+round(coalesce((i.items->>'basic')::numeric,(b.payload->>'salary')::numeric)*coalesce((i.items->>'raisePct')::numeric,0)/100,2)),'title',i.items->'title','transport',i.items->'transport','housing',i.items->'housing','meals',i.items->'meals','bank',i.items->'bank','account',i.items->'account')) from attend_private.pay4_inputs i join attend_private.employees b on b.tenant_id=t and b.id=i.employee where i.tenant=t and i.employee=e and i.period<m order by i.period desc limit 1),
 'history',coalesce((select jsonb_agg(z)from(select event,period,stamp as at_time,actor,before_data-'account'-'bank' as prior,after_data-'account'-'bank' as updated from attend_private.pay4_log where tenant=t and employee=e order by stamp desc limit 50)z),'[]'));
 end if;
 return result;
 end if;
 if locked then raise exception 'MONTH_CLOSED';end if;
 if op='save' and own then
 if not exists(select from attend_private.employees where tenant_id=t and id=e)then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 if jsonb_typeof(v) is distinct from 'object' or octet_length(v::text)>8000 then raise exception 'INVALID_PAY';end if;
 for k,x in select key,value from jsonb_each(v) loop
 if k in('grade','title','reason','bank','account','expenseRef','fineRef','joined','left','retroMonth','promotionDate','raiseDate')then
 if jsonb_typeof(x)<>'string' or length(trim(v->>k)) not between 1 and 240 then raise exception 'INVALID_PAY';end if;
 elsif k='tax' then if jsonb_typeof(x)<>'boolean' then raise exception 'INVALID_PAY';end if;
 elsif k in('minimum','maximum','basic','raisePct','daily','variable','transport','housing','meals','commission','commissionPct','sales','monthly','quarterly','insured','taxable','taxOverride','retroPlus','retroMinus','fine','expenses','severance','leavePay')then
 if jsonb_typeof(x)<>'number' or (v->>k)::numeric not between 0 and 99999999 or (v->>k)::numeric<>round((v->>k)::numeric,2)then raise exception 'INVALID_PAY';end if;
 else raise exception 'INVALID_PAY';end if;
 end loop;
 if (v->>'commissionPct')::numeric>100 or (v->>'raisePct')::numeric>1000 or (v->>'daily')::numeric<=0 or (v->>'minimum')::numeric>(v->>'maximum')::numeric then raise exception 'INVALID_PAY';end if;
 if (v?'taxable' or v?'insured' or v->>'tax'='true') and (left(m,4)<>'2026' or (select upper(payload->'policy'->>'currency') from attend_private.tenants where id=t) is distinct from 'EGP') then raise exception 'REVIEW_TAX_YEAR';end if;
 if v?'insured' and (v->>'insured')::numeric not between 2700 and 16700 then raise exception 'INVALID_INSURED';end if;
 if (v?'fine' and not v?'fineRef') or (v?'expenses' and not v?'expenseRef') or ((v?'retroPlus' or v?'retroMinus') and (not v?'retroMonth' or v->>'retroMonth'!~'^20[0-9]{2}-(0[1-9]|1[0-2])$' or v->>'retroMonth'>=m))then raise exception 'REFERENCE_REQUIRED';end if;
 if (v?'severance' or v?'leavePay') and not v?'left' then raise exception 'END_DATE_REQUIRED';end if;
 if v?'joined' and (v->>'joined')::date>=(to_date(m||'-01','YYYY-MM-DD')+interval '1 month') or (v->>'left')::date<(v->>'joined')::date or (v?'left' and to_char((v->>'left')::date,'YYYY-MM')<>m) then raise exception 'INVALID_DATE';end if;
 foreach k in array array['raiseDate','promotionDate'] loop
 if v?k and to_char((v->>k)::date,'YYYY-MM')<>m then raise exception 'INVALID_DATE';end if;end loop;
 if v?'daily' and (v?'raisePct' or v?'basic') then raise exception 'INVALID_PAY';end if;
 if v?'account' and (not v?'bank' or v->>'account'!~'^[0-9A-Za-z]{6,34}$')then raise exception 'INVALID_BANK';end if;
 if ((v?'raiseDate') and not v?'raisePct') or ((v?'promotionDate') and not v?'title')then raise exception 'INVALID_DATE';end if;
 select *into oldrow from attend_private.pay4_inputs where tenant=t and employee=e and period=m;
 if (args->>'revision')::int is distinct from coalesce(oldrow.revision,0) then raise exception 'STALE_PAY';end if;
 insert into attend_private.pay4_inputs(tenant,employee,period,items,changed_by)values(t,e,m,v,u)
 on conflict(tenant,period,employee)do update set items=excluded.items,changed_by=u,revision=pay4_inputs.revision+1,changed_at=now();
 h:=attend_private.pay4_line(t,e,m);
 if (h->>'monthlyBase')::numeric+(h->>'raiseAmount')::numeric<(v->>'minimum')::numeric or (h->>'monthlyBase')::numeric+(h->>'raiseAmount')::numeric>(v->>'maximum')::numeric then raise exception 'GRADE_RANGE';end if;
 update attend_private.pay4_runs set stage='draft',signature=null,approved_by=null where tenant=t and period=m;
 insert into attend_private.pay4_log(tenant,employee,period,actor,event,before_data,after_data)values(t,e,m,u,op,oldrow.items-'account',v-'account');
 else
 digest:=attend_private.pay4_digest(t,m);
 if args->>'signature' is distinct from digest then raise exception 'STALE_PAY';end if;
 if op='submit' and own then
 rev:=(args->>'reviewer')::uuid;
 if rev=u or not attend_private.pay4_hr(t,rev) then raise exception 'REVIEWER_REQUIRED';end if;
 insert into attend_private.pay4_runs(tenant,period,reviewer,stage,signature)values(t,m,rev,'submitted',digest)
 on conflict(tenant,period)do update set reviewer=excluded.reviewer,stage='submitted',signature=digest,approved_by=null,note=null;
 insert into attend_private.notices(tenant_id,user_id,title,body)values(t,rev,'مراجعة مسير الرواتب',m);
 elsif op in ('review','reject') and reviewer_ok and runrow.stage='submitted' and runrow.signature=digest then
 if op='reject' and coalesce(reason,'')='' then raise exception 'REASON_REQUIRED';end if;
 update attend_private.pay4_runs set stage=case when op='review' then 'reviewed' else 'returned' end,note=reason where tenant=t and period=m;
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,'تحديث مراجعة الرواتب',m from attend_private.members where tenant_id=t and role='owner';
 elsif op='approve' and own and runrow.stage='reviewed' and runrow.signature=digest and runrow.reviewer<>u and attend_private.pay4_hr(t,runrow.reviewer) then
 update attend_private.pay4_runs set stage='approved',approved_by=u where tenant=t and period=m;
 else raise exception 'FORBIDDEN';end if;
 insert into attend_private.pay4_log(tenant,period,actor,event,after_data)values(t,m,u,op,jsonb_build_object('signature',digest,'note',reason));
 end if;
 return '{"ok":true}';
end$$;
create function attend_private.pay4_freeze()returns trigger language plpgsql security definer set search_path='' as $$
declare line jsonb;
begin
 if exists(select from attend_private.pay4_inputs where tenant=new.tenant_id and period=new.month and employee=new.employee_id) then
 line:=attend_private.pay4_line(new.tenant_id,new.employee_id,new.month);
 if (line->>'pending')::int>0 or (line->>'net')::numeric<0 then raise exception 'REVIEW_PAY';end if;
 new.payload:=new.payload||line;
 end if;return new;
end$$;
create trigger zz_pay4_freeze before insert on attend_private.closed_payroll for each row execute function attend_private.pay4_freeze();
create function attend_private.guard_pay4(t uuid,m text)returns void language plpgsql security definer set search_path='' as $$
declare x attend_private.pay4_runs;
begin
 if exists(select from attend_private.pay4_claims where tenant=t and period=m and status='pending') then raise exception 'PENDING_EXPENSES';end if;
 select *into x from attend_private.pay4_runs where tenant=t and period=m;
 if found and (x.stage<>'approved' or x.signature is distinct from attend_private.pay4_digest(t,m) or not attend_private.pay4_hr(t,x.reviewer))then raise exception 'APPROVAL_REQUIRED';end if;
end$$;
do $$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);a text:='perform attend_private.freeze_payroll(t,mon);';b text:='delete from attend_private.month_locks where tenant_id=t and month=mon;';
begin
 if strpos(f,a)=0 or strpos(f,b)=0 then raise exception 'PAY_COMMAND_VERSION';end if;
 f:=replace(f,a,'perform attend_private.guard_pay4(t,mon);'||a);
 execute replace(f,b,b||$q$update attend_private.pay4_runs set stage='draft',signature=null,approved_by=null where tenant=t and period=mon;$q$);
 f:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);a:='return outjson;end';
 if strpos(f,a)=0 then raise exception 'PAY_WORKSPACE_VERSION';end if;
 execute replace(f,a,$q$
 if attend_private.is_live(t) and not exists(select from attend_private.month_locks where tenant_id=t and month=nowmonth)then
 outjson:=outjson||jsonb_build_object('pay4',coalesce((select jsonb_object_agg(i.employee,attend_private.pay4_line(t,i.employee,nowmonth)) from attend_private.pay4_inputs i where i.tenant=t and i.period=nowmonth and (r in('owner','platform_owner') or i.employee=emp) and exists(select from jsonb_array_elements(outjson->'employees') x where x->>'id'=i.employee::text and jsonb_typeof(x->'salary')='number')),'{}'));
 end if;return outjson;end$q$);
end$$;
revoke all on function attend_private.pay4_freeze(),attend_private.guard_pay4(uuid,text),attend_private.eg_salary_tax(numeric),attend_private.pay4_line(uuid,uuid,text),attend_private.pay4_digest(uuid,text),attend_private.pay4_hr(uuid,uuid),public.payroll_four(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.payroll_four(uuid,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
-- Keep scoped aggregate queries in sync without returning private inputs.
do $$
declare f text:=pg_get_functiondef('attend_private.ask_payroll(uuid,date,date,uuid,uuid)'::regprocedure);
 a text:='snapshots:=snapshots||jsonb_build_array(';
begin
 if strpos(f,a)=0 then raise exception 'ASK_PAYROLL_VERSION';end if;
 execute replace(f,a,$q$
 if not locked then
 pay:=pay||coalesce((select jsonb_object_agg(z.id,attend_private.pay4_line(t,z.id,m))
 from (select (xx->>'id')::uuid id from jsonb_array_elements(es) xx) z
 where exists(select from attend_private.pay4_inputs i where i.tenant=t and i.employee=z.id and i.period=m)
 or exists(select from attend_private.hourly_rates i where i.tenant_id=t and i.employee_id=z.id and i.month=m)),'{}'::jsonb);
 end if;
 select coalesce(jsonb_object_agg(x.key,jsonb_build_object('base',x.value->'base','deduction',x.value->'deduction','bonus',x.value->'bonus','overtime',x.value->'overtime','net',x.value->'net','loanDeduction',coalesce(x.value->'loanDeduction','0'::jsonb))),'{}'::jsonb)
 into pay from jsonb_each(pay)x;
 $q$||a);
end$$;
create function attend_private.pay4_basis() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from attend_private.pay4_inputs where tenant=new.tenant_id and employee=new.employee_id and period=new.month and items?'daily')then raise exception 'DAILY_HOURLY_CONFLICT';end if;
 return new;
end$$;
revoke all on function attend_private.pay4_basis() from public,anon,authenticated;
create trigger check_pay4_basis before insert or update on attend_private.hourly_rates for each row execute function attend_private.pay4_basis();

-- Effective monthly Egyptian payroll schedules. Keep previous versions for audit.
create table attend_private.pay4_rules(
 tenant uuid not null references attend_private.tenants(id) on delete cascade,
 starts text not null, version bigint generated always as identity primary key,
 settings jsonb not null, actor uuid not null, stamp timestamptz not null default now()
);
create index on attend_private.pay4_rules(tenant,starts desc,version desc);
alter table attend_private.pay4_rules enable row level security;
revoke all on attend_private.pay4_rules from public,anon,authenticated;

create function attend_private.pay4_schedule(t uuid,m text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select settings||jsonb_build_object('starts',starts,'version',version)
 from attend_private.pay4_rules where tenant=t and starts<=m order by starts desc,version desc limit 1),
 '{"starts":"2026-01","version":0,"minimum":2700,"maximum":16700,"employee":11,"employer":18.75,"fund":0.05,"exemption":20000,"cuts":[40000,55000,70000,200000,400000,1200000],"rates":[0,10,15,20,22.5,25,27.5],"skip":[600000,700000,800000,900000,1200000]}'::jsonb)
$$;

create function attend_private.pay4_tax(annual numeric,cfg jsonb) returns numeric
language plpgsql immutable set search_path='' as $$
declare income numeric:=greatest(0,floor(annual/10)*10);lo numeric:=0;hi numeric;due numeric:=0;first_band int:=0;
begin
 select count(*) into first_band from jsonb_array_elements_text(cfg->'skip') s(amount) where income>amount::numeric;
 for i in first_band..jsonb_array_length(cfg->'cuts') loop
  hi:=least(income,coalesce((cfg->'cuts'->>i)::numeric,income));
  due:=due+(hi-lo)*(cfg->'rates'->>i)::numeric/100;
  exit when hi=income;
  lo:=hi;
 end loop;
 return round(due,2);
end$$;

create function attend_private.pay4_set_schedule(t uuid,m text,args jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare cfg jsonb:=args->'settings';k text;x jsonb;prev numeric;until_m text;
begin
 if m<to_char(now() at time zone 'Africa/Cairo','YYYY-MM') then raise exception 'PAST_RULE';end if;
 if args->'version' is distinct from (attend_private.pay4_schedule(t,m)->'version') then raise exception 'STALE_PAY';end if;
 if jsonb_typeof(cfg) is distinct from 'object' or length(cfg::text)>5000 then raise exception 'INVALID_RULE';end if;
 if cfg-array['minimum','maximum','employee','employer','fund','exemption','rates','cuts','skip']<>'{}'::jsonb then raise exception 'INVALID_RULE';end if;
 foreach k in array array['minimum','maximum','employee','employer','fund','exemption'] loop
  if jsonb_typeof(cfg->k) is distinct from 'number' or (cfg->>k)::numeric not between 0 and (case when k in ('employee','employer','fund') then 100 else 1000000000 end) then raise exception 'INVALID_RULE';end if;
 end loop;
 if (cfg->>'maximum')::numeric<(cfg->>'minimum')::numeric then raise exception 'INVALID_RULE';end if;
 foreach k in array array['cuts','rates','skip'] loop
  if jsonb_typeof(cfg->k) is distinct from 'array' or jsonb_array_length(cfg->k)>31 then raise exception 'INVALID_RULE';end if;
  prev:=0;
  for x in select value from jsonb_array_elements(cfg->k) loop
   if jsonb_typeof(x)<>'number' or (x::text)::numeric not between 0 and (case when k='rates' then 100 else 1000000000 end)
    or (k<>'rates' and (x::text)::numeric<=prev) then raise exception 'INVALID_RULE';end if;
   prev:=(x::text)::numeric;
  end loop;
 end loop;
 if jsonb_array_length(cfg->'rates')<>1+jsonb_array_length(cfg->'cuts') or jsonb_array_length(cfg->'skip')>jsonb_array_length(cfg->'cuts') then raise exception 'INVALID_RULE';end if;
 select min(starts) into until_m from attend_private.pay4_rules where tenant=t and starts>m;
 if exists(select from attend_private.month_locks where tenant_id=t and month>=m and (until_m is null or month<until_m)) then raise exception 'MONTH_CLOSED';end if;
 if exists(select from attend_private.pay4_inputs where tenant=t and period>=m and (until_m is null or period<until_m)
 and (items->>'insured')::numeric not between (cfg->>'minimum')::numeric and (cfg->>'maximum')::numeric) then raise exception 'INSURANCE_CONFLICT';end if;
 insert into attend_private.pay4_rules(tenant,starts,settings,actor) values(t,m,cfg,auth.uid());
 update attend_private.pay4_runs set signature=null where tenant=t and period>=m and (until_m is null or period<until_m);
end$$;
revoke all on function attend_private.pay4_schedule(uuid,text),attend_private.pay4_tax(numeric,jsonb),attend_private.pay4_set_schedule(uuid,text,jsonb) from public,anon,authenticated;
do $patch$
declare d text;pair text[];
begin
 d:=pg_get_functiondef('attend_private.pay4_line(uuid,uuid,text)'::regprocedure);
 foreach pair slice 1 in array array[
 [$a$insbase numeric;$a$,$a$insbase numeric;cfg jsonb;$a$],
 [$a$if v?'insured' then$a$,$a$if v?'insured' or v->>'tax'='true' then cfg:=attend_private.pay4_schedule(t,m);end if;
 if v?'insured' then$a$],
 [$a$insbase*.11$a$,$a$insbase*(cfg->>'employee')::numeric/100$a$],
 [$a$insbase*.1875$a$,$a$insbase*(cfg->>'employer')::numeric/100$a$],
 [$a$attend_private.eg_salary_tax($a$,$a$attend_private.pay4_tax($a$],
 [$a$*12-20000)/12$a$,$a$*12-(cfg->>'exemption')::numeric,cfg)/12$a$],
 [$a$gross*.0005$a$,$a$gross*(cfg->>'fund')::numeric/100$a$]
 ] loop
 if position(pair[1] in d)=0 then raise exception 'Unexpected payroll formula %',pair[1];end if;
 d:=replace(d,pair[1],pair[2]);
 end loop;
 execute d;
 d:=pg_get_functiondef('public.payroll_four(uuid,text,text,jsonb)'::regprocedure);
 foreach pair slice 1 in array array[
 [$a$return result;$a$,$a$if (select upper(payload->'policy'->>'currency') from attend_private.tenants where id=t)='EGP' then
 result:=result||jsonb_build_object('schedule',attend_private.pay4_schedule(t,m),'currentMonth',to_char(now() at time zone 'Africa/Cairo','YYYY-MM'));
 end if;
 return result;$a$],
 [$a$if locked then raise exception 'MONTH_CLOSED';end if;$a$,$a$if locked then raise exception 'MONTH_CLOSED';end if;
 if op='schedule' then
 if not own or (select upper(payload->'policy'->>'currency') from attend_private.tenants where id=t) is distinct from 'EGP' then raise exception 'FORBIDDEN';end if;
 perform attend_private.pay4_set_schedule(t,m,args);
 return jsonb_build_object('saved',true);
 end if;
 if op='save' and args?'scheduleVersion' and args->'scheduleVersion' is distinct from (attend_private.pay4_schedule(t,m)->'version') then raise exception 'STALE_PAY';end if;$a$],
 [$a$left(m,4)<>'2026' or $a$,$a$$a$],
 [$a$REVIEW_TAX_YEAR$a$,$a$EGP_REQUIRED$a$],
 [$a$not between 2700 and 16700$a$,$a$not between (attend_private.pay4_schedule(t,m)->>'minimum')::numeric and (attend_private.pay4_schedule(t,m)->>'maximum')::numeric$a$]
 ] loop
 if position(pair[1] in d)=0 then raise exception 'Unexpected payroll RPC %',pair[1];end if;
 d:=replace(d,pair[1],pair[2]);
 end loop;
 execute d;
end $patch$;
