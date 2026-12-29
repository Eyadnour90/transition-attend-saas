-- One checkout page with card + mobile wallet (Vodafone Cash and other wallets) + Apple Pay.
-- Integration IDs are not secrets: they live in worker_config 'paymob-methods'
-- ({"test":{"wallet":..,"applePay":..},"live":{...}}) or in the vault secret itself.
-- A paid callback may come from any of these for a customer-facing attempt; auto renewals stay MOTO only.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('attend_private.paymob_config()'::regprocedure);
  n := replace(d, $o$ return cfg;
end$o$, $o$ select payload->m into extra from attend_private.worker_config where key='paymob-methods';
 w:=coalesce(nullif(cfg->>'walletIntegrationId',''),extra->>'wallet');ap:=coalesce(nullif(cfg->>'applePayIntegrationId',''),extra->>'applePay');
 cfg:=cfg-'walletIntegrationId'-'applePayIntegrationId'||jsonb_strip_nulls(jsonb_build_object('walletIntegrationId',case when w~'^[1-9][0-9]{0,9}$'then w end,'applePayIntegrationId',case when ap~'^[1-9][0-9]{0,9}$'then ap end));
 return cfg;
end$o$);
  n := replace(n, 'declare cfg jsonb;m text', 'declare cfg jsonb;extra jsonb;w text;ap text;m text');
  if n = d or position('extra jsonb' in n) = 0 then raise exception 'PATCH_MISMATCH paymob_config'; end if;
  execute n;

  d := pg_get_functiondef('attend_private.billing_service(text,jsonb)'::regprocedure);
  n := replace(d, $o$coalesce(b->>'integrationId','')<>a.integration_id::text$o$,
    $o$not(coalesce(b->>'integrationId','')=a.integration_id::text or(a.auto is not true and coalesce(b->>'integrationId','')<>''and b->>'integrationId'in(coalesce(attend_private.paymob_config()->>'walletIntegrationId','-'),coalesce(attend_private.paymob_config()->>'applePayIntegrationId','-'))))$o$);
  if n = d then raise exception 'PATCH_MISMATCH billing_service'; end if;
  execute n;
end $$;
