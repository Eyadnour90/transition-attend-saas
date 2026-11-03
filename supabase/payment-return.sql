-- Read-only result for the TEST gateway. A browser redirect is never payment evidence.
-- The future signed Paymob webhook must validate capture, amount, currency and order ownership
-- before applying a payment under provider='paymob_test'. This adds no payment-writing API.
create function attend_private.payment_status(transaction_id text)returns jsonb language plpgsql security definer set search_path='' as $$
declare event attend_private.payment_events;company attend_private.tenants;begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 if transaction_id is null or transaction_id!~'^[1-9][0-9]{0,31}$'then return '{"status":"pending","mode":"test"}';end if;
 select *into event from attend_private.payment_events p where p.provider='paymob_test'and p.event_id=transaction_id;
 if not found or attend_private.role_for(event.tenant_id)not in('owner','platform_owner')or attend_private.role_for(event.tenant_id)is null then return '{"status":"pending","mode":"test"}';end if;
 select *into company from attend_private.tenants where id=event.tenant_id;
 if event.currency<>'EGP'or event.amount_minor<>(case when company.payload->>'plan'='premium'then 99900 when company.payload->>'plan'='standard'then 69900 else -1 end) then return '{"status":"pending","mode":"test"}';end if;
 if not coalesce(attend_private.is_live(event.tenant_id),false)then return '{"status":"activating","mode":"test"}';end if;
 return jsonb_build_object('status','confirmed','mode','test','transactionId',event.event_id,'tenantId',company.id,'companyName',company.payload->>'name','amountMinor',event.amount_minor,'currency',event.currency,'confirmedAt',event.created_at);
end$$;
create function public.hodoory_payment_status(p_transaction_id text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.payment_status(p_transaction_id)$$;
revoke all on function attend_private.payment_status(text),public.hodoory_payment_status(text)from public,anon;
grant execute on function attend_private.payment_status(text),public.hodoory_payment_status(text)to authenticated;
