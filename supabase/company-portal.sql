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

create function attend_private.employee_routes()returns jsonb language plpgsql security definer set search_path='' as $$
declare mail text;begin
select lower(email)into mail from auth.users where id=auth.uid()and email_confirmed_at is not null;
if mail is null then raise exception 'VERIFY_EMAIL_FIRST';end if;
return(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',t.payload->>'name')order by t.created_at),'[]')from attend_private.tenants t
where exists(select from attend_private.employees e where e.tenant_id=t.id and lower(e.payload->>'email')=mail and coalesce((e.payload->>'active')::boolean,false)));
end$$;
create function public.hodoory_employee_routes()returns jsonb language sql security invoker set search_path='' as $$select attend_private.employee_routes()$$;
revoke all on function attend_private.employee_routes(),public.hodoory_employee_routes()from public,anon;
grant execute on function attend_private.employee_routes(),public.hodoory_employee_routes()to authenticated;

create function attend_private.employee_claim(t uuid,display_name text default null)returns uuid language plpgsql security definer set search_path='' as $$
declare mail text;emp attend_private.employees;uid uuid:=auth.uid();r text;bid uuid;begin
select lower(email)into mail from auth.users where id=uid and email_confirmed_at is not null;
if mail is null then raise exception 'VERIFY_EMAIL_FIRST';end if;
perform pg_advisory_xact_lock(hashtext(t::text),hashtext(uid::text));
select *into emp from attend_private.employees where tenant_id=t and lower(payload->>'email')=mail for update;
if not found or not coalesce((emp.payload->>'active')::boolean,false)then raise exception 'EMPLOYEE_NOT_ALLOWED';end if;
r:=emp.payload->>'role';bid:=(emp.payload->>'branchId')::uuid;
if r not in('owner','manager','employee')or not exists(select from attend_private.branches where id=bid and tenant_id=t)then raise exception 'INVALID_EMPLOYEE';end if;
if exists(select from attend_private.members where tenant_id=t and user_id=uid and employee_id is distinct from emp.id)or exists(select from attend_private.members where tenant_id=t and employee_id=emp.id and user_id<>uid)then raise exception 'EMAIL_ALREADY_LINKED';end if;
insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)values(t,uid,emp.id,r,bid)
on conflict(tenant_id,user_id)do update set role=excluded.role,branch_id=excluded.branch_id;
if nullif(emp.payload->>'userId','')is null then
if display_name is not null and length(trim(display_name))not between 1 and 100 then raise exception 'INVALID_NAME';end if;
update attend_private.employees set payload=payload||jsonb_build_object('userId',uid)||case when display_name is not null and r<>'owner'then jsonb_build_object('name',trim(display_name))else '{}'::jsonb end where id=emp.id;
insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,uid,'employee.activate',jsonb_build_object('employeeId',emp.id,'role',r));
end if;
return t;
end$$;
create function public.hodoory_employee_claim(p_tenant uuid,p_name text default null)returns uuid language sql security invoker set search_path='' as $$select attend_private.employee_claim(p_tenant,p_name)$$;
revoke all on function attend_private.employee_claim(uuid,text),public.hodoory_employee_claim(uuid,text)from public,anon;
grant execute on function attend_private.employee_claim(uuid,text),public.hodoory_employee_claim(uuid,text)to authenticated;
