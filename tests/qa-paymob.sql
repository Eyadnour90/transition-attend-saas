-- Operator-only synthetic TEST ledger verification. No gateway transaction or charge.
-- No fixture persists and no real Auth user's membership is touched.
begin;set local statement_timeout='25s';
do $qa$
declare owner_id uuid:=gen_random_uuid();foreign_id uuid:=gen_random_uuid();tenant uuid;cfg jsonb;a jsonb;b jsonb;s jsonb;before_expiry text;after_expiry text;trial_end timestamptz;trial_start timestamptz;transaction_id text:=(floor(extract(epoch from clock_timestamp())*1000000))::text;begin
 insert into auth.users(id,email,email_confirmed_at)values(owner_id,owner_id||'@example.invalid',now()),(foreign_id,foreign_id||'@example.invalid',now());
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;
 tenant:=public.hodoory_start('{"name":"QA owner","company":"Rollback Paymob TEST QA","address":"Fictional QA street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}');
 a:=public.hodoory_checkout_prepare(tenant,'premium','auto');
 if a->>'state'<>'new'or a->>'purpose'<>'setup'or(a->>'amountMinor')::int<>99900 then raise exception 'QA_PREPARE';end if;
 reset role;set local role service_role;cfg:=public.hodoory_billing_service('config');
 perform public.hodoory_billing_service('bind',jsonb_build_object('id',a->>'id','orderId',transaction_id,'intentionId','qa-synthetic','url','https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_fixture&clientSecret=fictional'));
 b:=jsonb_build_object('mode','test','transactionId',transaction_id,'orderId',transaction_id,'integrationId',cfg->>'integrationId','amountMinor',99900,'currency','EGP','state','pending');
 perform public.hodoory_billing_service('callback',b);reset role;set local role authenticated;
 s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'pending'then raise exception 'QA_PENDING_GRANTED';end if;
 reset role;set local role service_role;perform public.hodoory_billing_service('callback',b||'{"state":"confirmed"}');perform public.hodoory_billing_service('callback',b||'{"state":"confirmed"}');reset role;
 select started_at,ends_at into trial_start,trial_end from attend_private.trial_claims where tenant_id=tenant;
 if trial_end-trial_start<>interval '15 days'then raise exception 'QA_TRIAL_DURATION';end if;
 if(select count(*)from attend_private.payment_events where tenant_id=tenant)<>1 then raise exception 'QA_DUPLICATE_PAYMENT';end if;
 set local role authenticated;s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'confirmed'or s->>'purpose'<>'setup'or s->>'tenantId'<>tenant::text then raise exception 'QA_RESULT';end if;
 perform set_config('request.jwt.claim.sub',foreign_id::text,true);s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'pending'or s?'tenantId'then raise exception 'QA_FOREIGN_LEAK';end if;
 reset role;set local role service_role;perform public.hodoory_billing_service('callback',b||'{"state":"reversed"}');perform public.hodoory_billing_service('callback',b||'{"state":"confirmed"}');reset role;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'reversed'then raise exception 'QA_REVERSED_REVIVED';end if;reset role;
end$qa$;
rollback;
select 'PASS: synthetic Test setup, pending guard, 15-day activation, repeated callback, foreign isolation, terminal reversal; fixtures rolled back' result;
