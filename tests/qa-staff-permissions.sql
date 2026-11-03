-- Fictional checked-RPC scenario. All data is rolled back; no passwords, emails or media sent.
begin;
set local statement_timeout='25s';
do $qa$
declare ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 employees uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];roles text[]:=array['manager','hr','employee'];
 t uuid;b uuid;s jsonb;policy jsonb;body jsonb;record_id uuid;q jsonb;blocked boolean;i int;checks int:=0;today text:=to_char(now()at time zone 'Africa/Cairo','YYYY-MM-DD');
begin
 insert into auth.users(id,email,email_confirmed_at)select id,id||'@example.invalid',now()from unnest(ids)id;
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);set local role authenticated;
 t:=public.hodoory_start('{"name":"QA owner","company":"Rollback staff QA","address":"Fictional QA street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}');
 reset role;set local role service_role;perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','qa-no-card'));reset role;set local role authenticated;
 s:=public.attend_workspace(t,null);b:=(s->'branches'->0->>'id')::uuid;policy:=(s->'company'->'policy')||jsonb_build_object('weekdays','[0,1,2,3,4,5,6]'::jsonb,'effectiveFrom',today);
 perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','policy.save','policy',policy));
 for i in 1..3 loop
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);
  body:=jsonb_build_object('type','employee.save','id',employees[i],'name','QA staff','email',ids[i+1]||'@example.invalid','role',roles[i],'title','QA','branchId',b,'salary',12000,'leaveBalance',21,'permissionBalance',4,'active',true);
  perform public.attend_command(t,gen_random_uuid(),body);
  perform set_config('request.jwt.claim.sub',ids[i+1]::text,true);perform public.hodoory_employee_claim(t,'QA staff');
  perform set_config('request.jwt.claim.sub',ids[1]::text,true);perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','attendance.manual','employeeId',employees[i],'day',today,'inTime','09:35','outTime','17:00','reason','QA late'));
 end loop;
 reset role;
 if(select count(*)from attend_private.records where tenant_id=t and(payload->>'deduction')::numeric=200)<>3 then raise exception 'QA_ROLE_ATTENDANCE_EXEMPTION';end if;checks:=checks+1;
 perform set_config('request.jwt.claim.sub',ids[3]::text,true);set local role authenticated;s:=public.attend_workspace(t,null);
 if s->'me'->>'role'<>'hr'or jsonb_array_length(s->'employees')<>4 then raise exception 'QA_HR_SCOPE';end if;checks:=checks+1;
 reset role;select id into record_id from attend_private.records where employee_id=employees[3]and tenant_id=t;
 perform set_config('request.jwt.claim.sub',ids[2]::text,true);set local role authenticated;
 q:=public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','waiver.request','recordId',record_id,'reason','QA manager request'));
 blocked:=false;begin perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','attendance.waive','id',record_id,'reason','QA unauthorized'));exception when others then if sqlerrm='FORBIDDEN'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'QA_MANAGER_BYPASS';end if;checks:=checks+1;
 perform set_config('request.jwt.claim.sub',ids[3]::text,true);q:=public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','waiver.review','id',q->>'id','approve',true,'reason','QA preliminary'));
 if q->>'status'<>'pending_ceo'then raise exception 'QA_NOT_PRELIMINARY';end if;
 reset role;if(select coalesce((payload->>'waived')::boolean,false)from attend_private.records where id=record_id)then raise exception 'QA_PREMATURE_WAIVER';end if;checks:=checks+1;
 perform set_config('request.jwt.claim.sub',ids[1]::text,true);set local role authenticated;q:=public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','waiver.review','id',q->>'id','approve',true,'reason','QA CEO final'));
 if q->>'status'<>'approved'then raise exception 'QA_FINAL_FAILED';end if;reset role;
 if not(select(payload->>'waived')::boolean from attend_private.records where id=record_id)then raise exception 'QA_FINAL_NOT_APPLIED';end if;checks:=checks+1;
 perform set_config('qa.staff_report',jsonb_build_object('checks',checks,'allRolesAttend',true,'hrScope',true,'ceoFinalApproval',true,'rollback',true)::text,true);
end$qa$;
select current_setting('qa.staff_report')::jsonb report;
rollback;
