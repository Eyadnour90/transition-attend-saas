-- Password resets like Dawami: e-mail recovery only for the owner and HR; every other
-- account gets a one-hour link that the owner or HR creates and sends themselves.

-- Company sign-in page: may this e-mail ask for a recovery e-mail here? Only active
-- owner/HR accounts of this company. Service role only (called by company-portal).
create or replace function public.hodoory_portal_recovery(p_tenant uuid, p_email text, p_rate_key text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
 if length(p_rate_key)<>64 then raise exception 'INVALID_RATE_KEY';end if;
 n:=attend_private.rate_hit('recovery:'||p_rate_key,interval '10 minutes');
 if n>10 then return jsonb_build_object('limited',true);end if;
 if not exists(select from attend_private.tenants where id=p_tenant) then return null;end if;
 return jsonb_build_object('staff',exists(
  select from attend_private.employees e
  join attend_private.members m on m.tenant_id=e.tenant_id and m.employee_id=e.id
  where e.tenant_id=p_tenant and lower(e.payload->>'email')=lower(trim(p_email))
   and coalesce((e.payload->>'active')::boolean,false) and m.role in('owner','hr')));
end$$;
revoke all on function public.hodoory_portal_recovery(uuid,text,text) from public,anon,authenticated;
grant execute on function public.hodoory_portal_recovery(uuid,text,text) to service_role;

-- Owner/HR: who gets the link. Called as the signed-in user by the reset-link function.
create or replace function public.hodoory_reset_authorize(p_tenant uuid, p_employee uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r text:=attend_private.role_for(p_tenant);e jsonb;target_role text;mail text;uid uuid;n integer;
begin
 if auth.uid() is null or r is null or r not in('owner','hr','platform_owner') or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 n:=attend_private.rate_hit('reset-link:'||auth.uid()::text,interval '1 hour');
 if n>30 then raise exception 'RATE_LIMITED';end if;
 select payload into e from attend_private.employees where tenant_id=p_tenant and id=p_employee;
 if e is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 if not coalesce((e->>'active')::boolean,false) then raise exception 'EMPLOYEE_INACTIVE';end if;
 select m.role,m.user_id into target_role,uid from attend_private.members m where m.tenant_id=p_tenant and m.employee_id=p_employee;
 if uid is null then raise exception 'NO_ACCOUNT';end if;
 if uid=auth.uid() then raise exception 'USE_OWN_RESET';end if;
 -- HR resets managers and employees only; the owner's and HR's own way is the recovery e-mail.
 if r='hr' and target_role in('owner','hr') then raise exception 'FORBIDDEN';end if;
 select lower(email) into mail from auth.users where id=uid;
 if mail is null or mail<>lower(e->>'email') then raise exception 'NO_ACCOUNT';end if;
 insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)
  values(p_tenant,auth.uid(),'password.link',null,jsonb_build_object('employeeId',p_employee));
 return jsonb_build_object('email',mail,'name',e->>'name',
  'slug',(select payload->>'slug' from attend_private.tenants where id=p_tenant));
end$$;
revoke all on function public.hodoory_reset_authorize(uuid,uuid) from public,anon;
grant execute on function public.hodoory_reset_authorize(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
