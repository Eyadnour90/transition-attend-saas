-- Final failed transactions must close their attempt, while paid attempts stay immutable.
do $patch$ declare source text;needle text:='if target_state<>''confirmed''or a.applied_at is not null then return';begin
 source:=pg_get_functiondef('attend_private.billing_service(text,jsonb)'::regprocedure);
 if position('FINAL_FAILURE_STATE_V1' in source)=0 then
 if position(needle in source)=0 then raise exception 'BILLING_CALLBACK_GUARD_CHANGED';end if;
 source:=replace(source,needle,$insert$
-- FINAL_FAILURE_STATE_V1
if target_state='failed'and a.applied_at is null and a.state not in('confirmed','reversed','review')then
 update attend_private.billing_attempts set state='failed',checkout_url=null where id=a.id;
end if;
$insert$||needle);execute source;end if;
end $patch$;

create or replace function public.hodoory_enrollment_service(p_action text,p_body jsonb) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare email_address text:=lower(trim(p_body->>'email'));u auth.users;a attend_private.billing_attempts;en attend_private.enrollments;t uuid;prepared jsonb;ip text:=p_body->>'ipHash';eh text;receipt jsonb;
begin
 if p_action='admit' then
  if email_address is null or length(email_address)>254 or email_address!~'^[^ @]+@[^ @]+[.][^ @]+$'or length(coalesce(p_body->>'password',''))not between 10 and 128 or ip!~'^[0-9a-f]{64}$'then raise exception 'INVALID_ENROLLMENT';end if;
  eh:=encode(extensions.digest(email_address,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtext('enroll-ip:'||ip));
  perform pg_advisory_xact_lock(hashtext('enroll-email:'||eh));
  if(select count(*)from attend_private.enrollment_limits where ip_hash=ip and created_at>now()-interval '1 hour')>=10 or(select count(*)from attend_private.enrollment_limits where email_hash=eh and created_at>now()-interval '1 hour')>=5 then return '{"error":"ENROLLMENT_RATE_LIMIT"}';end if;
  insert into attend_private.enrollment_limits(ip_hash,email_hash)values(ip,eh);
  delete from attend_private.enrollment_limits where created_at<now()-interval '2 days';
  select *into u from auth.users where lower(auth.users.email)=email_address;
  if found then
   if u.email_confirmed_at is not null or u.encrypted_password is null or u.encrypted_password<>extensions.crypt(p_body->>'password',u.encrypted_password)then return '{"error":"ACCOUNT_EXISTS"}';end if;
   if exists(select from attend_private.platform_staff where user_id=u.id)or exists(select from attend_private.members m join attend_private.tenants c on c.id=m.tenant_id where m.user_id=u.id and(m.role<>'owner'or c.payload->>'billingStatus' is distinct from 'pending_verification'))or exists(select from attend_private.trial_claims where user_id=u.id)then return '{"error":"ACCOUNT_EXISTS"}';end if;
   if exists(select from attend_private.employees e where lower(e.payload->>'email')=email_address and not exists(select from attend_private.members m where m.user_id=u.id and m.role='owner'and m.employee_id=e.id))then return '{"error":"ACCOUNT_EXISTS"}';end if;
   return jsonb_build_object('userId',u.id);
  end if;
  if exists(select from attend_private.employees where lower(payload->>'email')=email_address)then return '{"error":"ACCOUNT_EXISTS"}';end if;
  return '{"newUser":true}';
 end if;
 if p_action='prepare' then
  if coalesce(p_body->>'tokenHash','')!~'^[0-9a-f]{64}$'then raise exception 'INVALID_ENROLLMENT';end if;
  select *into u from auth.users where id=(p_body->>'userId')::uuid;
  if not found or u.email_confirmed_at is not null or exists(select from attend_private.members m join attend_private.tenants c on c.id=m.tenant_id where m.user_id=u.id and(m.role<>'owner'or c.payload->>'billingStatus' is distinct from 'pending_verification'))or exists(select from attend_private.trial_claims where user_id=u.id)or exists(select from attend_private.platform_staff where user_id=u.id)then raise exception 'ACCOUNT_EXISTS';end if;
  perform set_config('request.jwt.claim.sub',u.id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'role','authenticated')::text,true);
  t:=attend_private.enrollment_start(p_body->'profile');
  prepared:=attend_private.enrollment_checkout(t,p_body->'profile'->>'plan','setup');
  insert into attend_private.enrollments(token_hash,user_id,attempt_id)values(p_body->>'tokenHash',u.id,(prepared->>'id')::uuid);
  return prepared;
 end if;
 if p_action not in('status','consume','retry')then raise exception 'INVALID_ENROLLMENT';end if;
 select *into en from attend_private.enrollments where token_hash=p_body->>'tokenHash' and expires_at>now()and consumed_at is null for update;
 if not found then return '{"state":"signin"}';end if;
 select *into a from attend_private.billing_attempts where id=en.attempt_id;
 if p_action='retry'then
  if a.applied_at is not null or a.state in('confirmed','review','reversed')then raise exception 'CHECKOUT_STATE';end if;
  perform set_config('request.jwt.claim.sub',en.user_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',en.user_id,'role','authenticated')::text,true);
  prepared:=attend_private.enrollment_checkout(a.tenant_id,a.plan,'setup');
  update attend_private.enrollments set attempt_id=(prepared->>'id')::uuid where token_hash=en.token_hash;
  return prepared;
 end if;
 if exists(select from attend_private.paymob_transactions where attempt_id=a.id and id=p_body->>'transactionId'and state in('failed','reversed','review'))then
 return jsonb_build_object('state',(select state from attend_private.paymob_transactions where attempt_id=a.id and id=p_body->>'transactionId'));
 end if;
 if a.applied_at is null or a.state<>'confirmed'or a.applied_transaction_id is null or not exists(select from attend_private.paymob_transactions where id=a.applied_transaction_id and attempt_id=a.id and state='confirmed')then
  return jsonb_build_object('state',case when a.state in('failed','reversed','review','expired')then a.state else 'pending'end,'url',case when a.state='pending'and a.expires_at>now()then a.checkout_url else null end);
 end if;
 if coalesce(p_body->>'transactionId','')<>a.applied_transaction_id then return '{"state":"pending"}';end if;
 if not attend_private.is_live(a.tenant_id)then return '{"state":"pending"}';end if;
 if p_action='consume'then update attend_private.enrollments set consumed_at=now()where token_hash=en.token_hash;end if;
 return jsonb_build_object('state','confirmed','userId',en.user_id,'email',(select auth.users.email from auth.users where id=en.user_id),'tenantId',a.tenant_id);
end $fn$;
revoke all on function public.hodoory_enrollment_service(text,jsonb)from public,anon,authenticated;
grant execute on function public.hodoory_enrollment_service(text,jsonb)to service_role;
