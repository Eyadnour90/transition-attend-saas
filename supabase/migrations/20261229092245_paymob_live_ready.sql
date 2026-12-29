-- Paymob LIVE (Eyad 2026-12-29). Live turns on only when the vault secret hodoory_paymob_live_v1 exists
-- (same fields as the test secret: mode='live', secretKey egy_sk_live_…, publicKey egy_pk_live_…, hmac, integrationId, motoIntegrationId).
-- Until then everything stays on the test secret exactly as before. An invalid live secret fails closed (BILLING_NOT_CONFIGURED).
create or replace function attend_private.paymob_mode() returns text language sql stable security definer set search_path to '' as $$
 select case when exists(select from vault.decrypted_secrets where name='hodoory_paymob_live_v1') then 'live' else 'test' end$$;
revoke all on function attend_private.paymob_mode() from public,anon,authenticated;
create or replace function attend_private.paymob_config() returns jsonb language plpgsql security definer set search_path to '' as $function$
declare cfg jsonb;m text:=attend_private.paymob_mode();begin
 select decrypted_secret::jsonb into cfg from vault.decrypted_secrets where name=case when m='live' then 'hodoory_paymob_live_v1' else 'hodoory_paymob_test_v1' end;
 if cfg is null or coalesce(cfg->>'mode','')<>m or coalesce(cfg->>'secretKey','')not like 'egy_sk_'||m||'_%' or coalesce(cfg->>'publicKey','')not like 'egy_pk_'||m||'_%'or coalesce(length(cfg->>'hmac'),0)<16 or coalesce(cfg->>'integrationId','')!~'^[1-9][0-9]{0,9}$' then raise exception 'BILLING_NOT_CONFIGURED';end if;
 return cfg;
end$function$;
revoke all on function attend_private.paymob_config() from public,anon,authenticated;
do $do$
declare r record;d text;
begin
 for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind='f'
   and (n.nspname,p.proname) in (('attend_private','payment_status'),('attend_private','billing_service'),('attend_private','checkout_prepare'),('public','hodoory_enrollment_service'),('attend_private','enrollment_checkout')) loop
  d:=pg_get_functiondef(r.oid);
  if position($q$'mode','test'$q$ in d)=0 then raise exception 'PATCH_MISMATCH %',r.oid::regprocedure;end if;
  d:=replace(d,$q$'mode','test'$q$,$q$'mode',attend_private.paymob_mode()$q$);
  d:=replace(d,$q$coalesce(b->>'mode','')<>'test'$q$,$q$coalesce(b->>'mode','')<>attend_private.paymob_mode()$q$);
  execute d;
 end loop;
end $do$;
notify pgrst,'reload schema';
