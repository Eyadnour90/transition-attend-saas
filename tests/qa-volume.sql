-- Operator-only data-volume benchmark. Bulk seeding is NOT client signup or business-command throughput.
-- Every row is fictional and uncommitted. No Storage files, emails, payment calls or pushes.
begin;
set local statement_timeout='55s';
do $volume$
declare
 total int:=coalesce(nullif(current_setting('hodoory.qa_volume_count',true),''),'20')::int;
 history_days int:=coalesce(nullif(current_setting('hodoory.qa_history_days',true),''),'22')::int;
 owners uuid[];workers uuid[];tenants uuid[];branches uuid[];owner_e uuid[];worker_e uuid[];
 template uuid;company jsonb;policy jsonb;s jsonb;body jsonb;replayed jsonb;rid uuid;day date:=current_date;
 month text:=to_char(current_date,'YYYY-MM');i int;n int;expected int;records_before bigint;
 started timestamptz:=clock_timestamp();tick timestamptz;read_times float8[]:='{}';write_times float8[]:='{}';
 sizes int[]:='{}';checks int:=0;writes int:=0;denied boolean;loaded bigint;peak bigint;
begin
 if total<2 or total>2000 or total%2<>0 then raise exception 'QA_VOLUME_COUNT_INVALID';end if;
 if history_days<1 or history_days>22 then raise exception 'QA_HISTORY_DAYS_INVALID';end if;
 if pg_database_size(current_database())>250000000 then raise exception 'QA_DATABASE_HEADROOM_TOO_LOW';end if;
 select array_agg(gen_random_uuid()),array_agg(gen_random_uuid()),array_agg(gen_random_uuid()),array_agg(gen_random_uuid()),array_agg(gen_random_uuid()),array_agg(gen_random_uuid())
 into owners,workers,tenants,branches,owner_e,worker_e from generate_series(1,total);
 insert into auth.users(id,email,email_confirmed_at)select owners[j],owners[j]||'@example.invalid',now()from generate_series(1,total)j;
 insert into auth.users(id,email,email_confirmed_at)select workers[j],workers[j]||'@example.invalid',now()from generate_series(1,total)j;
 perform set_config('request.jwt.claim.sub',owners[1]::text,true);set local role authenticated;
 template:=public.hodoory_start('{"name":"QA Volume Owner","company":"Rollback volume template","address":"Fictional QA street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"standard","paymentMethod":"card","consent":true}');
 reset role;set local role service_role;
 perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',template,'providerReference','qa-volume-simulated-card'));
 reset role;
 select payload into company from attend_private.tenants where id=template;
 policy:=(company->'policy')||jsonb_build_object('weekdays','[0,1,2,3,4,5,6]'::jsonb,'effectiveFrom',current_date-interval '1 year','lateMode','minute','minuteRate',5);
 -- Reuse the real first onboarded company rather than creating an extra fixture outside the count.
 tenants[1]:=template;select id into rid from attend_private.branches where tenant_id=template;branches[1]:=rid;
 select employee_id into rid from attend_private.members where tenant_id=template and user_id=owners[1];owner_e[1]:=rid;
 update attend_private.tenants set payload=company||jsonb_build_object('name','QA Volume 1','setupDone',true,'policy',policy)where id=template;
 insert into attend_private.tenants(id,payload)select tenants[j],company||jsonb_build_object('name','QA Volume '||j,'plan',case when j<=total/2 then 'standard'else'premium'end,'setupDone',true,'policy',policy)from generate_series(2,total)j;
 insert into attend_private.policy_versions(tenant_id,effective_from,payload)select tenants[j],current_date-interval '1 year',policy from generate_series(1,total)j;
 -- The reused onboarding tenant already has a newer policy dated today. Keep the
 -- entire disposable fixture on its intended seven-day calendar, including Fridays.
 update attend_private.policy_versions set payload=policy where tenant_id=template;
 insert into attend_private.branches(id,tenant_id,payload)select branches[j],tenants[j],jsonb_build_object('name','QA Main','lat',30,'lng',31,'radius',150)from generate_series(2,total)j;
 update attend_private.employees set payload=payload||jsonb_build_object('salary',12000)where id=owner_e[1];
 insert into attend_private.employees(id,tenant_id,payload)
 select case when k=1 then owner_e[j]when k=2 then worker_e[j]else gen_random_uuid()end,tenants[j],
 jsonb_build_object('name','QA Employee '||j||'/'||k,'email',case when k=1 then owners[j]||'@example.invalid'when k=2 then workers[j]||'@example.invalid'else gen_random_uuid()||'@example.invalid'end,'title','QA role','branchId',branches[j],'role',case when k=1 then 'owner'else'employee'end,'salary',12000,'leaveBalance',21,'permissionBalance',4,'active',true)
 from generate_series(1,total)j cross join lateral generate_series(1,case when j<=total/2 then 30 else 100 end)k where not(j=1 and k=1);
 insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)
 select tenants[j],owners[j],owner_e[j],'owner',branches[j]from generate_series(2,total)j;
 insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)
 select tenants[j],workers[j],worker_e[j],'employee',branches[j]from generate_series(1,total)j;
 -- Twelve months, 22 days/month for ONE employee per company: explicit historical sample.
 -- The other employees in two rosters also have 22 current-month records each.
 select count(*)into records_before from attend_private.records where tenant_id=any(tenants);
 insert into attend_private.records(tenant_id,employee_id,day,payload)
 select tenants[j],owner_e[j],(date_trunc('month',current_date)-make_interval(months=>m)+make_interval(days=>d))::date,
 jsonb_build_object('inTime','09:00','outTime','17:00','deduction',0,'overtime',0,'lateMinutes',0,'status','present','branchId',branches[j],'source','manual','policy',policy)
 from generate_series(1,total)j cross join generate_series(0,11)m cross join generate_series(0,history_days-1)d;
 insert into attend_private.records(tenant_id,employee_id,day,payload)
 select e.tenant_id,e.id,(date_trunc('month',current_date)+make_interval(days=>d))::date,
 jsonb_build_object('inTime','09:00','outTime','17:00','deduction',0,'overtime',0,'lateMinutes',0,'status','present','branchId',e.payload->>'branchId','source','manual','policy',policy)
 from attend_private.employees e cross join generate_series(0,21)d where e.tenant_id in(tenants[1],tenants[total])and e.id not in(owner_e[1],owner_e[total]);
 select count(*)into loaded from attend_private.records where tenant_id=any(tenants);
 if loaded<>total*12*history_days+128*22 then raise exception 'QA_HISTORY_COUNT_WRONG %',loaded;end if;
 -- A transaction bulk load cannot rely on background autovacuum to see uncommitted data.
 -- Refresh planner statistics for the fixture rather than measuring an empty-table plan.
 analyze attend_private.tenants;analyze attend_private.employees;analyze attend_private.members;
 analyze attend_private.records;analyze attend_private.policy_versions;
 for i in 1..total loop
  perform set_config('request.jwt.claim.sub',owners[i]::text,true);set local role authenticated;
  tick:=clock_timestamp();s:=public.attend_workspace(tenants[i],month);read_times:=array_append(read_times,extract(epoch from clock_timestamp()-tick)*1000);sizes:=array_append(sizes,octet_length(s::text));
  expected:=case when i<=total/2 then 30 else 100 end;
  if jsonb_array_length(s->'employees')<>expected then raise exception 'QA_VOLUME_ROSTER_WRONG';end if;checks:=checks+1;
  expected:=case when i=1 then 638+history_days when i=total then 2178+history_days else history_days end;
  if jsonb_array_length(s->'records')<>expected then raise exception 'QA_MONTH_FILTER_WRONG %',i;end if;checks:=checks+1;
  if exists(select from jsonb_array_elements(s->'records')r where left(r->>'day',7)<>month)then raise exception 'QA_HISTORY_LEAKED_TO_CURRENT_MONTH';end if;checks:=checks+1;
  tick:=clock_timestamp();rid:=gen_random_uuid();body:=jsonb_build_object('type','adjustment.add','employeeId',worker_e[i],'month',month,'kind','bonus','mode','cash','value',250,'reason','QA volume');
  perform public.attend_command(tenants[i],rid,body);replayed:=public.attend_command(tenants[i],rid,body);write_times:=array_append(write_times,extract(epoch from clock_timestamp()-tick)*1000);writes:=writes+1;
  s:=public.attend_workspace(tenants[i],month);if jsonb_array_length(s->'adjustments')<>1 then raise exception 'QA_VOLUME_DUPLICATE_BONUS';end if;checks:=checks+1;
  reset role;perform set_config('request.jwt.claim.sub',workers[i]::text,true);set local role authenticated;
  s:=public.attend_workspace(tenants[i],month);if jsonb_array_length(s->'employees')<>1 or s->'employees'->0->>'id'<>worker_e[i]::text then raise exception 'QA_VOLUME_EMPLOYEE_LEAK';end if;checks:=checks+1;
  denied:=false;begin perform public.attend_workspace(tenants[1+i%total],month);exception when others then if sqlerrm='FORBIDDEN'then denied:=true;else raise;end if;end;
  if not denied then raise exception 'QA_VOLUME_FOREIGN_COMPANY_LEAK';end if;checks:=checks+1;
  reset role;
 end loop;
 select pg_database_size(current_database())into peak;
 if peak>350000000 then raise exception 'QA_DATABASE_SAFETY_BUDGET_EXCEEDED';end if;
 perform set_config('qa.volume_report',jsonb_build_object('companies',total,'standard',total/2,'premium',total/2,'employees',(select count(*)from attend_private.employees where tenant_id=any(tenants)),'syntheticUsers',total*2,'historyRows',loaded,'historyMonths',12,'historyDaysPerMonth',history_days,'historyCoverage',history_days||' days/month for one employee per company; 22 current-month days for the other employees in two rosters only','businessWrites',writes,'checks',checks,'ownerReadP95Ms',(select percentile_cont(.95)within group(order by v)from unnest(read_times)v),'bonusWithReplayP95Ms',(select percentile_cont(.95)within group(order by v)from unnest(write_times)v),'largestWorkspaceBytes',(select max(v)from unnest(sizes)v),'databaseBytesDuringTest',peak,'elapsedMs',extract(epoch from clock_timestamp()-started)*1000,'scope','Bulk seeded data-volume benchmark with SQL role simulation, not real signup, authenticated HTTP concurrency, photos or payment')::text,true);
end$volume$;
select current_setting('qa.volume_report')::jsonb report;
rollback;

