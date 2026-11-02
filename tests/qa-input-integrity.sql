-- Hosted operator-only verification. Fictional identities, no email/password/payment; no retained rows.
begin;
set local statement_timeout='20s';
do $qa$
declare u uuid:=gen_random_uuid();t uuid;b uuid;e uuid;r uuid;s jsonb;p jsonb;body jsonb;item jsonb;k text;denied boolean;n int:=0;
begin
insert into auth.users(id,email,email_confirmed_at)values(u,u||'@example.invalid',now());
perform set_config('request.jwt.claim.sub',u::text,true);set local role authenticated;
t:=public.hodoory_start('{"name":"Integrity QA","company":"Rollback QA","address":"Fictional street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}');
reset role;set local role service_role;
perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','qa-integrity-not-a-card'));reset role;set local role authenticated;
s:=public.attend_workspace(t,null);b:=(s->'branches'->0->>'id')::uuid;e:=(s->'employees'->0->>'id')::uuid;p:=(s->'company'->'policy')||jsonb_build_object('effectiveFrom',current_date);
perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','policy.save','policy',p));
for item in select * from jsonb_array_elements(jsonb_build_array(
 jsonb_build_object('code','INVALID_BRANCH','body',jsonb_build_object('type','branch.save','id',b,'name','QA','lat',30,'lng',31,'radius',null)),
 jsonb_build_object('code','INVALID_EMPLOYEE','body',jsonb_build_object('type','employee.save','id',e,'name','QA','email',u||'@example.invalid','role','owner','branchId',b,'salary',null,'leaveBalance',21,'permissionBalance',4)),
 jsonb_build_object('code','INVALID_AMOUNT','body',jsonb_build_object('type','adjustment.add','employeeId',e,'month',to_char(current_date,'YYYY-MM'),'kind','bonus','mode','cash','value',null,'reason','QA')),
 jsonb_build_object('code','INVALID_COMPANY','body',jsonb_build_object('type','company.save','name',null,'theme','gold','logo','')),
 jsonb_build_object('code','INVALID_PUSH','body',jsonb_build_object('type','push.subscribe','endpoint','https://fcm.googleapis.com/fcm/send/qa','keys',jsonb_build_object('auth','valid-qa-auth-key','p256dh',null))),
 jsonb_build_object('code','INVALID_REQUEST','body',jsonb_build_object('type','request.decide','id',gen_random_uuid(),'approve',null,'reason','QA')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"lateMode":null}')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"grace":2.5}')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"overtimeAfter":2.5}')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"tiers":[{"after":2.5,"units":0.25}]}')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"overtimeAfter":2147483648}')),
 jsonb_build_object('code','INVALID_POLICY','body',jsonb_build_object('type','policy.save','policy',p||'{"tiers":[{"after":2147483648,"units":0.25}]}'))
))loop
 denied:=false;begin perform public.attend_command(t,gen_random_uuid(),item->'body');exception when others then if sqlerrm=item->>'code'then denied:=true;else raise;end if;end;
 if not denied then raise exception 'QA_INVALID_INPUT_ACCEPTED %',item->>'code';end if;n:=n+1;
end loop;
reset role;
if has_function_privilege('authenticated','attend_private.require_json(jsonb,text[],text[],text)','execute')then raise exception 'QA_PRIVATE_VALIDATOR_EXPOSED';end if;
perform set_config('qa.input_report',jsonb_build_object('invalidCommandsRejected',n,'privateHelperDenied',true)::text,true);
end$qa$;
select current_setting('qa.input_report')::jsonb report;
rollback;
