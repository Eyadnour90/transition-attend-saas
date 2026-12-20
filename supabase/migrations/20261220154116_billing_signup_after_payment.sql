-- Signup / enrollment service (service_role only) --------------------------------------------
create or replace function public.hodoory_enrollment_service(p_action text, p_body jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare email_address text:=lower(trim(p_body->>'email'));ip text:=p_body->>'ipHash';eh text;s attend_private.signups;a attend_private.billing_attempts;u auth.users;cfg jsonb;clean jsonb;t uuid;n integer;
begin
 -- SIGNUP_AFTER_PAYMENT_V1: nothing is created in auth or for the company until Paymob confirms.
 if p_action='admit'then
  if email_address is null or length(email_address)>254 or email_address!~'^[^ @]+@[^ @]+[.][^ @]+$'or coalesce(ip,'')!~'^[0-9a-f]{64}$'then raise exception 'INVALID_ENROLLMENT';end if;
  eh:=encode(extensions.digest(email_address,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtext('enroll-ip:'||ip));
  perform pg_advisory_xact_lock(hashtext('enroll-email:'||eh));
  if(select count(*)from attend_private.enrollment_limits where ip_hash=ip and created_at>now()-interval '1 hour')>=10 or(select count(*)from attend_private.enrollment_limits where email_hash=eh and created_at>now()-interval '1 hour')>=5 then return '{"error":"ENROLLMENT_RATE_LIMIT"}';end if;
  insert into attend_private.enrollment_limits(ip_hash,email_hash)values(ip,eh);
  delete from attend_private.enrollment_limits where created_at<now()-interval '2 days';
  if exists(select from auth.users where lower(auth.users.email)=email_address)or exists(select from attend_private.employees where lower(payload->>'email')=email_address)then return '{"error":"ACCOUNT_EXISTS"}';end if;
  return '{"ok":true}';
 end if;

 if p_action='prepare'then
  if email_address is null or length(email_address)>254 or email_address!~'^[^ @]+@[^ @]+[.][^ @]+$'or coalesce(p_body->>'tokenHash','')!~'^[0-9a-f]{64}$'
   or coalesce(p_body->>'pwHash','')!~'^[$]2[aby][$](1[0-2]|0[4-9])[$][./A-Za-z0-9]{53}$'or coalesce(p_body->>'termsLanguage','')not in('ar','en')then raise exception 'INVALID_ENROLLMENT';end if;
  clean:=attend_private.clean_billing_profile(p_body->'profile');
  if clean->>'paymentMethod'<>'card'then raise exception 'CARD_TEST_ONLY';end if;
  eh:=encode(extensions.digest(email_address,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtext('enroll-email:'||eh));
  if exists(select from auth.users where lower(auth.users.email)=email_address)or exists(select from attend_private.employees where lower(payload->>'email')=email_address)then raise exception 'ACCOUNT_EXISTS';end if;
  cfg:=attend_private.paymob_config();
  -- One open signup per email: an older unpaid one (another browser) can no longer be retried.
  update attend_private.billing_attempts set state='expired',checkout_url=null where state in('creating','pending')and signup_id in(select id from attend_private.signups where lower(email)=email_address and paid_at is null);
  update attend_private.signups set expires_at=least(expires_at,now())where lower(email)=email_address and paid_at is null;
  insert into attend_private.signups(email,pw_hash,profile,terms_language,token_hash,ip_hash)values(email_address,p_body->>'pwHash',clean,p_body->>'termsLanguage',p_body->>'tokenHash',ip)returning *into s;
  insert into attend_private.billing_attempts(signup_id,plan,purpose,amount_minor,integration_id)values(s.id,clean->>'plan','setup',100,(cfg->>'integrationId')::bigint)returning *into a;
  return jsonb_build_object('state','new','mode','test','id',a.id,'amountMinor',a.amount_minor,'integrationId',a.integration_id,'plan',a.plan,'purpose','setup','profile',clean,'email',email_address);
 end if;

 if p_action in('status','retry','consume','release')then
  if coalesce(p_body->>'tokenHash','')!~'^[0-9a-f]{64}$'then raise exception 'INVALID_ENROLLMENT';end if;
  select *into s from attend_private.signups where token_hash=p_body->>'tokenHash'for update;
  if not found then return '{"state":"signin"}';end if;
  if s.provisioned_at is not null then
   if p_action='consume'then
    -- The one-time sign-in only works in the browser that paid, once, within a day.
    if s.consumed_at is not null or s.paid_at<now()-interval '1 day'then return '{"state":"signin"}';end if;
    update attend_private.signups set consumed_at=now()where id=s.id;
    return jsonb_build_object('state','confirmed','userId',s.user_id,'email',s.email,'tenantId',s.tenant_id);
   end if;
   if p_action='release'then update attend_private.signups set consumed_at=null where id=s.id and consumed_at>now()-interval '5 minutes';return '{"ok":true}';end if;
   if s.consumed_at is not null then return '{"state":"signin"}';end if;
   return jsonb_build_object('state','confirmed','tenantId',s.tenant_id);
  end if;
  if s.conflict_at is not null then return '{"state":"review"}';end if;
  if s.paid_at is not null then return jsonb_build_object('state','activating','signupId',s.id);end if;
  if p_action='release'then return '{"ok":true}';end if;
  update attend_private.billing_attempts set state='expired',checkout_url=null where signup_id=s.id and(state='creating'and created_at<now()-interval '1 minute'or state='pending'and expires_at<=now());
  select *into a from attend_private.billing_attempts where signup_id=s.id order by created_at desc limit 1;
  if p_action='retry'then
   if s.expires_at<=now()or s.pw_hash is null then return '{"state":"expired"}';end if;
   if a.state='pending'and a.checkout_url is not null then return jsonb_build_object('state','reuse','mode','test','id',a.id,'url',a.checkout_url,'amountMinor',a.amount_minor);end if;
   if a.state='creating'then raise exception 'CHECKOUT_IN_PROGRESS';end if;
   select count(*)into n from attend_private.billing_attempts where signup_id=s.id and created_at>now()-interval '1 hour';
   if n>=8 then raise exception 'CHECKOUT_RATE_LIMIT';end if;
   cfg:=attend_private.paymob_config();
   insert into attend_private.billing_attempts(signup_id,plan,purpose,amount_minor,integration_id)values(s.id,s.profile->>'plan','setup',100,(cfg->>'integrationId')::bigint)returning *into a;
   return jsonb_build_object('state','new','mode','test','id',a.id,'amountMinor',a.amount_minor,'integrationId',a.integration_id,'plan',a.plan,'purpose','setup','profile',s.profile,'email',s.email);
  end if;
  return jsonb_build_object('state',case when a.state in('failed','reversed','review')then a.state when a.state='expired'or s.expires_at<=now()then 'expired'else 'pending'end,
   'url',case when a.state='pending'and a.expires_at>now()and s.expires_at>now()then a.checkout_url end);
 end if;

 if p_action='provision_claim'then
  select *into s from attend_private.signups where id=(p_body->>'id')::uuid for update;
  if not found or s.paid_at is null then raise exception 'NOT_PAID';end if;
  if s.provisioned_at is not null then return jsonb_build_object('state','done','tenantId',s.tenant_id);end if;
  if s.conflict_at is not null then return '{"state":"conflict"}';end if;
  select *into u from auth.users where lower(auth.users.email)=lower(s.email)order by created_at limit 1;
  if found then
   if coalesce(u.raw_app_meta_data->>'signup_id','')=s.id::text then return jsonb_build_object('state','user','userId',u.id);end if;
   -- The email was registered by someone else after this signup started: keep the payment for a manual refund.
   update attend_private.signups set conflict_at=now()where id=s.id;
   update attend_private.paymob_transactions set state='review',updated_at=now()where state='confirmed'and attempt_id in(select id from attend_private.billing_attempts where signup_id=s.id);
   update attend_private.billing_attempts set state='review',checkout_url=null where signup_id=s.id and state='confirmed';
   return '{"state":"conflict"}';
  end if;
  if s.pw_hash is null then raise exception 'SIGNUP_INCOMPLETE';end if;
  return jsonb_build_object('state','create','email',s.email,'pwHash',s.pw_hash,'name',s.profile->>'name');
 end if;

 if p_action='provision'then
  select *into s from attend_private.signups where id=(p_body->>'id')::uuid for update;
  if not found or s.paid_at is null then raise exception 'NOT_PAID';end if;
  if s.provisioned_at is not null then return jsonb_build_object('state','done','tenantId',s.tenant_id);end if;
  if s.conflict_at is not null then return '{"state":"conflict"}';end if;
  select *into u from auth.users where id=(p_body->>'userId')::uuid;
  if not found or lower(u.email)<>lower(s.email)or coalesce(u.raw_app_meta_data->>'signup_id','')<>s.id::text or u.email_confirmed_at is null then raise exception 'PROVISION_MISMATCH';end if;
  select *into a from attend_private.billing_attempts where signup_id=s.id and applied_at is not null and state='confirmed'order by applied_at limit 1;
  if not found then raise exception 'NOT_PAID';end if;
  perform set_config('request.jwt.claim.sub',u.id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'role','authenticated')::text,true);
  t:=attend_private.enrollment_start(s.profile||jsonb_build_object('termsAccepted',true,'termsVersion','2026-12-10.1','termsLanguage',s.terms_language));
  update attend_private.billing_attempts set tenant_id=t,user_id=u.id where signup_id=s.id;
  update attend_private.saved_cards set active=false where tenant_id is null and attempt_id in(select id from attend_private.billing_attempts where signup_id=s.id)
   and id<>(select c.id from attend_private.saved_cards c where c.attempt_id in(select id from attend_private.billing_attempts where signup_id=s.id)order by c.created_at desc limit 1);
  update attend_private.saved_cards set tenant_id=t where tenant_id is null and attempt_id in(select id from attend_private.billing_attempts where signup_id=s.id);
  perform attend_private.activate_trial(t,'paymob_test:'||a.applied_transaction_id);
  update attend_private.tenants set payload=payload||jsonb_build_object('autoRenew',true)||case when a.plan='standard'and coalesce(payload->>'theme','')not in('gold','blue')then '{"theme":"gold"}'::jsonb else '{}'::jsonb end where id=t;
  insert into attend_private.payment_events(provider,event_id,tenant_id,amount_minor,currency)values('paymob_test',a.applied_transaction_id,t,a.amount_minor,'EGP')on conflict do nothing;
  update attend_private.billing_attempts set period_start=c.started_at,period_end=c.ends_at from attend_private.trial_claims c where c.tenant_id=t and attend_private.billing_attempts.id=a.id;
  update attend_private.signups set provisioned_at=now(),user_id=u.id,tenant_id=t,pw_hash=null where id=s.id;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,u.id,'subscription.signup.paid',jsonb_build_object('receiptNo',a.receipt_no,'transactionId',a.applied_transaction_id));
  return jsonb_build_object('state','done','tenantId',t);
 end if;

 if p_action='due_provision'then
  return coalesce((select jsonb_agg(id)from attend_private.signups where paid_at is not null and provisioned_at is null and conflict_at is null and paid_at>now()-interval '30 days'),'[]');
 end if;

 if p_action='cleanup'then
  -- Unpaid signups (name, phone, email, password hash) do not stay longer than 24 hours.
  delete from attend_private.saved_cards where attempt_id in(select a2.id from attend_private.billing_attempts a2 join attend_private.signups s2 on s2.id=a2.signup_id where s2.paid_at is null and s2.created_at<now()-interval '24 hours');
  delete from attend_private.paymob_transactions where attempt_id in(select a2.id from attend_private.billing_attempts a2 join attend_private.signups s2 on s2.id=a2.signup_id where s2.paid_at is null and s2.created_at<now()-interval '24 hours');
  delete from attend_private.billing_attempts where signup_id in(select id from attend_private.signups where paid_at is null and created_at<now()-interval '24 hours');
  delete from attend_private.signups where paid_at is null and created_at<now()-interval '24 hours';
  get diagnostics n=row_count;
  update attend_private.signups set pw_hash=null where pw_hash is not null and(provisioned_at is not null or conflict_at is not null);
  return jsonb_build_object('deleted',n);
 end if;
 raise exception 'INVALID_ENROLLMENT';
end $function$;

