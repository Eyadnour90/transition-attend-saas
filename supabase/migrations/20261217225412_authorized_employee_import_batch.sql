-- One transaction, same authorization, audit, subscription and capacity checks as manual creation.
create or replace function public.hodoory_employee_import(p_tenant uuid,p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare r jsonb; n integer:=0;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'INVALID_BATCH';end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  n:=n+1;
  begin
   if not r ?& array['name','email','title','salary','branchId','leaveBalance','permissionBalance'] or jsonb_typeof(r->'salary') is distinct from 'number' or coalesce(r->>'name','')='' or coalesce(r->>'email','')='' or length(trim(coalesce(r->>'title',''))) not between 1 and 100 or coalesce(r->>'salary','') !~ '^[0-9]{1,8}([.][0-9]{1,2})?$' then raise exception 'INVALID_EMPLOYEE';end if;
   perform public.attend_command(p_tenant,gen_random_uuid(),jsonb_build_object(
    'type','employee.save','id',gen_random_uuid(),'role','employee','active',true,
    'name',trim(r->>'name'),'title',trim(r->>'title'),'email',lower(trim(r->>'email')),
    'salary',r->'salary','branchId',r->'branchId','leaveBalance',r->'leaveBalance','permissionBalance',r->'permissionBalance'));
  exception when unique_violation then raise exception 'IMPORT_ROW_%_DUPLICATE',n+1;
  when others then raise exception 'IMPORT_ROW_%_%',n+1,case when sqlerrm in ('FORBIDDEN','PLAN_LIMIT','INVALID_EMPLOYEE','BRANCH_NOT_FOUND','SUBSCRIPTION_BLOCKED') then sqlerrm else 'REJECTED' end;
  end;
 end loop;
 return n;
end$$;
revoke all on function public.hodoory_employee_import(uuid,jsonb) from public,anon;
grant execute on function public.hodoory_employee_import(uuid,jsonb) to authenticated;
