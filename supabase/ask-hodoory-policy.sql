-- Effective current policy read; no speculative reconstruction of historical entitlements.
create or replace function attend_private.ask_policy(t uuid,expected_day date,branch uuid,employee uuid)returns jsonb
language plpgsql stable security definer set search_path=''as $$
declare r text;c jsonb;p jsonb;today date;es jsonb;bs jsonb;policies jsonb;entitlements jsonb;s jsonb;
begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 r:=attend_private.role_for(t);if r is null or r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
 if not attend_private.is_live(t)and r<>'platform_owner'then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 select payload||jsonb_build_object('id',id)into c from attend_private.tenants where id=t;
 today:=(now()at time zone(c->'policy'->>'timezone'))::date;
 if expected_day is null or expected_day<>today then raise exception 'ASK_POLICY_CURRENT_ONLY';end if;
 if branch is not null and not exists(select from attend_private.branches b where b.tenant_id=t and b.id=branch)then raise exception 'BRANCH_NOT_FOUND';end if;
 if employee is not null and not exists(select from attend_private.employees e where e.tenant_id=t and e.id=employee and(branch is null or e.payload->>'branchId'=branch::text))then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 p:=coalesce(attend_private.policy_for(t,today),c->'policy');c:=jsonb_set(c,'{policy}',p);
 select coalesce(jsonb_agg((e.payload-'salary'-'email'-'userId'-'leaveBalance'-'permissionBalance')||jsonb_build_object('id',e.id)order by e.id),'[]')into es from attend_private.employees e where e.tenant_id=t and(branch is null or e.payload->>'branchId'=branch::text)and(employee is null or e.id=employee);
 select coalesce(jsonb_agg(b.payload||jsonb_build_object('id',b.id)),'[]')into bs from attend_private.branches b where b.tenant_id=t;
 select coalesce(jsonb_object_agg(x->>'id',attend_private.employee_policy(t,(x->>'id')::uuid,today)),'{}'),coalesce(jsonb_object_agg(x->>'id',attend_private.entitlement_policy(t,(x->>'id')::uuid,today)),'{}')into policies,entitlements from jsonb_array_elements(es)x;
 s:=jsonb_build_object('company',c,'me',jsonb_build_object('id',auth.uid(),'role',r,'employeeId','','branchId','','name',''),'employees',es,'branches',bs,'records','[]'::jsonb,'requests','[]'::jsonb,'adjustments','[]'::jsonb,'closedMonths','[]'::jsonb,'tickets','[]'::jsonb,'notices','[]'::jsonb,'audit','[]'::jsonb,'reportPolicyDay',today,'reportPolicies',policies,'reportEntitlementPolicies',entitlements);
 return jsonb_build_object('from',today,'to',today,'generatedAt',now(),'snapshots',jsonb_build_array(jsonb_build_object('month',to_char(today,'YYYY-MM'),'state',s)));
end$$;
revoke all on function attend_private.ask_policy(uuid,date,uuid,uuid)from public,anon,authenticated;
grant execute on function attend_private.ask_policy(uuid,date,uuid,uuid)to authenticated;
create or replace function public.hodoory_ask_policy(p_tenant uuid,p_day date,p_branch uuid default null,p_employee uuid default null)returns jsonb language sql stable security invoker set search_path=''as $$select attend_private.ask_policy(p_tenant,p_day,p_branch,p_employee)$$;
revoke all on function public.hodoory_ask_policy(uuid,date,uuid,uuid)from public,anon;
grant execute on function public.hodoory_ask_policy(uuid,date,uuid,uuid)to authenticated;
