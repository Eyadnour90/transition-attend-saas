-- Paymob TEST only. Private ledger; never store card details or raw gateway payloads.
create table attend_private.billing_attempts(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),
 user_id uuid not null references auth.users(id),plan text not null check(plan in('standard','premium')),
 purpose text not null check(purpose in('setup','renew')),amount_minor bigint not null check(amount_minor in(69900,99900)),
 integration_id bigint not null,state text not null default 'creating' check(state in('creating','pending','confirmed','failed','review','reversed','expired')),
 order_id text unique,intention_id text,checkout_url text,applied_transaction_id text,
 created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '1 hour',applied_at timestamptz
);
create index hodoory_attempt_tenant on attend_private.billing_attempts(tenant_id,created_at desc);
create table attend_private.paymob_transactions(
 id text primary key check(id~'^[1-9][0-9]{0,31}$'),attempt_id uuid not null references attend_private.billing_attempts(id),
 state text not null check(state in('pending','failed','confirmed','review','reversed')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index hodoory_transaction_attempt on attend_private.paymob_transactions(attempt_id);
alter table attend_private.billing_attempts enable row level security;
alter table attend_private.paymob_transactions enable row level security;
revoke all on attend_private.billing_attempts,attend_private.paymob_transactions from public,anon,authenticated;

create function attend_private.paymob_config()returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg jsonb;begin
 select decrypted_secret::jsonb into cfg from vault.decrypted_secrets where name='hodoory_paymob_test_v1';
 if cfg is null or coalesce(cfg->>'mode','')<>'test' or coalesce(cfg->>'secretKey','')not like 'egy_sk_test_%' or coalesce(cfg->>'publicKey','')not like 'egy_pk_test_%'or coalesce(length(cfg->>'hmac'),0)<16 or coalesce(cfg->>'integrationId','')!~'^[1-9][0-9]{0,9}$' then raise exception 'BILLING_NOT_CONFIGURED';end if;
 return cfg;
end$$;
revoke all on function attend_private.paymob_config()from public,anon,authenticated;

create function attend_private.checkout_prepare(t uuid,chosen text,purpose text)returns jsonb language plpgsql security definer set search_path='' as $$
declare a attend_private.billing_attempts;profile attend_private.billing_profiles;cfg jsonb;begin
 if auth.uid()is null or coalesce(attend_private.role_for(t),'')not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
 if chosen is null or chosen not in('standard','premium')or purpose is null or purpose not in('setup','renew','auto')then raise exception 'INVALID_CHECKOUT';end if;
 perform 1 from attend_private.tenants where id=t for update;
 if purpose='auto'then purpose:=case when exists(select from attend_private.trial_claims where tenant_id=t)then 'renew'else 'setup'end;end if;
 if purpose='renew'and not exists(select from attend_private.trial_claims where tenant_id=t)then purpose:='setup';end if;
 select *into profile from attend_private.billing_profiles where tenant_id=t;
 if profile.tenant_id is null then raise exception 'BILLING_PROFILE_REQUIRED';end if;
 if profile.payload->>'paymentMethod'<>'card'then raise exception 'CARD_TEST_ONLY';end if;
 if purpose='setup'and exists(select from attend_private.trial_claims where user_id=profile.user_id or tenant_id=t)then raise exception 'TRIAL_ALREADY_USED';end if;
 if chosen='standard'and((select count(*)from attend_private.employees where tenant_id=t and coalesce((payload->>'active')::boolean,false))>30 or(select count(*)from attend_private.branches where tenant_id=t)>1)then raise exception 'DOWNGRADE_REQUIRES_SELECTION';end if;
 cfg:=attend_private.paymob_config();
 update attend_private.billing_attempts set state='expired',checkout_url=null where tenant_id=t and(state='creating'and created_at<now()-interval '1 minute'or state='pending'and expires_at<=now());
 select *into a from attend_private.billing_attempts where tenant_id=t and state in('creating','pending')order by created_at desc limit 1;
 if found then
  if a.plan<>chosen or a.purpose<>purpose then raise exception 'CHECKOUT_IN_PROGRESS';end if;
  if a.state='creating'then raise exception 'CHECKOUT_IN_PROGRESS';end if;
  return jsonb_build_object('state','reuse','mode','test','id',a.id,'url',a.checkout_url,'amountMinor',a.amount_minor);
 end if;
 if(select count(*)from attend_private.billing_attempts where tenant_id=t and created_at>now()-interval '10 minutes')>=5 then raise exception 'CHECKOUT_RATE_LIMIT';end if;
 insert into attend_private.billing_attempts(tenant_id,user_id,plan,purpose,amount_minor,integration_id)values(t,profile.user_id,chosen,purpose,case when chosen='premium'then 99900 else 69900 end,(cfg->>'integrationId')::bigint)returning *into a;
 return jsonb_build_object('state','new','mode','test','id',a.id,'amountMinor',a.amount_minor,'integrationId',a.integration_id,'plan',chosen,'purpose',purpose,'profile',profile.payload,'email',(select email from auth.users where id=profile.user_id));
end$$;
create function public.hodoory_checkout_prepare(p_tenant uuid,p_plan text,p_purpose text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.checkout_prepare(p_tenant,p_plan,p_purpose)$$;
revoke all on function attend_private.checkout_prepare(uuid,text,text),public.hodoory_checkout_prepare(uuid,text,text)from public,anon;
grant execute on function attend_private.checkout_prepare(uuid,text,text),public.hodoory_checkout_prepare(uuid,text,text)to authenticated;

create function attend_private.billing_service(action text,b jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare a attend_private.billing_attempts;tx attend_private.paymob_transactions;company attend_private.tenants;finish timestamptz;result jsonb;target_state text;begin
 if action='config'then return attend_private.paymob_config();end if;
 if action in('bind','failure')then
  select *into a from attend_private.billing_attempts where id=(b->>'id')::uuid for update;
  if not found or a.state<>'creating'then raise exception 'CHECKOUT_STATE';end if;
  if action='failure'then update attend_private.billing_attempts set state='failed',checkout_url=null where id=a.id;return '{"ok":true}';end if;
  if coalesce(b->>'orderId','')!~'^[1-9][0-9]{0,31}$'or length(coalesce(b->>'intentionId',''))not between 1 and 200 or coalesce(b->>'url','')!~'^https://accept[.]paymob[.]com/unifiedcheckout/[?]publicKey=egy_pk_test_'then raise exception 'INVALID_PROVIDER_RESPONSE';end if;
  update attend_private.billing_attempts set state='pending',order_id=b->>'orderId',intention_id=b->>'intentionId',checkout_url=b->>'url'where id=a.id;
  return '{"ok":true}';
 end if;
 if action<>'callback'then raise exception 'UNKNOWN_BILLING_ACTION';end if;
 -- Signed Paymob order ID is bound by our server when it creates the intention.
 select *into a from attend_private.billing_attempts where order_id=b->>'orderId';
 if not found then raise exception 'ORDER_NOT_BOUND';end if;
 perform 1 from attend_private.tenants where id=a.tenant_id for update;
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
  insert into attend_private.audit(tenant_id,event,after_value)select a.tenant_id,'subscription.test.'||target_state,jsonb_build_object('transactionId',b->>'transactionId')where tx.id is null or tx.state<>target_state;
  return jsonb_build_object('ok',true,'state',target_state);
 end if;
 if target_state<>'confirmed'or a.applied_at is not null then return jsonb_build_object('ok',true,'state',target_state,'replayed',a.applied_at is not null);end if;
 -- No later success can reactivate a reversed/reviewed order.
 if a.state in('review','reversed')then update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;
 select *into company from attend_private.tenants where id=a.tenant_id;
 if a.plan='standard'and((select count(*)from attend_private.employees where tenant_id=a.tenant_id and coalesce((payload->>'active')::boolean,false))>30 or(select count(*)from attend_private.branches where tenant_id=a.tenant_id)>1)then
  update attend_private.billing_attempts set state='review',checkout_url=null where id=a.id;update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;
 if a.purpose='setup'then
  if exists(select from attend_private.trial_claims where user_id=a.user_id or tenant_id=a.tenant_id)then update attend_private.billing_attempts set state='review',checkout_url=null where id=a.id;update attend_private.paymob_transactions set state='review'where id=b->>'transactionId';return '{"ok":true,"state":"review"}';end if;
  -- Use the checkout snapshot, not a browser-edited profile.
  update attend_private.billing_profiles set payload=payload||jsonb_build_object('plan',a.plan,'paymentMethod','card')where tenant_id=a.tenant_id;
  result:=attend_private.activate_trial(a.tenant_id,'paymob_test:'||(b->>'transactionId'));
  if a.plan='standard'then update attend_private.tenants set payload=jsonb_set(payload,'{theme}',to_jsonb(case when coalesce(payload->>'theme','')not in('gold','blue')then 'gold'else payload->>'theme'end))where id=a.tenant_id;end if;
 else
  finish:=greatest(now(),(company.payload->>'expiresAt')::timestamptz)+interval '1 month';
  update attend_private.tenants set payload=payload||jsonb_build_object('plan',a.plan,'expiresAt',finish,'billingStatus','active','paymentMethod','card','theme',case when a.plan='standard'and payload->>'theme'not in('gold','blue')then 'gold'else payload->>'theme'end)where id=a.tenant_id;
  insert into attend_private.audit(tenant_id,event,after_value)values(a.tenant_id,'subscription.test.renewed',jsonb_build_object('endsAt',finish,'transactionId',b->>'transactionId'));
 end if;
 insert into attend_private.payment_events(provider,event_id,tenant_id,amount_minor,currency)values('paymob_test',b->>'transactionId',a.tenant_id,a.amount_minor,'EGP');
 update attend_private.billing_attempts set state='confirmed',applied_transaction_id=b->>'transactionId',applied_at=now(),checkout_url=null where id=a.id;
 return '{"ok":true,"state":"confirmed"}';
end$$;
create function public.hodoory_billing_service(p_action text,p_body jsonb default '{}')returns jsonb language sql security invoker set search_path='' as $$select attend_private.billing_service(p_action,p_body)$$;
revoke all on function attend_private.billing_service(text,jsonb),public.hodoory_billing_service(text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.billing_service(text,jsonb),public.hodoory_billing_service(text,jsonb)to service_role;

-- Receipt access is scoped to the current verified owner and immutable checkout amount.
create or replace function attend_private.payment_status(transaction_id text)returns jsonb language plpgsql security definer set search_path='' as $$
declare tx attend_private.paymob_transactions;a attend_private.billing_attempts;e attend_private.payment_events;company attend_private.tenants;begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 if transaction_id is null or transaction_id!~'^[1-9][0-9]{0,31}$'then return '{"status":"pending","mode":"test"}';end if;
 select *into tx from attend_private.paymob_transactions where id=transaction_id;
 if found then
  select *into a from attend_private.billing_attempts where id=tx.attempt_id;
  if coalesce(attend_private.role_for(a.tenant_id),'')not in('owner','platform_owner')then return '{"status":"pending","mode":"test"}';end if;
  if a.state in('review','reversed')or tx.state<>'confirmed'then return jsonb_build_object('status',case when a.state in('review','reversed')then a.state else tx.state end,'mode','test');end if;
  if a.applied_transaction_id<>transaction_id or a.applied_at is null then return '{"status":"activating","mode":"test"}';end if;
  select *into company from attend_private.tenants where id=a.tenant_id;
  if not coalesce(attend_private.is_live(a.tenant_id),false)then return '{"status":"activating","mode":"test"}';end if;
  return jsonb_build_object('status','confirmed','mode','test','transactionId',transaction_id,'tenantId',a.tenant_id,'companyName',company.payload->>'name','amountMinor',a.amount_minor,'currency','EGP','confirmedAt',a.applied_at,'purpose',a.purpose);
 end if;
 -- Existing service-only historical receipts remain readable.
 select *into e from attend_private.payment_events where provider='paymob_test'and event_id=transaction_id;
 if not found or coalesce(attend_private.role_for(e.tenant_id),'')not in('owner','platform_owner')then return '{"status":"pending","mode":"test"}';end if;
 select *into company from attend_private.tenants where id=e.tenant_id;
 if e.currency<>'EGP'or e.amount_minor<>(case when company.payload->>'plan'='premium'then 99900 when company.payload->>'plan'='standard'then 69900 else -1 end)then return '{"status":"pending","mode":"test"}';end if;
 if not coalesce(attend_private.is_live(e.tenant_id),false)then return '{"status":"activating","mode":"test"}';end if;
 return jsonb_build_object('status','confirmed','mode','test','transactionId',transaction_id,'tenantId',e.tenant_id,'companyName',company.payload->>'name','amountMinor',e.amount_minor,'currency','EGP','confirmedAt',e.created_at);
end$$;
