-- DATA_RIGHTS_V1 (2026-12-21)
-- Egyptian data protection (law 151/2020) tools inside Hodoory:
--  1) company_export: the owner downloads every dataset of the company in one file (once a minute).
--  2) Employee data rights: every member sees the data held about them, downloads it, and asks for a copy,
--     a correction or a deletion; the owner/HR answer each request with a reason. Everything is audited.
-- Secrets, internal plumbing (sessions, device keys, tokens, rate limits) and other people's data never leave.
create table if not exists attend_private.data_requests(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references attend_private.tenants(id) on delete cascade,
 employee_id uuid references attend_private.employees(id) on delete cascade,
 user_id uuid not null,
 kind text not null check(kind in('copy','correct','delete')),
 details text not null default '' check(length(details)<=1000),
 status text not null default 'pending' check(status in('pending','done','refused')),
 response text check(length(response)<=1000),
 decided_by uuid,
 decided_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists data_requests_tenant_idx on attend_private.data_requests(tenant_id,status,created_at desc);
alter table attend_private.data_requests enable row level security;
revoke all on attend_private.data_requests from public,anon,authenticated;

create or replace function attend_private.data_rights(t uuid, action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r text:=attend_private.role_for(t);me uuid;req attend_private.data_requests;n integer;out jsonb:='{}';rows jsonb;
 spec record;company text;
begin
 if r is null then raise exception 'FORBIDDEN';end if;
 select m.employee_id into me from attend_private.members m where m.tenant_id=t and m.user_id=auth.uid();

 -- Everything held about the signed-in member, and nothing about anyone else.
 if action='mine'then
  if me is null then raise exception 'FORBIDDEN';end if;
  return jsonb_build_object(
   'generatedAt',now(),
   'account',(select jsonb_build_object('email',u.email,'role',m.role,'since',u.created_at)from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=t and m.user_id=auth.uid()),
   'employee',(select e.payload||jsonb_build_object('id',e.id,'createdAt',e.created_at)from attend_private.employees e where e.tenant_id=t and e.id=me),
   'profile',(select p.payload from attend_private.employee_profiles p where p.tenant_id=t and p.employee_id=me),
   'records',coalesce((select jsonb_agg(x.payload||jsonb_build_object('day',x.day)order by x.day)from attend_private.records x where x.tenant_id=t and x.employee_id=me),'[]'),
   'requests',coalesce((select jsonb_agg(x.payload||jsonb_build_object('id',x.id,'createdAt',x.created_at)order by x.created_at)from attend_private.requests x where x.tenant_id=t and x.employee_id=me),'[]'),
   'adjustments',coalesce((select jsonb_agg(x.payload||jsonb_build_object('month',x.month)order by x.month)from attend_private.adjustments x where x.tenant_id=t and x.employee_id=me),'[]'),
   'salaries',coalesce((select jsonb_agg(jsonb_build_object('month',x.month,'net',x.net,'loanDeduction',x.loan_deduction,'confirmedAt',x.confirmed_at,'reference',x.reference)order by x.month)from attend_private.salary_disbursements x where x.tenant_id=t and x.employee_id=me),'[]'),
   'loans',coalesce((select jsonb_agg(jsonb_build_object('amount',x.amount,'installments',x.installment_count,'status',x.status,'reason',x.reason,'firstMonth',x.first_month,'requestedAt',x.requested_at)order by x.requested_at)from attend_private.employee_loans x where x.tenant_id=t and x.employee_id=me),'[]'),
   'installments',coalesce((select jsonb_agg(jsonb_build_object('month',x.month,'amount',x.amount,'paidAt',x.paid_at)order by x.month)from attend_private.loan_installments x where x.tenant_id=t and x.employee_id=me),'[]'),
   'leaveOpenings',coalesce((select jsonb_agg(jsonb_build_object('category',x.category,'startsOn',x.starts_on,'opening',x.opening,'quota',x.quota))from attend_private.leave_openings x where x.tenant_id=t and x.employee_id=me),'[]'),
   'documents',coalesce((select jsonb_agg(jsonb_build_object('title',x.title,'category',x.category,'fileName',x.file_name,'size',x.size_bytes,'expiresOn',x.expires_on,'addedAt',x.created_at)order by x.created_at)from attend_private.employee_documents x where x.tenant_id=t and x.employee_id=me and x.state='ready'),'[]'),
   'custody',coalesce((select jsonb_agg(jsonb_build_object('code',x.code,'name',x.name,'serial',x.serial,'category',x.category,'condition',x.condition,'status',x.status))from attend_private.custody_assets x where x.tenant_id=t and x.employee_id=me),'[]'),
   'schedules',coalesce((select jsonb_agg(x.payload||jsonb_build_object('from',x.effective_from,'to',x.effective_to)order by x.effective_from)from attend_private.employee_schedules x where x.tenant_id=t and x.employee_id=me),'[]'),
   'history',coalesce((select jsonb_agg(jsonb_build_object('event',x.event,'changes',x.changes,'at',x.created_at)order by x.created_at)from attend_private.employee_history x where x.tenant_id=t and x.employee_id=me),'[]'),
   'photos',(select count(*)from attend_private.media x where x.tenant_id=t and x.employee_id=me and x.kind in('in','out')),
   'dataRequests',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'kind',x.kind,'details',x.details,'status',x.status,'response',x.response,'createdAt',x.created_at,'decidedAt',x.decided_at)order by x.created_at desc)from attend_private.data_requests x where x.tenant_id=t and x.user_id=auth.uid()),'[]'));
 end if;

 if action='create'then
  if coalesce(b->>'kind','')not in('copy','correct','delete')or length(coalesce(b->>'details',''))>1000 then raise exception 'INVALID_INPUT';end if;
  if b->>'kind'in('correct','delete')and length(trim(coalesce(b->>'details','')))<5 then raise exception 'DETAILS_REQUIRED';end if;
  if(select count(*)from attend_private.data_requests where tenant_id=t and user_id=auth.uid()and status='pending')>=3 then raise exception 'TOO_MANY_PENDING';end if;
  insert into attend_private.data_requests(tenant_id,employee_id,user_id,kind,details)values(t,me,auth.uid(),b->>'kind',trim(coalesce(b->>'details','')))returning * into req;
  insert into attend_private.notices(tenant_id,user_id,title,body)
  select t,m.user_id,'طلب بيانات جديد · New data request',
   coalesce((select e.payload->>'name'from attend_private.employees e where e.id=me),'')||' · '||case req.kind when 'copy'then 'نسخة من بياناته · copy of their data'when 'correct'then 'تصحيح بيانات · correction'else 'حذف بيانات · deletion'end
  from attend_private.members m where m.tenant_id=t and m.role in('owner','hr')and m.user_id<>auth.uid();
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'data_request.created',jsonb_build_object('id',req.id,'kind',req.kind));
  return jsonb_build_object('id',req.id,'status',req.status);
 end if;

 if action='list'then
  if r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'kind',x.kind,'details',x.details,'status',x.status,'response',x.response,
   'createdAt',x.created_at,'decidedAt',x.decided_at,'employeeId',x.employee_id,'name',e.payload->>'name','email',u.email,
   'decidedBy',(select du.email from auth.users du where du.id=x.decided_by))order by(x.status='pending')desc,x.created_at desc)
   from attend_private.data_requests x left join attend_private.employees e on e.id=x.employee_id left join auth.users u on u.id=x.user_id
   where x.tenant_id=t),'[]');
 end if;

 if action='decide'then
  if r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
  if coalesce(b->>'status','')not in('done','refused')or length(coalesce(b->>'response',''))>1000 then raise exception 'INVALID_INPUT';end if;
  if b->>'status'='refused'and length(trim(coalesce(b->>'response','')))<5 then raise exception 'REASON_REQUIRED';end if;
  select * into req from attend_private.data_requests where id=(b->>'id')::uuid and tenant_id=t for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if req.status<>'pending'then raise exception 'ALREADY_DECIDED';end if;
  -- HR cannot decide the owner's own requests, and nobody decides their own.
  if req.user_id=auth.uid()then raise exception 'FORBIDDEN';end if;
  if r='hr'and exists(select from attend_private.members m where m.tenant_id=t and m.user_id=req.user_id and m.role='owner')then raise exception 'FORBIDDEN';end if;
  update attend_private.data_requests set status=b->>'status',response=nullif(trim(coalesce(b->>'response','')),''),decided_by=auth.uid(),decided_at=now()where id=req.id;
  insert into attend_private.notices(tenant_id,user_id,title,body)values(t,req.user_id,
   case when b->>'status'='done'then 'تم تنفيذ طلب بياناتك · Your data request was completed'else 'تم رفض طلب بياناتك · Your data request was declined'end,
   coalesce(nullif(trim(coalesce(b->>'response','')),''),'—'));
  insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)values(t,auth.uid(),'data_request.decided',
   jsonb_build_object('id',req.id,'kind',req.kind,'status','pending'),jsonb_build_object('id',req.id,'status',b->>'status'));
  return jsonb_build_object('id',req.id,'status',b->>'status');
 end if;

 -- Every dataset of the company, for its owner only. Internal/secret columns are removed.
 if action='company_export'then
  if r not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
  insert into attend_private.portal_rate_limits values('export:'||t::text,1,now()+interval '1 minute')
  on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,
   expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '1 minute'else attend_private.portal_rate_limits.expires_at end returning hits into n;
  if n>1 then raise exception 'RATE_LIMITED';end if;
  select payload->>'name'into company from attend_private.tenants where id=t;
  for spec in select * from(values
   ('employees','tenant_id',array['tenant_id']),('branches','tenant_id',array['tenant_id']),
   ('employee_profiles','tenant_id',array['tenant_id']),('employee_schedules','tenant_id',array['tenant_id']),
   ('employee_history','tenant_id',array['tenant_id']),('employee_documents','tenant_id',array['tenant_id','object_path','content_hash']),
   ('policy_versions','tenant_id',array['tenant_id']),('company_holidays','tenant_id',array['tenant_id']),
   ('records','tenant_id',array['tenant_id']),('requests','tenant_id',array['tenant_id']),('adjustments','tenant_id',array['tenant_id']),
   ('closed_payroll','tenant_id',array['tenant_id']),('month_locks','tenant_id',array['tenant_id']),('hourly_rates','tenant_id',array['tenant_id']),
   ('salary_disbursements','tenant_id',array['tenant_id']),('employee_loans','tenant_id',array['tenant_id']),('loan_installments','tenant_id',array['tenant_id']),
   ('leave_openings','tenant_id',array['tenant_id']),('leave_adjustments','tenant_id',array['tenant_id']),('deduction_waivers','tenant_id',array['tenant_id']),
   ('custody_assets','tenant_id',array['tenant_id']),('custody_events','tenant_id',array['tenant_id']),('clock_rules','tenant_id',array['tenant_id']),
   ('shift_deputies','tenant_id',array['tenant_id']),('hr_service_tickets','tenant_id',array['tenant_id']),('hr_service_messages','tenant_id',array['tenant_id']),
   ('hr5_units','tenant',array['tenant']),('hr5_people','tenant',array['tenant']),('hr5_cases','tenant',array['tenant']),('hr5_reviews','tenant',array['tenant']),
   ('hr5_vacancies','tenant',array['tenant']),('hr5_candidates','tenant',array['tenant','cv']),
   ('pay4_inputs','tenant',array['tenant']),('pay4_claims','tenant',array['tenant']),('pay4_runs','tenant',array['tenant']),('pay4_log','tenant',array['tenant']),
   ('finance_readers','tenant',array['tenant']),('manager_readers','tenant',array['tenant']),
   ('tickets','tenant_id',array['tenant_id']),('notices','tenant_id',array['tenant_id']),('audit','tenant_id',array['tenant_id']),
   ('data_requests','tenant_id',array['tenant_id']),('terms_acceptances','tenant_id',array['tenant_id','document_sha256']),
   ('transition_salary_history','tenant_id',array['tenant_id']),
   ('billing_attempts','tenant_id',array['tenant_id','checkout_url','intention_id','integration_id','order_id'])
  )as v(tbl,col,dropcols)loop
   if to_regclass('attend_private.'||spec.tbl)is null then continue;end if;
   execute format('select coalesce(jsonb_agg(to_jsonb(x)-$2),''[]'')from(select * from attend_private.%I where %I=$1 limit 200000)x',spec.tbl,spec.col)into rows using t,spec.dropcols;
   out:=out||jsonb_build_object(spec.tbl,rows);
  end loop;
  out:=out||jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_build_object('email',u.email,'role',m.role,'employee_id',m.employee_id,'branch_id',m.branch_id))
    from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=t),'[]'),
   'messages',coalesce((select jsonb_agg(to_jsonb(x))from attend_private.messages x join attend_private.tickets q on q.id=x.ticket_id where q.tenant_id=t),'[]'));
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'company.exported',jsonb_build_object('tables',(select count(*)from jsonb_object_keys(out))));
  return jsonb_build_object('company',company,'generatedAt',now(),'tables',out);
 end if;
 raise exception 'INVALID_ACTION';
end$function$;

create or replace function public.hodoory_data_rights(p_tenant uuid, p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.data_rights(p_tenant,p_action,coalesce(p_body,'{}'::jsonb))$function$;

revoke all on function attend_private.data_rights(uuid,text,jsonb) from public;
grant execute on function attend_private.data_rights(uuid,text,jsonb) to authenticated;
revoke all on function public.hodoory_data_rights(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_data_rights(uuid,text,jsonb) to authenticated,service_role;
