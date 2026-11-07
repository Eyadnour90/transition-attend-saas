begin;
do $test$
declare u uuid:=gen_random_uuid();t uuid:=gen_random_uuid();b uuid:=gen_random_uuid();e uuid:=gen_random_uuid();s jsonb;blocked boolean;begin
insert into auth.users(id,email,email_confirmed_at)values(u,u::text||'@example.invalid',now());
insert into attend_private.tenants(id,payload)values(t,jsonb_build_object('name','REPORT-ROLLBACK-QA','plan','premium','theme','gold','logo','','setupDone',true,'expiresAt',now()+interval '1 day','policy','{"start":"09:00","end":"17:00","weekdays":[0,1,2,3,4],"grace":10,"lateMode":"tiers","tiers":[{"after":5,"units":0.25},{"after":20,"units":0.5},{"after":60,"units":1}],"minuteRate":0,"fixedPenalty":0,"dayDivisor":30,"absenceUnits":1,"permissionHours":4,"leaveDays":21,"overtimeEnabled":false,"overtimeAfter":30,"overtimeFactor":1.5,"overtimeApproval":true,"timezone":"Africa/Cairo","currency":"EGP","effectiveFrom":"2026-11-01"}'::jsonb));
insert into attend_private.branches(id,tenant_id,payload)values(b,t,jsonb_build_object('name','QA branch','lat',30,'lng',31,'radius',100));
insert into attend_private.employees(id,tenant_id,payload)values(e,t,jsonb_build_object('name','QA employee','email',u::text||'@example.invalid','branchId',b,'role','owner','salary',1000,'leaveBalance',21,'permissionBalance',4,'active',true));
insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)values(t,u,e,'owner',b);
insert into attend_private.requests(tenant_id,employee_id,payload)select t,e,jsonb_build_object('kind','arrival','start','2026-11-01','end','2026-11-30','minutes',600,'days',0,'reason','QA','status','pending','decision','','weekdays','[]'::jsonb)from generate_series(1,230);
insert into attend_private.employee_loans(tenant_id,employee_id,amount,installment_count,currency,status,reason,requested_by,requested_at)select t,e,100,1,'EGP','settled','QA',u,'2026-11-01T12:00:00Z'::timestamptz from generate_series(1,120);
perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;
s:=public.hodoory_reports(t,'2026-11-01','2026-11-30');
if jsonb_array_length(s->'snapshots'->0->'state'->'requests')<>230 then raise exception 'REQUEST_CUTOFF';end if;
if jsonb_array_length(s->'snapshots'->0->'state'->'loans')<>120 then raise exception 'LOAN_CUTOFF';end if;
if s->'snapshots'->0->'state'?'tickets' then raise exception 'UNRELATED_SUPPORT_DATA';end if;
blocked:=false;begin perform public.hodoory_reports(gen_random_uuid(),'2026-11-01','2026-11-30');exception when others then if sqlerrm like '%FORBIDDEN%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'FOREIGN_REPORT';end if;
reset role;update attend_private.members set role='employee'where tenant_id=t;
set local role authenticated;blocked:=false;begin perform public.hodoory_reports(t,'2026-11-01','2026-11-30');exception when others then if sqlerrm like '%FORBIDDEN%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'EMPLOYEE_REPORT';end if;
reset role;update attend_private.members set role='hr'where tenant_id=t;
set local role authenticated;s:=public.hodoory_reports(t,'2026-10-01','2026-11-30');if jsonb_array_length(s->'snapshots')<>2 then raise exception 'MISSING_MONTH';end if;
reset role;update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt','2000-01-01T00:00:00Z','billingStatus','expired')where id=t;
set local role authenticated;blocked:=false;begin perform public.hodoory_reports(t,'2026-11-01','2026-11-30');exception when others then if sqlerrm like '%SUBSCRIPTION_BLOCKED%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'EXPIRED_REPORT';end if;reset role;
end $test$;
rollback;
select 'PASS: full request and loan history, two-month completeness, HR, foreign and employee denial, expiry; all fixtures rolled back' as result;