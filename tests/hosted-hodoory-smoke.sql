begin;
do $test$
declare u uuid:=gen_random_uuid();t uuid;p jsonb;s jsonb;blocked boolean;token jsonb;ends timestamptz;begin
insert into auth.users(id,email,email_confirmed_at)values(u,u::text||'@example.invalid',now());perform set_config('request.jwt.claim.sub',u::text,true);
set local role authenticated;
t:=public.hodoory_start('{"name":"Test Owner","company":"Hodoory SQL Test","address":"Test address","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}'::jsonb);
s:=public.hodoory_identity();if s->>'role'<>'customer'then raise exception 'IDENTITY_ESCALATION';end if;
blocked:=false;begin perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','test-verified-card'));exception when insufficient_privilege then blocked:=true;end;if not blocked then raise exception 'WORKER_EXPOSED';end if;
reset role;
if attend_private.is_live(t)then raise exception 'TRIAL_WITHOUT_VERIFIED_CARD';end if;
perform attend_private.worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','test-verified-card'));select(payload->>'expiresAt')::timestamptz into ends from attend_private.tenants where id=t;
if abs(extract(epoch from ends-now())-1296000)>1 then raise exception 'TRIAL_NOT_15_DAYS';end if;
perform attend_private.worker('trial.activate',jsonb_build_object('tenantId',t,'providerReference','test-repeat'));if(select(payload->>'expiresAt')::timestamptz from attend_private.tenants where id=t)<>ends then raise exception 'TRIAL_RESTARTED';end if;
set local role authenticated;
blocked:=false;begin perform public.attend_command(t,gen_random_uuid(),'{"type":"month.close","month":"2026-11","reason":"test"}');exception when others then if sqlerrm like '%SETUP_REQUIRED%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'SETUP_NOT_ENFORCED';end if;
perform public.attend_command(t,gen_random_uuid(),'{"type":"company.save","name":"Test renamed","theme":"gold","logo":""}');
reset role;if(select(payload->>'setupDone')::boolean from attend_private.tenants where id=t)then raise exception 'BRANDING_BYPASSES_SETUP';end if;
update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',now()-interval '1 second')where id=t;if attend_private.is_live(t)then raise exception 'TRIAL_HAS_EXTRA_GRACE';end if;
token:=attend_private.worker('tour.start','{"ip":"203.0.113.79"}');if(token->>'remainingSeconds')::int<>600 then raise exception 'TOUR_NOT_10_MINUTES';end if;
perform attend_private.worker('tour.check',jsonb_build_object('ip','203.0.113.79','token',token->>'token'));
perform attend_private.worker('tour.start','{"ip":"203.0.113.79"}');
blocked:=false;begin perform attend_private.worker('tour.start','{"ip":"203.0.113.79"}');exception when others then if sqlerrm like '%TOUR_ALREADY_USED%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'THIRD_TOUR_ALLOWED';end if;
update attend_private.tour_claims set expires_at=now()-interval '1 second'where token_hash=encode(extensions.digest(token->>'token','sha256'),'hex');
blocked:=false;begin perform attend_private.worker('tour.check',jsonb_build_object('ip','203.0.113.79','token',token->>'token'));exception when others then if sqlerrm like '%TOUR_EXPIRED%'then blocked:=true;else raise;end if;end;if not blocked then raise exception 'EXPIRED_TOUR_ALLOWED';end if;
if attend_private.can_listen('hodoory:'||gen_random_uuid()::text)then raise exception 'FOREIGN_BROADCAST_ACCESS';end if;
end $test$;
rollback;
select 'PASS: profile, verified-card gate, trial duration and no restart, setup gate, trial expiry, tour duration, repeat-IP block, expiry, foreign realtime topic; fixtures rolled back' as result;
