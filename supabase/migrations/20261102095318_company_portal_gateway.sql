-- Tenant employee entry: private data stays RPC-only; public branding uses the Edge gateway.
create table attend_private.portal_rate_limits(key text primary key,hits integer not null,expires_at timestamptz not null);
alter table attend_private.portal_rate_limits enable row level security;
revoke all on attend_private.portal_rate_limits from public,anon,authenticated;
create index portal_rate_expiry on attend_private.portal_rate_limits(expires_at);

create function attend_private.portal_lookup(t uuid,mail text,rate_key text)returns jsonb
language plpgsql security definer set search_path='' as $$
declare co jsonb;n integer;begin
if length(rate_key)<>64 then raise exception 'INVALID_RATE_KEY';end if;
delete from attend_private.portal_rate_limits where expires_at<now();
insert into attend_private.portal_rate_limits values(rate_key,1,now()+interval '2 minutes')
on conflict(key)do update set hits=attend_private.portal_rate_limits.hits+1 returning hits into n;
if n>300 then return jsonb_build_object('limited',true);end if;
select payload into co from attend_private.tenants where id=t;
if co is null then return null;end if;
return jsonb_build_object('id',t,'name',co->>'name','theme',co->>'theme','logo',coalesce(co->>'logo',''),
'allowed',case when mail is null then null else exists(select from attend_private.employees where tenant_id=t and lower(payload->>'email')=lower(trim(mail)) and coalesce((payload->>'active')::boolean,false))end);
end$$;
create function public.hodoory_portal_lookup(p_tenant uuid,p_email text,p_rate_key text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.portal_lookup(p_tenant,p_email,p_rate_key)$$;
revoke all on function attend_private.portal_lookup(uuid,text,text),public.hodoory_portal_lookup(uuid,text,text)from public,anon,authenticated;
grant execute on function attend_private.portal_lookup(uuid,text,text),public.hodoory_portal_lookup(uuid,text,text)to service_role;
