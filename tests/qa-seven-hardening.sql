-- Fictional, rollback-only checks. Never modifies a real account or stores a password.
begin;
set local statement_timeout='25s';
do $qa$
declare owner_id uuid:=gen_random_uuid();worker_id uuid:=gen_random_uuid();tenant uuid;employee uuid:=gen_random_uuid();branch uuid;s jsonb;before_employee jsonb;blocked boolean;checks int:=0;begin
 insert into auth.users(id,email,email_confirmed_at)values(owner_id,owner_id||'@example.invalid',now()),(worker_id,worker_id||'@example.invalid',now());
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;
 tenant:=public.hodoory_start('{"name":"Rollback owner","company":"Rollback hardening QA","address":"Fictional QA street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}');
 reset role;set local role service_role;perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',tenant,'providerReference','qa-rollback-no-card'));reset role;set local role authenticated;
 s:=public.attend_workspace(tenant,null);branch:=(s->'branches'->0->>'id')::uuid;
 perform public.attend_command(tenant,gen_random_uuid(),jsonb_build_object('type','employee.save','id',employee,'name','QA worker','email',worker_id||'@example.invalid','role','employee','title','QA','branchId',branch,'salary',12000,'leaveBalance',21,'permissionBalance',4,'active',true));
 reset role;perform set_config('request.jwt.claim.sub',worker_id::text,true);set local role authenticated;perform public.hodoory_employee_claim(tenant,'QA worker');reset role;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;s:=public.attend_workspace(tenant,null);select value into before_employee from jsonb_array_elements(s->'employees')where value->>'id'=employee::text;
 perform public.attend_command(tenant,gen_random_uuid(),before_employee||jsonb_build_object('type','employee.save','salary',15000,'expectedEmployee',before_employee));
 blocked:=false;begin perform public.attend_command(tenant,gen_random_uuid(),before_employee||jsonb_build_object('type','employee.save','title','Old browser form','expectedEmployee',before_employee));exception when others then if sqlerrm='STALE_EMPLOYEE'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'QA_STALE_FORM_ALLOWED';end if;checks:=checks+1;
 s:=public.attend_workspace(tenant,null);if not exists(select from jsonb_array_elements(s->'employees')where value->>'id'=employee::text and(value->>'salary')::numeric=15000)then raise exception 'QA_SALARY_OVERWRITTEN';end if;checks:=checks+1;
 reset role;update auth.users set email='changed-'||worker_id||'@example.invalid'where id=worker_id;perform set_config('request.jwt.claim.sub',worker_id::text,true);set local role authenticated;
 blocked:=false;begin perform public.attend_workspace(tenant,null);exception when others then if sqlerrm='FORBIDDEN'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'QA_CHANGED_IDENTITY_RETAINED_ACCESS';end if;checks:=checks+1;
 reset role;update auth.users set email=worker_id||'@example.invalid',email_confirmed_at=null where id=worker_id;set local role authenticated;
 blocked:=false;begin perform public.attend_workspace(tenant,null);exception when others then if sqlerrm='FORBIDDEN'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'QA_UNCONFIRMED_IDENTITY_RETAINED_ACCESS';end if;checks:=checks+1;
 reset role;if attend_private.calculate('{"start":"09:00","end":"17:00","grace":10,"lateMode":"minute","minuteRate":5,"dayDivisor":30,"overtimeEnabled":true,"overtimeAfter":30,"overtimeFactor":1.5}',12000,'09:35','18:00')->>'overtime'<>'75.00'then raise exception 'QA_DECIMAL_CALCULATION';end if;checks:=checks+1;
 perform set_config('qa.seven_report',jsonb_build_object('checks',checks,'staleFormsRejected',true,'currentIdentityRequired',true,'decimalCalculationPassed',true)::text,true);
end$qa$;
select current_setting('qa.seven_report')::jsonb report;
rollback;
