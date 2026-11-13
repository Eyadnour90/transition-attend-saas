-- Auth credentials are shared; subscriber entry and company membership are independent scopes.
create function attend_private.subscriber_allowed(uid uuid)returns boolean language sql stable security definer set search_path='' as $$
select exists(select from auth.users u where u.id=uid and u.email_confirmed_at is not null and(
 exists(select from attend_private.platform_staff ps where ps.user_id=u.id and ps.active)
 or exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.user_id=u.id and m.role='owner'and e.payload->>'role'='owner'and(e.payload->>'active')::boolean and lower(e.payload->>'email')=lower(u.email))
 or u.raw_app_meta_data->>'enrollment'='paymob_paid'))
$$;
revoke all on function attend_private.subscriber_allowed(uuid)from public,anon,authenticated;

create function attend_private.subscriber_lookup(mail text,rate_key text)returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer;begin
if rate_key!~'^[a-f0-9]{64}$'then raise exception 'INVALID_RATE_KEY';end if;
insert into attend_private.portal_rate_limits values('subscriber:'||rate_key,1,now()+interval '2 minutes')on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '2 minutes'else attend_private.portal_rate_limits.expires_at end returning hits into n;
if n>60 then return '{"limited":true}';end if;
return jsonb_build_object('allowed',exists(select from auth.users u where lower(u.email)=lower(trim(mail))and attend_private.subscriber_allowed(u.id)));
end$$;
create function public.hodoory_subscriber_lookup(p_email text,p_rate_key text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.subscriber_lookup(p_email,p_rate_key)$$;
revoke all on function attend_private.subscriber_lookup(text,text),public.hodoory_subscriber_lookup(text,text)from public,anon,authenticated;
grant execute on function attend_private.subscriber_lookup(text,text),public.hodoory_subscriber_lookup(text,text)to service_role;

create function attend_private.account_entry()returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();begin
if uid is null or not attend_private.session_is_current()then raise exception 'UNAUTHENTICATED';end if;
return jsonb_build_object('entry',case when attend_private.subscriber_allowed(uid)then'subscriber'when exists(select from attend_private.employees e join auth.users u on lower(e.payload->>'email')=lower(u.email)where u.id=uid and e.payload->>'role'<>'owner')then'employee'else'new'end,
'ownedCompanies',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.payload->>'name')order by t.created_at),'[]')from attend_private.tenants t join attend_private.members m on m.tenant_id=t.id join attend_private.employees e on e.tenant_id=t.id and e.id=m.employee_id where m.user_id=uid and m.role='owner'and e.payload->>'role'='owner'and(e.payload->>'active')::boolean));end$$;
revoke all on function attend_private.account_entry()from public,anon,authenticated;
-- Keep the installed platform-owner menu and internal-company card.
do $$declare def text;begin
select pg_get_functiondef('attend_private.identity()'::regprocedure)into def;
if position('ACCOUNT_ENTRY_V1'in def)=0 then
 def:=regexp_replace(def,'return jsonb_build_object\(','-- ACCOUNT_ENTRY_V1'||chr(10)||'return attend_private.account_entry()||jsonb_build_object(');
 execute def;
end if;
-- An employee cannot use the tenantless subscriber route or the legacy onboarding RPC.
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
if position('ACCOUNT_ENTRY_V1'in def)=0 then
 def:=regexp_replace(def,'\mbegin\M','begin -- ACCOUNT_ENTRY_V1'||chr(10)||'if t is null and auth.uid()is not null and not attend_private.subscriber_allowed(auth.uid())then raise exception ''SUBSCRIBER_NOT_REGISTERED'';end if;','i');execute def;
end if;
select pg_get_functiondef('attend_private.onboard(text,text)'::regprocedure)into def;
if position('ACCOUNT_ENTRY_V1'in def)=0 then
 def:=regexp_replace(def,'\mbegin\M','begin -- ACCOUNT_ENTRY_V1'||chr(10)||'if auth.uid()is not null and not attend_private.subscriber_allowed(auth.uid())and exists(select from attend_private.employees e join auth.users u on lower(e.payload->>''email'')=lower(u.email)where u.id=auth.uid()and e.payload->>''role''<>''owner'')then raise exception ''SUBSCRIBER_NOT_REGISTERED'';end if;','i');execute def;
end if;
end$$;
