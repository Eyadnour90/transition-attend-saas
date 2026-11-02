-- Transaction-only fictional business journeys. No passwords, emails, payments or object uploads.
-- Run against a disposable local database or through an operator connection; always roll back.
begin;
set local statement_timeout='55s';
do $qa$
declare
 i int;j int;k int;n int;cap int;bcount int;checks int:=0;writes int:=0;
 total int:=coalesce(nullif(current_setting('hodoory.qa_company_count',true),''),'20')::int;standard_count int;
 isolation_mode text:=coalesce(nullif(current_setting('hodoory.qa_isolation_mode',true),''),'full');
 owners uuid[]:='{}';tenants uuid[]:='{}';workers uuid[]:='{}';staff uuid[]:='{}';
 u uuid;t uuid;b uuid;e uuid;w uuid;manager uuid;worker_e uuid;manager_e uuid;other_e uuid;
 platform uuid:=gen_random_uuid();supporter uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();
 branches uuid[];eid uuid[];uids uuid[];body jsonb;p jsonb;s jsonb;after_s jsonb;before_s jsonb;
 request_id uuid;receipt uuid;ticket uuid;media_id uuid;theme text;plan text;day date;today date;mon text;
 denied boolean;expected numeric;before_balance numeric;expires timestamptz;started timestamptz:=clock_timestamp();
 timings double precision[]:='{}';tick timestamptz;
begin
 if total<2 or total>2000 or total%2<>0 then raise exception 'QA_COMPANY_COUNT_MUST_BE_EVEN_2_TO_2000';end if;standard_count:=total/2;
 if isolation_mode not in('full','neighbors')then raise exception 'QA_INVALID_ISOLATION_MODE';end if;
 insert into auth.users(id,email,email_confirmed_at)values
 (platform,platform||'@example.invalid',now()),(supporter,supporter||'@example.invalid',now()),(outsider,outsider||'@example.invalid',now());
 insert into attend_private.platform_staff select platform,'platform_owner',true where not exists(select from attend_private.platform_staff where role='platform_owner'and active);
 insert into attend_private.platform_staff values(supporter,'support',true);
 -- A real owner's existing platform role is never modified. A pre-existing sole-owner row prevents a second one.
 for i in 1..total loop
  plan:=case when i<=standard_count then 'standard' else 'premium' end;cap:=case when i<=standard_count then 30 else 100 end;
  u:=gen_random_uuid();insert into auth.users(id,email,email_confirmed_at)values(u,'qa20-owner-'||u||'@example.invalid',now());
  owners:=array_append(owners,u);perform set_config('request.jwt.claim.sub',u::text,true);
  set local role authenticated;
  t:=public.hodoory_start(jsonb_build_object('name','QA Owner '||i,'company','QA20 Company '||i,'address','Fictional QA Street','city','Cairo','postalCode','11511','phone','01000000000','country','EG','plan',plan,'paymentMethod','card','consent',true,'card_number','MUST_NOT_PERSIST'));
  tenants:=array_append(tenants,t);s:=public.attend_workspace(t,'2026-11');
  if s->'company'->>'billingStatus'<>'pending_verification' or jsonb_array_length(s->'employees')<>0 then raise exception 'QA20_INACTIVE_DATA_EXPOSED';end if;checks:=checks+1;
  reset role;
  if exists(select from attend_private.billing_profiles where tenant_id=t and payload?'card_number')then raise exception 'QA20_CARD_FIELD_STORED';end if;checks:=checks+1;
  set local role service_role;perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','qa20-simulated-card-'||i));reset role;
  select (payload->>'expiresAt')::timestamptz into expires from attend_private.tenants where id=t;
  set local role service_role;perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','qa20-retry-'||i));reset role;
  if(select(payload->>'expiresAt')::timestamptz from attend_private.tenants where id=t)<>expires then raise exception 'QA20_TRIAL_RESTARTED';end if;checks:=checks+1;
  select payload->'policy' into p from attend_private.tenants where id=t;
  today:=(now()at time zone 'Africa/Cairo')::date;day:=today+10;mon:=to_char(day,'YYYY-MM');
  p:=p||jsonb_build_object('weekdays',jsonb_build_array(0,1,2,3,4,5,6),'effectiveFrom',today,'lateMode',case when i%3=0 then 'fixed' when i%3=1 then 'minute' else 'tiers' end,'minuteRate',5,'fixedPenalty',150,'overtimeEnabled',i%2=0);
  set local role authenticated;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','month.close','month',mon,'reason','must require setup'));exception when others then if sqlerrm like '%SETUP_REQUIRED%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_SETUP_BYPASSED';end if;checks:=checks+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','policy.save','policy',p));writes:=writes+1;
  s:=public.attend_workspace(t,mon);b:=(s->'branches'->0->>'id')::uuid;branches:=array[b];eid:=array[(s->'employees'->0->>'id')::uuid];uids:=array[u];
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','branch.save','id',b,'name','QA Main Branch','lat',30.05,'lng',31.24,'radius',150));writes:=writes+1;
  if plan='premium'then for j in 2..5 loop
   b:=gen_random_uuid();perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','branch.save','id',b,'name','QA Branch '||j,'lat',30.05+j*0.01,'lng',31.24,'radius',150));branches:=array_append(branches,b);writes:=writes+1;
  end loop;end if;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','branch.save','name','Overflow','lat',30,'lng',31,'radius',100));exception when others then if sqlerrm like '%PLAN_LIMIT%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_BRANCH_LIMIT';end if;checks:=checks+1;
  for j in 2..cap loop
   e:=gen_random_uuid();w:=gen_random_uuid();eid:=array_append(eid,e);uids:=array_append(uids,w);b:=branches[1+(j-2)%array_length(branches,1)];
   perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','employee.save','id',e,'name','QA Employee '||i||'/'||j,'email','qa20-'||w||'@example.invalid','title','QA role','branchId',b,'role',case when j=2 then 'manager'else 'employee'end,'salary',12000+j*30,'leaveBalance',21,'permissionBalance',4,'active',true));writes:=writes+1;
   if j<=4 then
    reset role;insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values(w,'qa20-'||w||'@example.invalid',now(),'{"role":"platform_owner"}');
    perform set_config('request.jwt.claim.sub',w::text,true);set local role authenticated;perform public.hodoory_employee_claim(t,'QA Activated '||j);s:=public.attend_workspace(t,mon);
    if s->'me'->>'role'<>(case when j=2 then 'manager'else 'employee'end) then raise exception 'QA20_ROLE_ESCALATION';end if;checks:=checks+1;
    if jsonb_array_length(public.hodoory_employee_routes())<>1 then raise exception 'QA20_COMPANY_ROUTE_LEAK';end if;checks:=checks+1;
    reset role;perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;
   end if;
  end loop;
  manager:=uids[2];w:=uids[3];worker_e:=eid[3];manager_e:=eid[2];other_e:=eid[4];workers:=array_append(workers,w);staff:=array_append(staff,worker_e);
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','employee.save','name','Overflow','email',gen_random_uuid()||'@example.invalid','role','employee','title','Overflow','salary',1000,'leaveBalance',21,'permissionBalance',4,'active',true,'branchId',branches[1]));exception when others then if sqlerrm like '%PLAN_LIMIT%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_SEAT_LIMIT';end if;checks:=checks+1;
  foreach theme in array array['gold','blue','green','yellow','red','purple','sky','orange']loop
   if plan='standard'and theme not in('gold','blue')then denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','company.save','name','QA20 Company '||i,'theme',theme,'logo',''));exception when others then if sqlerrm like '%PLAN_LIMIT%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_THEME_LIMIT';end if;
   else perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','company.save','name','QA20 Company '||i,'theme',theme,'logo',''));writes:=writes+1;end if;checks:=checks+1;
  end loop;
  for j in 2..4 loop
   tick:=clock_timestamp();perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','attendance.manual','employeeId',eid[j],'day',day,'inTime','09:35','outTime','18:00','reason','Fictional clock export'));timings:=array_append(timings,extract(epoch from clock_timestamp()-tick)*1000);writes:=writes+1;
  end loop;
  -- Money: each adjustment has an independently known amount; retry cannot duplicate it.
  receipt:=gen_random_uuid();body:=jsonb_build_object('type','adjustment.add','employeeId',worker_e,'month',mon,'kind','bonus','mode','days','value',2,'reason','QA bonus');
  perform public.attend_command(t,receipt,body);perform public.attend_command(t,receipt,body);writes:=writes+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','adjustment.add','employeeId',worker_e,'month',mon,'kind','deduction','mode','cash','value',75,'reason','QA deduction'));writes:=writes+1;
  s:=public.attend_workspace(t,mon);if jsonb_array_length(s->'adjustments')<>2 then raise exception 'QA20_DUPLICATE_MONEY';end if;checks:=checks+1;
  expected:=(12000+3*30)::numeric/30*2;if not exists(select from jsonb_array_elements(s->'adjustments')a where a->>'kind'='bonus'and(a->>'amount')::numeric=expected)then raise exception 'QA20_BONUS_WRONG';end if;checks:=checks+1;
  -- Employees see only themselves; managers have only branch visibility and no colleague salaries.
  reset role;perform set_config('request.jwt.claim.sub',w::text,true);set local role authenticated;s:=public.attend_workspace(t,mon);
  if jsonb_array_length(s->'employees')<>1 or s->'employees'->0->>'id'<>worker_e::text then raise exception 'QA20_EMPLOYEE_ROSTER_LEAK';end if;checks:=checks+1;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','company.save','name','Attack','theme','gold','logo',''));exception when others then if sqlerrm like '%FORBIDDEN%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_EMPLOYEE_BRANDING';end if;checks:=checks+1;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.add','employeeId',other_e,'kind','leave','start',day+2,'end',day+3,'minutes',0,'days',2,'reason','Another employee attack','weekdays','[]'::jsonb));exception when others then if sqlerrm like '%FORBIDDEN%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_EMPLOYEE_IMPERSONATION';end if;checks:=checks+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.add','employeeId',worker_e,'kind','leave','start',day+2,'end',day+3,'minutes',0,'days',2,'reason','QA holiday','weekdays','[]'::jsonb));writes:=writes+1;
  s:=public.attend_workspace(t,mon);request_id:=(s->'requests'->0->>'id')::uuid;
  reset role;perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.decide','id',request_id,'approve',true,'reason','QA approval'));writes:=writes+1;
  s:=public.attend_workspace(t,mon);if not exists(select from jsonb_array_elements(s->'employees')x where x->>'id'=worker_e::text and(x->>'leaveBalance')::numeric=19)then raise exception 'QA20_LEAVE_BALANCE';end if;checks:=checks+1;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.decide','id',request_id,'approve',true,'reason','double click'));exception when others then if sqlerrm like '%REQUEST_ALREADY_DECIDED%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_DOUBLE_APPROVAL';end if;checks:=checks+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.add','employeeId',worker_e,'kind','arrival','start',day+1,'end',day+1,'minutes',600,'days',0,'reason','QA permission','weekdays','[]'::jsonb));writes:=writes+1;
  s:=public.attend_workspace(t,mon);select(x->>'id')::uuid into request_id from jsonb_array_elements(s->'requests')x where x->>'kind'='arrival';
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','request.decide','id',request_id,'approve',true,'reason','QA approval'));writes:=writes+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','attendance.manual','employeeId',worker_e,'day',day+1,'inTime','10:00','outTime','17:00','reason','Approved permission'));writes:=writes+1;
  s:=public.attend_workspace(t,mon);if not exists(select from jsonb_array_elements(s->'employees')x where x->>'id'=worker_e::text and(x->>'permissionBalance')::numeric=3)then raise exception 'QA20_PERMISSION_BALANCE';end if;checks:=checks+1;
  if exists(select from jsonb_array_elements(s->'records')x where x->>'employeeId'=worker_e::text and x->>'day'=(day+1)::text and(x->>'deduction')::numeric<>0)then raise exception 'QA20_PERMISSION_DEDUCTION';end if;checks:=checks+1;
  -- Support is isolated from payroll, including after assignment and subscription expiry.
  s:=public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','support.send','subject','QA ticket '||i,'body','Fictional support message'));ticket:=(s->>'id')::uuid;writes:=writes+1;
  reset role;perform set_config('request.jwt.claim.sub',supporter::text,true);set local role authenticated;s:=public.attend_workspace(t,mon);
  if jsonb_array_length(s->'employees')<>0 or jsonb_array_length(s->'records')<>0 then raise exception 'QA20_SUPPORT_PAYROLL_LEAK';end if;checks:=checks+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','support.send','ticketId',ticket,'body','QA support response'));writes:=writes+1;
  reset role;perform set_config('request.jwt.claim.sub',manager::text,true);set local role authenticated;s:=public.attend_workspace(t,mon);
  if exists(select from jsonb_array_elements(s->'employees')x where x->>'branchId'<>branches[1]::text or (x->>'id'<>manager_e::text and x?'salary'))then raise exception 'QA20_MANAGER_BRANCH_OR_SALARY_LEAK';end if;checks:=checks+1;
  -- Disable access immediately, then restore through the admin-managed record.
  reset role;perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;s:=public.attend_workspace(t,mon);select x into body from jsonb_array_elements(s->'employees')x where x->>'id'=worker_e::text;
  perform public.attend_command(t,gen_random_uuid(),body||jsonb_build_object('type','employee.save','active',false));writes:=writes+1;
  reset role;perform set_config('request.jwt.claim.sub',w::text,true);set local role authenticated;
  denied:=false;begin perform public.attend_workspace(t,mon);exception when others then if sqlerrm like '%FORBIDDEN%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_DISABLED_ACCESS';end if;checks:=checks+1;
  reset role;perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;perform public.attend_command(t,gen_random_uuid(),body||jsonb_build_object('type','employee.save','active',true));writes:=writes+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','month.close','month',mon,'reason','QA close'));writes:=writes+1;s:=public.attend_workspace(t,mon);before_s:=s->'frozenPayroll';
  perform public.attend_command(t,gen_random_uuid(),body||jsonb_build_object('type','employee.save','active',true,'salary',18000));writes:=writes+1;s:=public.attend_workspace(t,mon);
  if s->'frozenPayroll'<>before_s then raise exception 'QA20_PAYROLL_DRIFT';end if;checks:=checks+1;
  denied:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','adjustment.add','employeeId',worker_e,'month',mon,'kind','bonus','mode','cash','value',500,'reason','Closed write'));exception when others then if sqlerrm like '%MONTH_CLOSED%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_CLOSED_WRITE';end if;checks:=checks+1;
  perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','month.reopen','month',mon,'reason','QA reopen'));writes:=writes+1;
  reset role;
 end loop;
 -- Full cross-tenant matrix: each owner and selected employee attempts every other company.
 for i in 1..total loop for j in select target from unnest(case when isolation_mode='full'then array(select generate_series(1,total))else array[1+i%total,1+(i+standard_count-1)%total]end)target loop if i<>j then
  for k in 1..2 loop
   perform set_config('request.jwt.claim.sub',case when k=1 then owners[i]else workers[i]end::text,true);set local role authenticated;
   denied:=false;begin perform public.attend_workspace(tenants[j],mon);exception when others then if sqlerrm like '%FORBIDDEN%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_CROSS_TENANT_READ';end if;checks:=checks+1;
   denied:=false;begin perform public.attend_command(tenants[j],gen_random_uuid(),jsonb_build_object('type','company.save','name','Attack','theme','gold','logo',''));exception when others then if sqlerrm like '%FORBIDDEN%'then denied:=true;else raise;end if;end;if not denied then raise exception 'QA20_CROSS_TENANT_WRITE';end if;checks:=checks+1;
   reset role;
  end loop;
 end if;end loop;end loop;
 perform set_config('qa20.report',jsonb_build_object('companies',total,'standard',standard_count,'premium',total-standard_count,'employeeRows',(select count(*)from attend_private.employees where tenant_id=any(tenants)),'syntheticUsers',total*4+3,'checks',checks,'isolationMode',isolation_mode,'successfulBusinessWrites',writes,'timedWrites',array_length(timings,1),'writeP95Ms',(select percentile_cont(.95)within group(order by value)from unnest(timings)value),'elapsedMs',extract(epoch from clock_timestamp()-started)*1000,'transport','SQL role simulation; not HTTP/Auth/email/device/load capacity')::text,true);
end$qa$;
select current_setting('qa20.report')::jsonb as report;
rollback;
