-- Lean operational reports. Financial/entitlement reports retain the canonical full reader.
create or replace function attend_private.ask_operational(t uuid,date_from date,date_to date,topic text,branch uuid,employee uuid)returns jsonb
language plpgsql security definer set search_path='' as $$
declare r text;c jsonb;es jsonb;bs jsonb;rs jsonb;qs jsonb;s jsonb;snapshots jsonb:='[]';mon date;
begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 r:=attend_private.role_for(t);if r is null or r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
 if not attend_private.is_live(t)and r<>'platform_owner'then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 if topic is null or topic not in('attendance','late','headcount')then raise exception 'INVALID_ASK_TOPIC';end if;
 if date_from is null or date_to is null or date_to<date_from or date_to-date_from>365 or date_from<'2000-01-01'::date or date_to>'2099-12-31'::date then raise exception 'INVALID_REPORT_RANGE';end if;
 if branch is not null and not exists(select from attend_private.branches b where b.tenant_id=t and b.id=branch)then raise exception 'BRANCH_NOT_FOUND';end if;
 if employee is not null and not exists(select from attend_private.employees e where e.tenant_id=t and e.id=employee and(branch is null or e.payload->>'branchId'=branch::text))then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 select payload||jsonb_build_object('id',id)into c from attend_private.tenants where id=t;
 select coalesce(jsonb_agg((e.payload-'salary'-'userId'-'email'-'leaveBalance'-'permissionBalance'-'requestException')||jsonb_build_object('id',e.id)order by e.id),'[]')into es from attend_private.employees e where e.tenant_id=t and(branch is null or e.payload->>'branchId'=branch::text)and(employee is null or e.id=employee);
 select coalesce(jsonb_agg(b.payload||jsonb_build_object('id',b.id)order by b.id),'[]')into bs from attend_private.branches b where b.tenant_id=t;
 if topic<>'headcount'then
  select coalesce(jsonb_agg(q.payload||jsonb_build_object('id',q.id,'employeeId',q.employee_id)order by q.created_at,q.id),'[]')into qs from attend_private.requests q where q.tenant_id=t and q.payload->>'start'<=date_to::text and q.payload->>'end'>=date_from::text and q.employee_id in(select(x->>'id')::uuid from jsonb_array_elements(es)x);
 end if;
 mon:=date_trunc('month',date_from)::date;
 while mon<=date_to loop
  if topic<>'headcount'then
   select coalesce(jsonb_agg(x.payload||jsonb_build_object('id',x.id,'employeeId',x.employee_id,'day',x.day)order by x.day,x.employee_id),'[]')into rs from attend_private.records x where x.tenant_id=t and x.day>=greatest(mon,date_from)and x.day<=least((mon+interval'1 month'-interval'1 day')::date,date_to)and x.employee_id in(select(z->>'id')::uuid from jsonb_array_elements(es)z);
  end if;
  s:=jsonb_build_object('company',c,'me',jsonb_build_object('id',auth.uid(),'role',r,'employeeId','','branchId','','name',''),'employees',es,'branches',bs,'records',coalesce(rs,'[]'),'requests',coalesce(qs,'[]'),'adjustments','[]'::jsonb,'closedMonths','[]'::jsonb,'tickets','[]'::jsonb,'audit','[]'::jsonb,'notices','[]'::jsonb);
  snapshots:=snapshots||jsonb_build_array(jsonb_build_object('month',to_char(mon,'YYYY-MM'),'state',s));mon:=(mon+interval'1 month')::date;
 end loop;
 return jsonb_build_object('from',date_from,'to',date_to,'generatedAt',now(),'snapshots',snapshots);
end$$;
revoke all on function attend_private.ask_operational(uuid,date,date,text,uuid,uuid)from public,anon,authenticated;
grant execute on function attend_private.ask_operational(uuid,date,date,text,uuid,uuid)to authenticated;
create or replace function public.hodoory_ask_operational(p_tenant uuid,p_from date,p_to date,p_topic text,p_branch uuid default null,p_employee uuid default null)returns jsonb language sql security invoker set search_path=''as $$select attend_private.ask_operational(p_tenant,p_from,p_to,p_topic,p_branch,p_employee)$$;
revoke all on function public.hodoory_ask_operational(uuid,date,date,text,uuid,uuid)from public,anon;
grant execute on function public.hodoory_ask_operational(uuid,date,date,text,uuid,uuid)to authenticated;
-- Explicit personal corrections only: no report cells or payroll amounts are stored here.
create table if not exists attend_private.ask_phrases(tenant_id uuid not null references attend_private.tenants(id)on delete cascade,user_id uuid not null references auth.users(id)on delete cascade,question text not null check(length(question)between 3 and 600),correction text not null check(length(correction)between 3 and 600),updated_at timestamptz not null default now(),primary key(tenant_id,user_id,question));
alter table attend_private.ask_phrases enable row level security;
revoke all on attend_private.ask_phrases from public,anon,authenticated;
create or replace function attend_private.ask_phrase(t uuid,action text,q text,corrected text)returns jsonb language plpgsql security definer set search_path=''as $$
declare r text;begin
 if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;
 r:=attend_private.role_for(t);if r is null or r not in('owner','hr','platform_owner')then raise exception 'FORBIDDEN';end if;
 if not attend_private.is_live(t)and r<>'platform_owner'then raise exception 'SUBSCRIPTION_BLOCKED';end if;
 if action='save'then
  if q is null or corrected is null or length(trim(q))not between 3 and 600 or length(trim(corrected))not between 3 and 600 then raise exception 'INVALID_ASK_PHRASE';end if;
  -- Serialize the bounded per-author collection without locking unrelated tenants.
  perform pg_advisory_xact_lock(hashtext(t::text),hashtext(auth.uid()::text));
  if(select count(*)from attend_private.ask_phrases where tenant_id=t and user_id=auth.uid())>=30 and not exists(select from attend_private.ask_phrases where tenant_id=t and user_id=auth.uid()and question=q)then raise exception 'ASK_PHRASE_LIMIT';end if;
  insert into attend_private.ask_phrases(tenant_id,user_id,question,correction)values(t,auth.uid(),q,corrected)on conflict(tenant_id,user_id,question)do update set correction=excluded.correction,updated_at=now();
 elsif action='delete'then delete from attend_private.ask_phrases where tenant_id=t and user_id=auth.uid()and question=q;
 elsif action is distinct from 'list'then raise exception 'INVALID_ASK_ACTION';end if;
 return(select coalesce(jsonb_agg(jsonb_build_object('question',question,'correction',correction)order by updated_at desc),'[]')from attend_private.ask_phrases where tenant_id=t and user_id=auth.uid());
end$$;
revoke all on function attend_private.ask_phrase(uuid,text,text,text)from public,anon,authenticated;
grant execute on function attend_private.ask_phrase(uuid,text,text,text)to authenticated;
create or replace function public.hodoory_ask_phrase(p_tenant uuid,p_action text default'list',p_question text default null,p_correction text default null)returns jsonb language sql security invoker set search_path=''as $$select attend_private.ask_phrase(p_tenant,p_action,p_question,p_correction)$$;
revoke all on function public.hodoory_ask_phrase(uuid,text,text,text)from public,anon;
grant execute on function public.hodoory_ask_phrase(uuid,text,text,text)to authenticated;
