-- A short, checked service-only operator surface. Secrets remain in Vault/private tables.
create function attend_private.worker(action text,body jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare ip text;hash text;token text;tok text;pepper text;row attend_private.tour_claims;cfg jsonb;begin
if action='config.public'then return jsonb_build_object('vapidPublicKey',(select payload->>'publicKey'from attend_private.worker_config where key='vapid'),'standardPrice',699,'premiumPrice',999,'trialDays',15);
elsif action='authorize'then return to_jsonb(exists(select from vault.decrypted_secrets where name='hodoory_worker_secret'and decrypted_secret=body->>'token'));
elsif action='vapid.get'then return(select payload from attend_private.worker_config where key='vapid');
elsif action='vapid.put'then insert into attend_private.worker_config values('vapid',body)on conflict do nothing;return(select payload from attend_private.worker_config where key='vapid');
elsif action='run.log'then insert into attend_private.worker_runs(job,ok,detail)values(body->>'job',coalesce((body->>'ok')::boolean,false),body->'detail');delete from attend_private.worker_runs where at<now()-interval '7 days';return '{"ok":true}';
elsif action='owner.exists'then return jsonb_build_object('exists',exists(select from auth.users where lower(email)='eyad.nour.1@gmail.com'));
elsif action='trial.activate'then return attend_private.activate_trial((body->>'tenantId')::uuid,body->>'providerReference');
elsif action='tour.start'then
ip:=body->>'ip';if ip is null or ip!~'^[0-9a-fA-F:.]+$'or length(ip)>64 then raise exception 'IP_UNAVAILABLE';end if;
-- Cast normalizes equivalent IPv6 representations; secret pepper never leaves Vault.
ip:=host(ip::inet);select decrypted_secret into pepper from vault.decrypted_secrets where name='hodoory_tour_pepper';if pepper is null then raise exception 'TOUR_NOT_CONFIGURED';end if;
hash:=encode(extensions.hmac(ip,pepper,'sha256'),'hex');token:=encode(extensions.gen_random_bytes(32),'hex');tok:=encode(extensions.digest(token,'sha256'),'hex');
insert into attend_private.tour_claims(ip_hash,token_hash,expires_at)values(hash,tok,now()+interval '10 minutes')on conflict do nothing;if not found then raise exception 'TOUR_ALREADY_USED';end if;return jsonb_build_object('token',token,'expiresAt',now()+interval '10 minutes','remainingSeconds',600);
elsif action='tour.check'then
select *into row from attend_private.tour_claims where token_hash=encode(extensions.digest(coalesce(body->>'token',''),'sha256'),'hex');if row.ip_hash is null or row.expires_at<=now()then raise exception 'TOUR_EXPIRED';end if;
select decrypted_secret into pepper from vault.decrypted_secrets where name='hodoory_tour_pepper';ip:=host((body->>'ip')::inet);if row.ip_hash<>encode(extensions.hmac(ip,pepper,'sha256'),'hex')then raise exception 'TOUR_EXPIRED';end if;
return jsonb_build_object('expiresAt',row.expires_at,'remainingSeconds',greatest(0,extract(epoch from row.expires_at-now())));
else raise exception 'UNKNOWN_WORKER_ACTION';end if;end$$;
create function public.hodoory_worker(p_action text,p_body jsonb default '{}')returns jsonb language sql security invoker set search_path='' as $$select attend_private.worker(p_action,p_body)$$;
revoke all on function attend_private.worker(text,jsonb),public.hodoory_worker(text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.worker(text,jsonb),public.hodoory_worker(text,jsonb)to service_role;
