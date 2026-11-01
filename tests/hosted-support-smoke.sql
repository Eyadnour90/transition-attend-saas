begin;do $test$declare u uuid:=gen_random_uuid();t uuid;mid uuid;tid uuid;s jsonb;p jsonb;begin
insert into auth.users(id,email,email_confirmed_at)values(u,u::text||'@example.invalid',now());perform set_config('request.jwt.claim.sub',u::text,true);
t:=attend_private.start('{"name":"Support Test","company":"Attachment QA","address":"Test address","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"standard","paymentMethod":"card","consent":true,"card_number":"THIS_MUST_NOT_BE_STORED"}');
if exists(select from attend_private.billing_profiles where tenant_id=t and payload?'card_number')then raise exception 'UNEXPECTED_PROFILE_FIELD_PERSISTED';end if;
perform attend_private.activate_trial(t,'qa-verified-reference');select payload->'policy'into p from attend_private.tenants where id=t;set local role authenticated;perform public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','policy.save','policy',p));reset role;
mid:=(attend_private.support_media(t,u,'qa/support-test.png')->>'id')::uuid;
set local role authenticated;
s:=public.attend_command(t,gen_random_uuid(),jsonb_build_object('type','support.send','body','QA attachment','subject','QA','attachmentId',mid));tid:=(s->>'id')::uuid;
s:=public.attend_workspace(t,'2026-11');
if not exists(select from jsonb_array_elements(s->'tickets')q,jsonb_array_elements(q->'messages')m where m->>'attachmentPath'='qa/support-test.png')then raise exception 'ATTACHMENT_MISSING_FROM_WORKSPACE';end if;
if not attend_private.media_read('qa/support-test.png')then raise exception 'ATTACHMENT_READ_DENIED';end if;
reset role;update attend_private.media set expires_at=now()-interval '1 second'where id=mid;set local role authenticated;if attend_private.media_read('qa/support-test.png')then raise exception 'EXPIRED_ATTACHMENT_READABLE';end if;reset role;
end$test$;rollback;select 'PASS: billing field whitelist; standard support upload metadata, attachment send/view authorization and expiration; all fixtures rolled back' as result;
