-- Paymob ledger (service_role only) ----------------------------------------------------------
create or replace function attend_private.billing_service(action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare a attend_private.billing_attempts;tx attend_private.paymob_transactions;company attend_private.tenants;s attend_private.signups;card attend_private.saved_cards;profile attend_private.billing_profiles;
 finish timestamptz;start_at timestamptz;target_state text;cfg jsonb;tid uuid;was text;begin
 if action='config'then return attend_private.paymob_config();end if;
 if action in('bind','failure')then
  select *into a from attend_private.billing_attempts where id=(b->>'id')::uuid for update;
  if not found or a.state<>'creating'then raise exception 'CHECKOUT_STATE';end if;
  if action='failure'then update attend_private.billing_attempts set state='failed',checkout_url=null where id=a.id;return '{"ok":true}';end if;
  if coalesce(b->>'orderId','')!~'^[1-9][0-9]{0,31}$'or length(coalesce(b->>'intentionId',''))not between 1 and 200 then raise exception 'INVALID_PROVIDER_RESPONSE';end if;
  if a.auto then
   -- Saved-card charges have no hosted checkout page.
   if b->>'url'is not null then raise exception 'INVALID_PROVIDER_RESPONSE';end if;
   update attend_private.billing_attempts set state='pending',order_id=b->>'orderId',intention_id=b->>'intentionId'where id=a.id;
  else
   if coalesce(b->>'url','')!~'^https://accept[.]paymob[.]com/unifiedcheckout/[?]publicKey=egy_pk_test_'then raise exception 'INVALID_PROVIDER_RESPONSE';end if;
   update attend_private.billing_attempts set state='pending',order_id=b->>'orderId',intention_id=b->>'intentionId',checkout_url=b->>'url'where id=a.id;
  end if;
  return '{"ok":true}';
 end if;

 if action='card'then
  if coalesce(b->>'orderId','')!~'^[1-9][0-9]{0,31}$'or length(coalesce(b->>'token',''))not between 8 and 200 or length(coalesce(b->>'masked',''))not between 4 and 32 then raise exception 'INVALID_CARD';end if;
  select *into a from attend_private.billing_attempts where order_id=b->>'orderId';
  if not found then raise exception 'ORDER_NOT_BOUND';end if;
  tid:=coalesce(a.tenant_id,(select tenant_id from attend_private.signups where id=a.signup_id));
  if tid is not null then
   perform 1 from attend_private.tenants where id=tid for update;
   update attend_private.saved_cards set active=false where tenant_id=tid and active and token<>b->>'token';
  end if;
  insert into attend_private.saved_cards(attempt_id,tenant_id,token,masked_pan,subtype)values(a.id,tid,b->>'token',b->>'masked',left(nullif(b->>'subtype',''),32))
  on conflict(token)do update set active=true,tenant_id=coalesce(attend_private.saved_cards.tenant_id,excluded.tenant_id),masked_pan=excluded.masked_pan;
  if tid is not null then update attend_private.tenants set payload=payload||'{"autoRenew":true}'::jsonb where id=tid and not payload?'autoRenew';end if;
  return '{"ok":true}';
 end if;

 if action='due'then
  return coalesce((select jsonb_agg(jsonb_build_object('tenant',t.id))from attend_private.tenants t
   where coalesce(t.payload->>'billingStatus','')in('active','trial')and coalesce(t.payload->>'autoRenew','true')='true'and not t.payload?'cancelledAt'
    and not attend_private.is_special(t.id)
    and exists(select from attend_private.saved_cards c where c.tenant_id=t.id and c.active)
    and(t.payload->>'expiresAt')::timestamptz<now()+interval '12 hours'
    and(t.payload->>'expiresAt')::timestamptz>now()-case when t.payload->>'billingStatus'='trial'then interval '1 day'else interval '3 days'end
    and not exists(select from attend_private.billing_attempts x where x.tenant_id=t.id and x.auto and x.created_at>now()-interval '20 hours')
    and not exists(select from attend_private.billing_attempts x where x.tenant_id=t.id and x.state in('creating','pending')and x.expires_at>now())),'[]');
 end if;

 if action='auto_create'then
  select *into company from attend_private.tenants where id=(b->>'tenant')::uuid for update;
  if not found then raise exception 'NOT_FOUND';end if;
  if b?'user'and not exists(select from attend_private.members m where m.tenant_id=company.id and m.user_id=(b->>'user')::uuid and m.role='owner')then raise exception 'FORBIDDEN';end if;
  if attend_private.is_special(company.id)then raise exception 'SPECIAL_NO_PAYMENT';end if;
  if company.payload->>'billingStatus'='pending_verification'then raise exception 'BILLING_PROFILE_REQUIRED';end if;
  if not b?'user'and company.payload?'cancelledAt'then raise exception 'CANCELLED';end if;
  select *into profile from attend_private.billing_profiles where tenant_id=company.id;
  if profile.tenant_id is null then raise exception 'BILLING_PROFILE_REQUIRED';end if;
  cfg:=attend_private.paymob_config();
  if coalesce(cfg->>'motoIntegrationId','')!~'^[1-9][0-9]{0,9}$'then raise exception 'AUTO_RENEW_NOT_CONFIGURED';end if;
  select *into card from attend_private.saved_cards where tenant_id=company.id and active order by created_at desc limit 1;
  if not found then raise exception 'NO_SAVED_CARD';end if;
  if exists(select from attend_private.billing_attempts where tenant_id=company.id and auto and created_at>now()-interval '3 minutes')then raise exception 'BUSY';end if;
  insert into attend_private.billing_attempts(tenant_id,user_id,plan,purpose,amount_minor,integration_id,auto,card_mask)
  values(company.id,profile.user_id,company.payload->>'plan','renew',attend_private.plan_price(company.payload->>'plan'),(cfg->>'motoIntegrationId')::bigint,true,card.masked_pan)returning *into a;
  return jsonb_build_object('id',a.id,'mode','test','amountMinor',a.amount_minor,'integrationId',a.integration_id,'plan',a.plan,'purpose','renew','profile',profile.payload,
   'email',(select email from auth.users where id=profile.user_id),'token',card.token,'masked',card.masked_pan);
 end if;

 if action='auto_failed'then
  select *into a from attend_private.billing_attempts where id=(b->>'id')::uuid for update;
  if not found or not a.auto then raise exception 'CHECKOUT_STATE';end if;
  if a.state in('creating','pending')and a.applied_at is null then
   update attend_private.billing_attempts set state='failed',checkout_url=null where id=a.id;
   perform attend_private.queue_mail(a.tenant_id,'card_failed',jsonb_build_object('masked',a.card_mask,'amountMinor',a.amount_minor));
   insert into attend_private.audit(tenant_id,event,after_value)values(a.tenant_id,'subscription.test.auto_failed',jsonb_build_object('reason',left(coalesce(b->>'reason',''),120)));
  end if;
  return '{"ok":true}';
 end if;

 if action<>'callback'then raise exception 'UNKNOWN_BILLING_ACTION';end if;
 -- Signed Paymob order ID is bound by our server when it creates the intention.
 select *into a from attend_private.billing_attempts where order_id=b->>'orderId';
 if not found then raise exception 'ORDER_NOT_BOUND';end if;
 if a.tenant_id is not null then perform 1 from attend_private.tenants where id=a.tenant_id for update;
 else perform 1 from attend_private.signups where id=a.signup_id for update;end if;
 select *into a from attend_private.billing_attempts where id=a.id for update;
 if coalesce(b->>'mode','')<>'test'or coalesce(b->>'currency','')<>'EGP'or coalesce(b->>'amountMinor','')<>a.amount_minor::text or coalesce(b->>'integrationId','')<>a.integration_id::text or coalesce(b->>'transactionId','')!~'^[1-9][0-9]{0,31}$'or coalesce(b->>'state','')not in('pending','failed','confirmed','reversed')then raise exception 'PAYMENT_MISMATCH';end if;
 select *into tx from attend_private.paymob_transactions where id=b->>'transactionId';
 if found and tx.attempt_id<>a.id then raise exception 'TRANSACTION_MISMATCH';end if;
 -- Reversal is terminal; stale pending/failure cannot undo a success.
 target_state:=case when tx.state='reversed'or b->>'state'='reversed'then 'reversed'when tx.state in('confirmed','review')then tx.state else b->>'state'end;
 if target_state='confirmed'and a.applied_transaction_id is not null and a.applied_transaction_id<>b->>'transactionId'then target_state:='review';end if;
 insert into attend_private.paymob_transactions(id,attempt_id,state)values(b->>'transactionId',a.id,target_state)on conflict(id)do update set state=excluded.state,updated_at=now()where attend_private.paymob_transactions.attempt_id=excluded.attempt_id;
 if not found then raise exception 'TRANSACTION_MISMATCH';end if;
 if target_state in('review','reversed')then
  update attend_private.billing_attempts set state=target_state,checkout_url=null where id=a.id;
  insert into attend_private.audit(tenant_id,event,after_value)select a.tenant_id,'subscription.test.'||target_state,jsonb_build_object('transactionId',b->>'transactionId')where a.tenant_id is not null and(tx.id is null or tx.state<>target_state);
  return jsonb_build_object('ok',true,'state',target_state);
 end if;
 -- FINAL_FAILURE_STATE_V1
 if target_state='failed'and a.applied_at is null and a.state not in('confirmed','reversed','review')then
  was:=a.state;
  update attend_private.billing_attempts set state='failed',checkout_url=null where id=a.id;
  if a.auto and was<>'failed'then perform attend_private.queue_mail(a.tenant_id,'card_failed',jsonb_build_object('masked',a.card_mask,'amountMinor',a.amount_minor));end if;
 end if;
 if target_state<>'confirmed'or a.applied_at is not null then return jsonb_build_object('ok',true,'state',target_state,'replayed',a.applied_at is not null);end if;
 -- No later success can reactivate a reversed/reviewed order.
 if a.state in('review','reversed')then update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;

 -- New subscriber: record the payment; the edge function creates the account and the company.
 if a.tenant_id is null then
  select *into s from attend_private.signups where id=a.signup_id;
  if s.paid_at is not null then
   update attend_private.billing_attempts set state='review',checkout_url=null where id=a.id;update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';
  end if;
  update attend_private.signups set paid_at=now()where id=s.id;
  update attend_private.billing_attempts set state='confirmed',applied_transaction_id=b->>'transactionId',applied_at=now(),checkout_url=null,receipt_no=nextval('attend_private.receipt_seq'),card_mask=left(nullif(b->>'card',''),40)where id=a.id;
  return jsonb_build_object('ok',true,'state','confirmed','provision',s.id);
 end if;

 select *into company from attend_private.tenants where id=a.tenant_id;
 if a.plan='standard'and((select count(*)from attend_private.employees where tenant_id=a.tenant_id and coalesce((payload->>'active')::boolean,false))>30 or(select count(*)from attend_private.branches where tenant_id=a.tenant_id)>1)then
  update attend_private.billing_attempts set state='review',checkout_url=null where id=a.id;update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;
 if a.purpose='setup'then
  if exists(select from attend_private.trial_claims where user_id=a.user_id or tenant_id=a.tenant_id)then update attend_private.billing_attempts set state='review',checkout_url=null where id=a.id;update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;
  -- Use the checkout snapshot, not a browser-edited profile.
  update attend_private.billing_profiles set payload=payload||jsonb_build_object('plan',a.plan,'paymentMethod','card')where tenant_id=a.tenant_id;
  perform attend_private.activate_trial(a.tenant_id,'paymob_test:'||(b->>'transactionId'));
  update attend_private.tenants set payload=payload||jsonb_build_object('autoRenew',coalesce(payload->'autoRenew','true'::jsonb))||case when a.plan='standard'and coalesce(payload->>'theme','')not in('gold','blue')then '{"theme":"gold"}'::jsonb else '{}'::jsonb end where id=a.tenant_id;
  select started_at,ends_at into start_at,finish from attend_private.trial_claims where tenant_id=a.tenant_id;
 elsif a.purpose='upgrade'then
  start_at:=now();finish:=(company.payload->>'expiresAt')::timestamptz;
  update attend_private.tenants set payload=payload||'{"plan":"premium"}'::jsonb where id=a.tenant_id;
  update attend_private.billing_profiles set payload=payload||jsonb_build_object('plan','premium','monthlyPriceMinor',99900)where tenant_id=a.tenant_id;
  insert into attend_private.audit(tenant_id,event,after_value)values(a.tenant_id,'subscription.test.upgraded',jsonb_build_object('endsAt',finish,'transactionId',b->>'transactionId'));
 else
  start_at:=greatest(now(),(company.payload->>'expiresAt')::timestamptz);finish:=start_at+interval '1 month';
  -- A paid renewal ends any cancellation.
  update attend_private.tenants set payload=(payload-'cancelledAt'-'cancelReason'-'cancelNote'-'cancelledBy'-'autoRenewBefore')||jsonb_build_object('plan',a.plan,'expiresAt',finish,'billingStatus','active','paymentMethod','card','autoRenew',case when company.payload?'cancelledAt'then coalesce(company.payload->'autoRenewBefore','true'::jsonb)else coalesce(payload->'autoRenew','true'::jsonb)end,'theme',case when a.plan='standard'and coalesce(payload->>'theme','')not in('gold','blue')then 'gold'else payload->>'theme'end)where id=a.tenant_id;
  insert into attend_private.audit(tenant_id,event,after_value)values(a.tenant_id,case when a.auto then 'subscription.test.auto_renewed'else 'subscription.test.renewed'end,jsonb_build_object('endsAt',finish,'transactionId',b->>'transactionId'));
  if a.auto then perform attend_private.queue_mail(a.tenant_id,'renewed',jsonb_build_object('masked',a.card_mask,'amountMinor',a.amount_minor,'endsAt',finish));end if;
 end if;
 insert into attend_private.payment_events(provider,event_id,tenant_id,amount_minor,currency)values('paymob_test',b->>'transactionId',a.tenant_id,a.amount_minor,'EGP');
 update attend_private.billing_attempts set state='confirmed',applied_transaction_id=b->>'transactionId',applied_at=now(),checkout_url=null,receipt_no=nextval('attend_private.receipt_seq'),period_start=start_at,period_end=finish,card_mask=coalesce(card_mask,left(nullif(b->>'card',''),40))where id=a.id;
 return '{"ok":true,"state":"confirmed"}';
end$function$;

-- Owner checkout (renew / upgrade / legacy setup) --------------------------------------------
create or replace function attend_private.checkout_prepare(t uuid, chosen text, purpose text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare a attend_private.billing_attempts;profile attend_private.billing_profiles;cfg jsonb;company attend_private.tenants;amount bigint;days integer;begin
 if auth.uid()is null or coalesce(attend_private.role_for(t),'')not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
 if chosen is null or chosen not in('standard','premium')or purpose is null or purpose not in('setup','renew','auto','upgrade')then raise exception 'INVALID_CHECKOUT';end if;
 select *into company from attend_private.tenants where id=t for update;
 if attend_private.is_special(t)then raise exception 'SPECIAL_NO_PAYMENT';end if;
 if purpose in('auto','renew')then purpose:=case when company.payload->>'billingStatus'='pending_verification'and not exists(select from attend_private.trial_claims where tenant_id=t)then 'setup'else 'renew'end;end if;
 select *into profile from attend_private.billing_profiles where tenant_id=t;
 if profile.tenant_id is null then raise exception 'BILLING_PROFILE_REQUIRED';end if;
 if profile.payload->>'paymentMethod'<>'card'then raise exception 'CARD_TEST_ONLY';end if;
 if purpose='setup'and exists(select from attend_private.trial_claims where user_id=profile.user_id or tenant_id=t)then raise exception 'TRIAL_ALREADY_USED';end if;
 if purpose='upgrade'then
  if chosen<>'premium'or company.payload->>'plan'<>'standard'then raise exception 'INVALID_CHECKOUT';end if;
  if company.payload->>'billingStatus'in('trial','pending_verification')then
   -- Inside the 15-day start the upgrade is free and immediate.
   update attend_private.tenants set payload=payload||'{"plan":"premium"}'::jsonb where id=t;
   update attend_private.billing_profiles set payload=payload||jsonb_build_object('plan','premium','monthlyPriceMinor',99900)where tenant_id=t;
   insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.upgraded.trial','{"plan":"premium"}');
   return '{"state":"done","mode":"test"}';
  end if;
  if(company.payload->>'expiresAt')::timestamptz<=now()then raise exception 'RENEW_FIRST';end if;
  -- (999-699) EGP per 30 days = 10 EGP for each day left, at least 1 EGP.
  days:=ceil(extract(epoch from((company.payload->>'expiresAt')::timestamptz-now()))/86400.0)::integer;
  amount:=least(99900,greatest(100,days*1000));
 elsif purpose='renew'then
  if chosen='standard'and company.payload->>'plan'='premium'then raise exception 'DOWNGRADE_VIA_SUPPORT';end if;
  amount:=attend_private.plan_price(chosen);
 else amount:=100;end if;
 if chosen='standard'and((select count(*)from attend_private.employees where tenant_id=t and coalesce((payload->>'active')::boolean,false))>30 or(select count(*)from attend_private.branches where tenant_id=t)>1)then raise exception 'DOWNGRADE_REQUIRES_SELECTION';end if;
 cfg:=attend_private.paymob_config();
 update attend_private.billing_attempts set state='expired',checkout_url=null where tenant_id=t and not auto and(state='creating'and created_at<now()-interval '1 minute'or state='pending'and expires_at<=now());
 select *into a from attend_private.billing_attempts where tenant_id=t and not auto and state in('creating','pending')order by created_at desc limit 1;
 if found then
  if a.plan<>chosen or a.purpose<>purpose then raise exception 'CHECKOUT_IN_PROGRESS';end if;
  if a.state='creating'then raise exception 'CHECKOUT_IN_PROGRESS';end if;
  return jsonb_build_object('state','reuse','mode','test','id',a.id,'url',a.checkout_url,'amountMinor',a.amount_minor);
 end if;
 if(select count(*)from attend_private.billing_attempts where tenant_id=t and created_at>now()-interval '10 minutes')>=5 then raise exception 'CHECKOUT_RATE_LIMIT';end if;
 insert into attend_private.billing_attempts(tenant_id,user_id,plan,purpose,amount_minor,integration_id)values(t,profile.user_id,chosen,purpose,amount,(cfg->>'integrationId')::bigint)returning *into a;
 return jsonb_build_object('state','new','mode','test','id',a.id,'amountMinor',a.amount_minor,'integrationId',a.integration_id,'plan',chosen,'purpose',purpose,'profile',profile.payload,'email',(select email from auth.users where id=profile.user_id));
end$function$;

-- Owner subscription page --------------------------------------------------------------------
create or replace function attend_private.billing_owner(t uuid, action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r text:=attend_private.role_for(t);company attend_private.tenants;card attend_private.saved_cards;cfg jsonb;special boolean;quote jsonb;days integer;n integer;before jsonb;begin
 if auth.uid()is null or coalesce(r,'')not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
 if action not in('status','payments','autorenew','forget_card','cancel','resume','special')then raise exception 'INVALID_BILLING_ACTION';end if;
 select *into company from attend_private.tenants where id=t for update;
 if not found then raise exception 'FORBIDDEN';end if;
 special:=attend_private.is_special(t);
 if action='status'then
  select *into card from attend_private.saved_cards where tenant_id=t and active order by created_at desc limit 1;
  begin cfg:=attend_private.paymob_config();exception when others then cfg:=null;end;
  if company.payload->>'plan'='standard'and not special then
   if company.payload->>'billingStatus'in('trial','pending_verification')then quote:='{"free":true,"amountMinor":0}';
   elsif(company.payload->>'expiresAt')::timestamptz>now()then
    days:=ceil(extract(epoch from((company.payload->>'expiresAt')::timestamptz-now()))/86400.0)::integer;
    quote:=jsonb_build_object('free',false,'amountMinor',least(99900,greatest(100,days*1000)),'days',days);
   end if;
  end if;
  return jsonb_build_object('plan',company.payload->>'plan','billingStatus',company.payload->>'billingStatus','expiresAt',company.payload->>'expiresAt','live',attend_private.is_live(t),
   'special',special,'specialFlag',coalesce(company.payload->>'special','')='true','internal',exists(select from attend_private.internal_companies where tenant_id=t),
   'autoRenew',coalesce(company.payload->>'autoRenew','true')='true'and not company.payload?'cancelledAt',
   'card',case when card.id is null then null else jsonb_build_object('masked',card.masked_pan,'subtype',card.subtype)end,
   'cancelled',company.payload?'cancelledAt','cancelledAt',company.payload->>'cancelledAt','cancelReason',company.payload->>'cancelReason',
   'upgrade',quote,'prices',jsonb_build_object('standard',69900,'premium',99900),'graceDays',case when company.payload->>'billingStatus'='trial'then 0 else 3 end,
   'autoReady',coalesce(cfg->>'motoIntegrationId','')~'^[1-9][0-9]{0,9}$','role',r);
 end if;
 if action='payments'then
  return coalesce((select jsonb_agg(jsonb_build_object('receiptNo',receipt_no,'purpose',purpose,'plan',plan,'amountMinor',amount_minor,'paidAt',applied_at,'periodStart',period_start,'periodEnd',period_end,
   'card',card_mask,'transactionId',applied_transaction_id,'auto',auto,'state',state)order by applied_at desc)
   from attend_private.billing_attempts where tenant_id=t and applied_at is not null and receipt_no is not null),'[]');
 end if;
 if action='special'then
  if r<>'platform_owner'then raise exception 'FORBIDDEN';end if;
  if exists(select from attend_private.internal_companies where tenant_id=t)then raise exception 'INTERNAL_COMPANY';end if;
  if jsonb_typeof(b->'on')is distinct from 'boolean'then raise exception 'INVALID_BILLING_ACTION';end if;
  if(b->>'on')::boolean then
   if coalesce(company.payload->>'special','')='true'then return '{"ok":true}';end if;
   update attend_private.tenants set payload=payload||jsonb_build_object('special',true,'specialBefore',jsonb_build_object('billingStatus',payload->>'billingStatus','expiresAt',payload->>'expiresAt'),'billingStatus','exempt','expiresAt','2099-12-31T00:00:00Z')where id=t;
  else
   if coalesce(company.payload->>'special','')<>'true'then return '{"ok":true}';end if;
   before:=company.payload->'specialBefore';
   -- Leaving "special" gives at least 7 days to pay.
   update attend_private.tenants set payload=(payload-'special'-'specialBefore')||jsonb_build_object('billingStatus',case when before->>'billingStatus'in('trial','active')then before->>'billingStatus'else 'active'end,
    'expiresAt',greatest(coalesce((before->>'expiresAt')::timestamptz,now()),now()+interval '7 days'))where id=t;
  end if;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.special',jsonb_build_object('on',b->'on'));
  return '{"ok":true}';
 end if;
 if special then raise exception 'SPECIAL_NO_PAYMENT';end if;
 if action='autorenew'then
  if jsonb_typeof(b->'on')is distinct from 'boolean'then raise exception 'INVALID_BILLING_ACTION';end if;
  if(b->>'on')::boolean and company.payload?'cancelledAt'then raise exception 'RESUME_FIRST';end if;
  update attend_private.tenants set payload=payload||jsonb_build_object('autoRenew',(b->>'on')::boolean)where id=t;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.autorenew',jsonb_build_object('on',b->'on'));
  return '{"ok":true}';
 end if;
 if action='forget_card'then
  update attend_private.saved_cards set active=false where tenant_id=t and active;
  insert into attend_private.audit(tenant_id,actor_id,event)values(t,auth.uid(),'subscription.card.removed');
  return '{"ok":true}';
 end if;
 if r<>'owner'then raise exception 'FORBIDDEN';end if;
 if action='cancel'then
  if company.payload?'cancelledAt'then raise exception 'ALREADY_CANCELLED';end if;
  if coalesce(b->>'reason','')not in('price','features','not_using','switching','temporary','other')then raise exception 'CANCEL_REASON_REQUIRED';end if;
  if length(coalesce(b->>'note',''))>500 then raise exception 'INVALID_NOTE';end if;
  insert into attend_private.portal_rate_limits values('cancel:'||auth.uid(),1,now()+interval '10 minutes')on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '10 minutes'else attend_private.portal_rate_limits.expires_at end returning hits into n;
  if n>5 then return '{"error":"TOO_MANY_ATTEMPTS"}';end if;
  -- Returned, not raised, so the attempt counter above is kept.
  if not exists(select from auth.users u where u.id=auth.uid()and u.encrypted_password is not null and u.encrypted_password=extensions.crypt(coalesce(b->>'password',''),u.encrypted_password))then return '{"error":"WRONG_PASSWORD"}';end if;
  update attend_private.tenants set payload=payload||jsonb_build_object('cancelledAt',now(),'cancelReason',b->>'reason','cancelNote',left(coalesce(b->>'note',''),500),'cancelledBy',auth.uid(),
   'autoRenewBefore',coalesce(payload->>'autoRenew','true')='true','autoRenew',false)where id=t;
  insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.cancelled',jsonb_build_object('reason',b->>'reason','endsAt',company.payload->>'expiresAt'));
  perform attend_private.queue_mail(t,'cancelled',jsonb_build_object('endsAt',company.payload->>'expiresAt'));
  return jsonb_build_object('ok',true,'expiresAt',company.payload->>'expiresAt');
 end if;
 -- resume
 if not company.payload?'cancelledAt'then raise exception 'NOT_CANCELLED';end if;
 if(company.payload->>'expiresAt')::timestamptz<=now()then raise exception 'RENEW_INSTEAD';end if;
 update attend_private.tenants set payload=(payload-'cancelledAt'-'cancelReason'-'cancelNote'-'cancelledBy'-'autoRenewBefore')||jsonb_build_object('autoRenew',coalesce(payload->'autoRenewBefore','true'::jsonb))where id=t;
 insert into attend_private.audit(tenant_id,actor_id,event)values(t,auth.uid(),'subscription.resumed');
 perform attend_private.queue_mail(t,'resumed',jsonb_build_object('endsAt',company.payload->>'expiresAt'));
 return '{"ok":true}';
end$function$;
revoke all on function attend_private.billing_owner(uuid,text,jsonb) from public;

create or replace function public.hodoory_billing(p_tenant uuid, p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.billing_owner(p_tenant,p_action,coalesce(p_body,'{}'::jsonb))$function$;
revoke all on function public.hodoory_billing(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_billing(uuid,text,jsonb) to authenticated,service_role;
grant execute on function attend_private.billing_owner(uuid,text,jsonb) to authenticated;
