-- Fictional server-ledger proof only. No gateway request or actual collection; all rows rolled back.
begin;set local statement_timeout='25s';
do $qa$
declare owner_id uuid:=gen_random_uuid();foreign_id uuid:=gen_random_uuid();tenant uuid;s jsonb;transaction_id text:=(floor(extract(epoch from clock_timestamp())*1000000))::text;begin
 insert into auth.users(id,email,email_confirmed_at)values(owner_id,owner_id||'@example.invalid',now()),(foreign_id,foreign_id||'@example.invalid',now());
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;
 tenant:=public.hodoory_start('{"name":"QA payment owner","company":"Rollback payment return QA","address":"Fictional QA street","city":"Cairo","postalCode":"11511","phone":"01000000000","country":"EG","plan":"premium","paymentMethod":"card","consent":true}');
 s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'pending'then raise exception 'QA_MISSING_PROOF_ACCEPTED';end if;
 reset role;set local role service_role;perform public.hodoory_worker('trial.activate',jsonb_build_object('tenantId',tenant,'providerReference','qa-no-card'));reset role;
 insert into attend_private.payment_events(provider,event_id,tenant_id,amount_minor,currency)values('paymob_test',transaction_id,tenant,99900,'EGP');
 set local role authenticated;s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'confirmed'or s->>'tenantId'<>tenant::text then raise exception 'QA_PROOF_NOT_CONFIRMED';end if;
 perform set_config('request.jwt.claim.sub',foreign_id::text,true);s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'pending'or s?'tenantId'then raise exception 'QA_FOREIGN_PROOF_LEAK';end if;
 reset role;update attend_private.tenants set payload=payload||'{"expiresAt":"2020-01-01T00:00:00Z"}'::jsonb where id=tenant;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);set local role authenticated;s:=public.hodoory_payment_status(transaction_id);if s->>'status'<>'activating'then raise exception 'QA_UNREADY_WORKSPACE_CONFIRMED';end if;reset role;
end$qa$;
rollback;
select 'PASS: missing proof, confirmed test ledger, foreign-owner isolation, activation gate; all fixtures rolled back' result;
