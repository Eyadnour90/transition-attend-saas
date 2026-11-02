-- Current verified identities and optimistic employee form guards. No new public grants.
create or replace function attend_private.platform_role()returns text
language sql stable security definer set search_path='' as $$
 select ps.role from attend_private.platform_staff ps join auth.users u on u.id=ps.user_id
 where ps.user_id=(select auth.uid())and ps.active and u.email_confirmed_at is not null
$$;
create or replace function attend_private.role_for(t uuid)returns text
language sql stable security definer set search_path='' as $$
 select coalesce((select attend_private.platform_role()where attend_private.platform_role()='platform_owner'),
 (select m.role from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id
 join auth.users u on u.id=m.user_id where m.tenant_id=t and m.user_id=(select auth.uid())and(e.payload->>'active')::boolean
 and u.email_confirmed_at is not null and lower(u.email)=lower(e.payload->>'email')))
$$;
-- Existing function ACLs are retained by CREATE OR REPLACE.
do $patch$declare def text;anchor text;begin
 select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
 if position('EXPECTED_EMPLOYEE_V1'in def)=0 then
  anchor:=$find$if exists(select from attend_private.employees where id=rid and tenant_id<>t)then raise exception 'FORBIDDEN';end if;$find$;
  if position(anchor in def)=0 then raise exception 'UNEXPECTED_EMPLOYEE_GUARD_ANCHOR';end if;
  def:=replace(def,anchor,anchor||$new$
-- EXPECTED_EMPLOYEE_V1: a stale browser form cannot reset balances or another admin's edits.
-- Receipt replays return earlier, so a lost acknowledgement can still be recovered safely.
if c?'expectedEmployee'then
 if jsonb_typeof(c->'expectedEmployee')is distinct from'object'or(old-'userId')is distinct from((c->'expectedEmployee')-'id'-'userId')then raise exception 'STALE_EMPLOYEE';end if;
end if;
$new$);execute def;
 end if;
end$patch$;
