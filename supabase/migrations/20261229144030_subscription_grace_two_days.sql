-- Eyad 2026-12-29: two grace days after the end date (trial and paid), then the system stops for everyone.
-- One email to the owner a day before the end date.
create or replace function attend_private.is_live(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select exists(select from attend_private.internal_companies where tenant_id=t)or(select (payload->>'expiresAt')::timestamptz+case when payload->>'billingStatus'='pending_verification'then interval '0 days'else interval '2 days'end>now()from attend_private.tenants where id=t)
$$;
do $do$declare d text;n text;begin
 d:=pg_get_functiondef('attend_private.retention_stop(uuid)'::regprocedure);
 n:=replace(d,$q$case when p->>'billingStatus'='trial'then interval '0 days'else interval '3 days'end$q$,$q$interval '2 days'$q$);
 if n=d then raise exception 'PATCH_MISMATCH retention_stop';end if;execute n;

 d:=pg_get_functiondef('attend_private.billing_owner(uuid,text,jsonb)'::regprocedure);
 n:=replace(d,$q$'graceDays',case when company.payload->>'billingStatus'='trial'then 0 else 3 end$q$,$q$'graceDays',2$q$);
 if n=d then raise exception 'PATCH_MISMATCH billing_owner';end if;execute n;

 d:=pg_get_functiondef('attend_private.billing_service(text,jsonb)'::regprocedure);
 n:=replace(d,$q$now()-case when t.payload->>'billingStatus'='trial'then interval '1 day'else interval '3 days'end$q$,$q$now()-interval '2 days'$q$);
 if n=d then raise exception 'PATCH_MISMATCH billing_service';end if;execute n;

 d:=pg_get_functiondef('attend_private.retention_service(text,jsonb)'::regprocedure);
 n:=replace(d,E' if action=\'scan\'then\n',E' if action=\'scan\'then\n  perform attend_private.expiry_reminders();\n');
 if n=d then raise exception 'PATCH_MISMATCH retention_service';end if;
 execute $f$create function attend_private.expiry_reminders()returns integer language plpgsql security definer set search_path='' as $b$
declare r record;address text;cfg jsonb;n integer:=0;begin
 begin cfg:=attend_private.paymob_config();exception when others then cfg:=null;end;
 for r in select id,payload from attend_private.tenants x
  where x.payload->>'billingStatus'in('trial','active')and not x.payload?'cancelledAt'and not x.payload?'pausedAt'and coalesce(x.payload->>'qa','')<>'true'
  and(x.payload->>'expiresAt')::timestamptz>now()and(x.payload->>'expiresAt')::timestamptz<=now()+interval '1 day'
  and not attend_private.is_special(x.id)and not exists(select from attend_private.internal_companies i where i.tenant_id=x.id)
  and not exists(select from attend_private.mail_outbox m where m.tenant_id=x.id and m.kind='expiring'and m.payload->>'endsAt'=x.payload->>'expiresAt')loop
  -- A saved card that renews by itself needs no warning.
  continue when coalesce(cfg->>'motoIntegrationId','')~'^[1-9][0-9]{0,9}$'and coalesce(r.payload->>'autoRenew','true')='true'
   and exists(select from attend_private.saved_cards c where c.tenant_id=r.id and c.active);
  address:=null;
  select u.email into address from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=r.id and m.role='owner'order by u.created_at limit 1;
  continue when address is null;
  insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload)
  values(r.id,address,'expiring',jsonb_build_object('company',r.payload->>'name','endsAt',r.payload->>'expiresAt'))on conflict do nothing;
  if found then n:=n+1;end if;
 end loop;
 return n;
end$b$$f$;
 execute n;
end$do$;
revoke all on function attend_private.expiry_reminders()from public,anon,authenticated;
create unique index mail_outbox_expiring_once on attend_private.mail_outbox(tenant_id,(payload->>'endsAt'))where kind='expiring';
