create function attend_private.identity()returns jsonb language plpgsql security definer set search_path='' as $$declare pr text;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;pr:=attend_private.platform_role();return jsonb_build_object('role',coalesce(pr,'customer'),'companies',case when pr='platform_owner'then(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',payload->>'name','plan',payload->>'plan')order by created_at desc),'[]')from attend_private.tenants)else'[]'::jsonb end);end$$;
create function public.hodoory_identity()returns jsonb language sql security invoker set search_path='' as $$select attend_private.identity()$$;
revoke all on function attend_private.identity(),public.hodoory_identity()from public,anon;
grant execute on function attend_private.identity(),public.hodoory_identity()to authenticated;
create function attend_private.start(p jsonb)returns uuid language plpgsql security definer set search_path='' as $$declare t uuid;begin
if auth.uid()is null or not exists(select from auth.users where id=auth.uid()and email_confirmed_at is not null)then raise exception 'VERIFY_EMAIL_FIRST';end if;
if not(p ?& array['name','company','address','city','postalCode','phone','country','plan','paymentMethod','consent'])or p->>'plan'not in('standard','premium')or p->>'paymentMethod'not in('card','apple_pay')or p->>'consent'<>'true'then raise exception 'INVALID_PROFILE';end if;
if length(trim(p->>'name'))not between 2 and 100 or length(trim(p->>'company'))not between 1 and 80 or length(trim(p->>'address'))not between 3 and 300 or length(trim(p->>'city'))not between 2 and 100 or length(trim(p->>'postalCode'))not between 2 and 20 or length(trim(p->>'phone'))not between 7 and 30 or p->>'country'not in('EG','SA','AE')then raise exception 'INVALID_PROFILE';end if;
perform pg_advisory_xact_lock(hashtext(auth.uid()::text));select tenant_id into t from attend_private.members where user_id=auth.uid()and role='owner';
if t is null then t:=attend_private.onboard(p->>'company',p->>'plan');end if;
insert into attend_private.billing_profiles(tenant_id,user_id,payload)values(t,auth.uid(),p||jsonb_build_object('consentedAt',now(),'monthlyPriceMinor',case when p->>'plan'='premium'then 99900 else 69900 end,'currency','EGP','trialDays',15))on conflict(tenant_id)do update set payload=excluded.payload;
return t;end$$;
create function public.hodoory_start(p_profile jsonb)returns uuid language sql security invoker set search_path='' as $$select attend_private.start(p_profile)$$;
revoke all on function attend_private.start(jsonb),public.hodoory_start(jsonb)from public,anon;
grant execute on function attend_private.start(jsonb),public.hodoory_start(jsonb)to authenticated;
-- Trial activation is service-only, after provider-verified card setup. It never renews a trial.
create function attend_private.activate_trial(t uuid,reference text)returns jsonb language plpgsql security definer set search_path='' as $$declare profile attend_private.billing_profiles;finish timestamptz;begin
perform 1 from attend_private.tenants where id=t for update;select *into profile from attend_private.billing_profiles where tenant_id=t;
if profile.tenant_id is null or length(reference)<5 then raise exception 'VERIFIED_PAYMENT_METHOD_REQUIRED';end if;
if exists(select from attend_private.trial_claims where user_id=profile.user_id or tenant_id=t)then return '{"ok":true,"replayed":true}';end if;
finish:=now()+interval '15 days';insert into attend_private.trial_claims values(profile.user_id,t,now(),finish,reference);
update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',finish,'trialEndsAt',finish,'billingStatus','trial','paymentMethod',profile.payload->>'paymentMethod','plan',profile.payload->>'plan')where id=t;
insert into attend_private.audit(tenant_id,event,after_value)values(t,'subscription.trial.started',jsonb_build_object('endsAt',finish));return jsonb_build_object('ok',true,'endsAt',finish);end$$;
revoke all on function attend_private.activate_trial(uuid,text)from public,anon,authenticated;
create or replace function attend_private.is_live(t uuid)returns boolean language sql stable security definer set search_path='' as $$select (payload->>'expiresAt')::timestamptz+case when payload->>'billingStatus'='trial'then interval '0 days'else interval '3 days'end>now()from attend_private.tenants where id=t$$;
