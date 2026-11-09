-- Access JWTs remain cryptographically valid after Auth logout. Check the live session too.
create or replace function attend_private.session_is_current() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s
 where s.id=(select case when auth.jwt()->>'session_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then (auth.jwt()->>'session_id')::uuid end) and s.user_id=(select auth.uid())
 and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function attend_private.session_is_current() from public,anon;
grant execute on function attend_private.session_is_current() to authenticated,service_role;

create or replace function attend_private.platform_role()returns text
language sql stable security definer set search_path='' as $$
 select ps.role from attend_private.platform_staff ps join auth.users u on u.id=ps.user_id
 where ps.user_id=(select auth.uid())and ps.active and u.email_confirmed_at is not null
 and (select attend_private.session_is_current())
$$;
create or replace function attend_private.role_for(t uuid)returns text
language sql stable security definer set search_path='' as $$
 select coalesce((select attend_private.platform_role()where attend_private.platform_role()='platform_owner'),
 (select m.role from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id
 join auth.users u on u.id=m.user_id where m.tenant_id=t and m.user_id=(select auth.uid())and(e.payload->>'active')::boolean
 and u.email_confirmed_at is not null and lower(u.email)=lower(e.payload->>'email')
 and (select attend_private.session_is_current())))
$$;
-- Covers all REST RPCs, including onboarding and route discovery that precede membership.
-- Storage policies also call role_for/platform_role, independently of this REST-only hook.
create or replace function public.hodoory_check_session()returns void
language plpgsql security invoker set search_path='' as $$begin
 if auth.jwt()->>'role'='authenticated'then
  if not attend_private.session_is_current()then
   raise exception using errcode='42501',message='SESSION_REVOKED';
  end if;
 end if;
end$$;
revoke all on function public.hodoory_check_session()from public;
grant execute on function public.hodoory_check_session()to anon,authenticated,service_role;
-- Production PostgREST configuration; absent in the isolated local schema harness.
do $guard$begin
 if exists(select 1 from pg_roles where rolname='authenticator')then
  if exists(select 1 from pg_roles r cross join lateral unnest(r.rolconfig)c
   where r.rolname='authenticator'and c like 'pgrst.db_pre_request=%'
   and c<>'pgrst.db_pre_request=public.hodoory_check_session')then
   raise exception 'EXISTING_PRE_REQUEST_REQUIRES_REVIEW';
  end if;
  execute 'alter role authenticator set pgrst.db_pre_request=''public.hodoory_check_session''';
 end if;
end$guard$;
notify pgrst,'reload config';
notify pgrst,'reload schema';
