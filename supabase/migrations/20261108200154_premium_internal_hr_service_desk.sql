-- Premium internal company HR desk. Independent from platform technical support.
create table attend_private.hr_service_tickets(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references attend_private.tenants(id),number integer not null,
 employee_id uuid not null,category text not null check(category in('salary_letter','experience_letter','bank_update','document_update','payroll_question','other')),
 subject text not null check(length(subject)between 1 and 150),status text not null default 'open'check(status in('open','in_progress','waiting_employee','closed')),
 awaiting text not null default 'staff'check(awaiting in('staff','employee','none')),assigned_to uuid,
 revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,id),unique(tenant_id,number),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id),
 foreign key(tenant_id,assigned_to)references attend_private.employees(tenant_id,id),check((status='closed')=(awaiting='none')));
create index hr_service_ticket_employee on attend_private.hr_service_tickets(tenant_id,employee_id,updated_at desc,id);
create index hr_service_ticket_queue on attend_private.hr_service_tickets(tenant_id,assigned_to,awaiting,updated_at desc,id);
create table attend_private.hr_service_messages(
 id bigint generated always as identity primary key,tenant_id uuid not null,ticket_id uuid not null,actor_id uuid not null,actor_name text not null,
 side text not null check(side in('employee','staff','system')),body text not null check(length(body)between 1 and 4000),created_at timestamptz not null default now(),
 foreign key(tenant_id,ticket_id)references attend_private.hr_service_tickets(tenant_id,id));
create index hr_service_message_thread on attend_private.hr_service_messages(tenant_id,ticket_id,id desc);
alter table attend_private.hr_service_tickets enable row level security;alter table attend_private.hr_service_messages enable row level security;
revoke all on attend_private.hr_service_tickets,attend_private.hr_service_messages from public,anon,authenticated;
revoke all on sequence attend_private.hr_service_messages_id_seq from public,anon,authenticated;
create function attend_private.hr_desk_guard(t uuid)returns text language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);begin
if auth.uid()is null or r is null or r='support'then raise exception 'FORBIDDEN';end if;
if(select payload->>'plan'from attend_private.tenants where id=t)is distinct from'premium'then raise exception 'PREMIUM_REQUIRED';end if;
if r<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;return r;end$$;
revoke all on function attend_private.hr_desk_guard(uuid)from public,anon,authenticated;
create function attend_private.hr_desk_manager(t uuid)returns boolean language sql stable security definer set search_path='' as $$
select auth.uid()is not null and coalesce(attend_private.role_for(t)in('owner','platform_owner')or(attend_private.role_for(t)='hr'and exists(select from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.tenant_id=t and m.user_id=auth.uid()and e.payload->'canManageHrDesk'='true'::jsonb and e.payload->'active'='true'::jsonb)),false)$$;
revoke all on function attend_private.hr_desk_manager(uuid)from public,anon,authenticated;
create function attend_private.hr_desk_visible(t uuid,employee uuid,assigned uuid,as_staff boolean default false)returns boolean language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);own uuid;begin
if auth.uid()is null or r is null or r='support'then return false;end if;
if r in('owner','platform_owner')then return true;end if;
select employee_id into own from attend_private.members where tenant_id=t and user_id=auth.uid();
return(not as_staff and employee=own)or(attend_private.hr_desk_manager(t)and employee<>own and(assigned is null or assigned=own));end$$;
revoke all on function attend_private.hr_desk_visible(uuid,uuid,uuid,boolean)from public,anon,authenticated;
create function attend_private.hr_desk_notify(t uuid,ticket uuid)returns void language plpgsql security definer set search_path='' as $$
declare q attend_private.hr_service_tickets;begin
select *into q from attend_private.hr_service_tickets where tenant_id=t and id=ticket;
insert into attend_private.notices(tenant_id,user_id,title,body)
select t,m.user_id,'مكتب HR / HR desk','#'||q.number||' · '||q.subject from attend_private.members m
join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id
join auth.users u on u.id=m.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(e.payload->>'email')
where m.tenant_id=t and m.user_id<>auth.uid()and e.payload->'active'='true'::jsonb and
(m.employee_id=q.employee_id or m.role='owner'or m.role='hr'and e.payload->'canManageHrDesk'='true'::jsonb and m.employee_id<>q.employee_id and(q.assigned_to is null or q.assigned_to=m.employee_id));
end$$;
revoke all on function attend_private.hr_desk_notify(uuid,uuid)from public,anon,authenticated;
create function attend_private.hr_desk_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.hr_desk_guard(t);own uuid;actor text;kind text:=c->>'type';q attend_private.hr_service_tickets;target uuid;body text;staff boolean;begin
select m.employee_id,e.payload->>'name'into own,actor from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id where m.tenant_id=t and m.user_id=auth.uid();actor:=coalesce(actor,'فريق حضوري / Hodoory team');
if kind='hrdesk.create'then
 if own is null then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 perform attend_private.require_json(c,array['category','subject','body'],array['string','string','string'],'INVALID_HR_SERVICE');
 if c->>'category'not in('salary_letter','experience_letter','bank_update','document_update','payroll_question','other')or length(trim(c->>'subject'))not between 1 and 150 or length(trim(c->>'body'))not between 1 and 4000 then raise exception 'INVALID_HR_SERVICE';end if;
 if(select count(*)from attend_private.hr_service_tickets where tenant_id=t and employee_id=own and status<>'closed')>=30 then raise exception 'HR_SERVICE_LIMIT';end if;
 insert into attend_private.hr_service_tickets(tenant_id,number,employee_id,category,subject)select t,coalesce(max(number),0)+1,own,c->>'category',trim(c->>'subject')from attend_private.hr_service_tickets where tenant_id=t returning *into q;
 insert into attend_private.hr_service_messages(tenant_id,ticket_id,actor_id,actor_name,side,body)values(t,q.id,auth.uid(),actor,'employee',trim(c->>'body'));
else
 perform attend_private.require_json(c,array['id'],array['string'],'INVALID_HR_SERVICE');
 select *into q from attend_private.hr_service_tickets where tenant_id=t and id=(c->>'id')::uuid for update;
 if not found or not attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to)then raise exception 'FORBIDDEN';end if;
 staff:=attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to,true);
 if kind='hrdesk.reply'then
  if q.status='closed'then raise exception 'HR_SERVICE_CLOSED';end if;
  perform attend_private.require_json(c,array['body'],array['string'],'INVALID_HR_SERVICE');body:=trim(c->>'body');if length(body)not between 1 and 4000 then raise exception 'INVALID_HR_SERVICE';end if;
  insert into attend_private.hr_service_messages(tenant_id,ticket_id,actor_id,actor_name,side,body)values(t,q.id,auth.uid(),actor,case when staff then'staff'else'employee'end,body);
  update attend_private.hr_service_tickets set status=case when staff then'waiting_employee'else'in_progress'end,awaiting=case when staff then'employee'else'staff'end,revision=revision+1,updated_at=now()where id=q.id;
 elsif kind in('hrdesk.status','hrdesk.assign')then
  if not staff then raise exception 'FORBIDDEN';end if;
  perform attend_private.require_json(c,array['revision','reason'],array['number','string'],'INVALID_HR_SERVICE');
  if(c->>'revision')::numeric<>q.revision then raise exception 'STALE_HR_SERVICE';end if;
  if length(trim(c->>'reason'))not between 1 and 1000 then raise exception 'REASON_REQUIRED';end if;
  if kind='hrdesk.assign'then
   if r not in('owner','platform_owner')then raise exception 'FORBIDDEN';end if;
   perform attend_private.require_json(c,array['assignedTo'],array['string'],'INVALID_HR_SERVICE');target:=nullif(c->>'assignedTo','')::uuid;
   if target is not null and(target=q.employee_id or not exists(select from attend_private.employees e join attend_private.members m on m.tenant_id=e.tenant_id and m.employee_id=e.id join auth.users u on u.id=m.user_id and u.email_confirmed_at is not null and lower(u.email)=lower(e.payload->>'email')where e.tenant_id=t and e.id=target and e.payload->'active'='true'::jsonb and m.role='hr'and e.payload->'canManageHrDesk'='true'::jsonb))then raise exception 'INVALID_HR_ASSIGNEE';end if;
   update attend_private.hr_service_tickets set assigned_to=target,revision=revision+1,updated_at=now()where id=q.id;
   body:='مسؤول المتابعة / Assignee: '||coalesce((select payload->>'name'from attend_private.employees where tenant_id=t and id=q.assigned_to),'غير مسند / Unassigned')||' → '||coalesce((select payload->>'name'from attend_private.employees where tenant_id=t and id=target),'غير مسند / Unassigned')||' · '||trim(c->>'reason');
  else
   perform attend_private.require_json(c,array['status'],array['string'],'INVALID_HR_SERVICE');
   if c->>'status'not in('open','in_progress','waiting_employee','closed')or c->>'status'=q.status then raise exception 'INVALID_HR_SERVICE';end if;
   update attend_private.hr_service_tickets set status=c->>'status',awaiting=case when c->>'status'='closed'then'none'when c->>'status'='waiting_employee'then'employee'else'staff'end,revision=revision+1,updated_at=now()where id=q.id;
   body:='تغيير الحالة / Status changed: '||case c->>'status'when'open'then'جديد / New'when'in_progress'then'قيد المتابعة / In progress'when'waiting_employee'then'بانتظار رد الموظف / Waiting for employee'else'مغلق / Closed'end||' · '||trim(c->>'reason');
  end if;
  insert into attend_private.hr_service_messages(tenant_id,ticket_id,actor_id,actor_name,side,body)values(t,q.id,auth.uid(),actor,'system',body);
 else raise exception 'UNKNOWN_COMMAND';end if;
end if;
perform attend_private.hr_desk_notify(t,q.id);return jsonb_build_object('ok',true,'id',q.id);
end$$;
revoke all on function attend_private.hr_desk_command(uuid,jsonb)from public,anon,authenticated;
create function attend_private.hr_desk_list(t uuid,scope text,filter_status text,off integer)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.hr_desk_guard(t);own uuid;begin
if scope is null or scope not in('mine','inbox')or filter_status is null or filter_status not in('all','open','in_progress','waiting_employee','closed')or off is null or off<0 or off>1000000 then raise exception 'INVALID_HR_SERVICE';end if;
if scope='inbox'and not attend_private.hr_desk_manager(t)then raise exception 'FORBIDDEN';end if;
select employee_id into own from attend_private.members where tenant_id=t and user_id=auth.uid();
return jsonb_build_object('total',(select count(*)from attend_private.hr_service_tickets q where q.tenant_id=t and(filter_status='all'or q.status=filter_status)and(case when scope='mine'then q.employee_id=own else attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to,true)end)),
'items',(select coalesce(jsonb_agg(to_jsonb(x)order by x.updated_at desc,x.id desc),'[]')from(select q.*,e.payload->>'name'as employee_name,a.payload->>'name'as assigned_name from attend_private.hr_service_tickets q join attend_private.employees e on e.tenant_id=t and e.id=q.employee_id left join attend_private.employees a on a.tenant_id=t and a.id=q.assigned_to where q.tenant_id=t and(filter_status='all'or q.status=filter_status)and(case when scope='mine'then q.employee_id=own else attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to,true)end)order by q.updated_at desc,q.id desc limit 25 offset off)x));end$$;
revoke all on function attend_private.hr_desk_list(uuid,text,text,integer)from public,anon;grant execute on function attend_private.hr_desk_list(uuid,text,text,integer)to authenticated;
create function public.hodoory_hr_desk(p_tenant uuid,p_scope text default'mine',p_status text default'all',p_offset integer default 0)returns jsonb language sql security invoker set search_path='' as $$select attend_private.hr_desk_list(p_tenant,p_scope,p_status,p_offset)$$;
revoke all on function public.hodoory_hr_desk(uuid,text,text,integer)from public,anon;grant execute on function public.hodoory_hr_desk(uuid,text,text,integer)to authenticated;
create function attend_private.hr_desk_thread(t uuid,ticket uuid,before_id bigint default null)returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.hr_desk_guard(t);q attend_private.hr_service_tickets;begin
select *into q from attend_private.hr_service_tickets where tenant_id=t and id=ticket;
if not found or not attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to)then raise exception 'FORBIDDEN';end if;
if before_id is not null and before_id<1 then raise exception 'INVALID_HR_SERVICE';end if;
return jsonb_build_object('ticket',to_jsonb(q)||jsonb_build_object('employee_name',(select payload->>'name'from attend_private.employees where tenant_id=t and id=q.employee_id),'assigned_name',(select payload->>'name'from attend_private.employees where tenant_id=t and id=q.assigned_to)),
'canManage',attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to,true),'canAssign',r in('owner','platform_owner'),
'messages',(select coalesce(jsonb_agg(to_jsonb(x)order by x.id::bigint),'[]')from(select id::text as id,actor_name,side,body,created_at from attend_private.hr_service_messages where tenant_id=t and ticket_id=ticket and(before_id is null or id<before_id)order by attend_private.hr_service_messages.id desc limit 50)x),
'hasOlder',(select count(*)>50 from attend_private.hr_service_messages where tenant_id=t and ticket_id=ticket and(before_id is null or id<before_id)));
end$$;
revoke all on function attend_private.hr_desk_thread(uuid,uuid,bigint)from public,anon;grant execute on function attend_private.hr_desk_thread(uuid,uuid,bigint)to authenticated;
create function public.hodoory_hr_thread(p_tenant uuid,p_ticket uuid,p_before bigint default null)returns jsonb language sql security invoker set search_path='' as $$select attend_private.hr_desk_thread(p_tenant,p_ticket,p_before)$$;
revoke all on function public.hodoory_hr_thread(uuid,uuid,bigint)from public,anon;grant execute on function public.hodoory_hr_thread(uuid,uuid,bigint)to authenticated;
create function attend_private.hr_desk_count(t uuid)returns integer language plpgsql stable security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);own uuid;staff boolean;begin
if auth.uid()is null or r is null or r='support'or(select payload->>'plan'from attend_private.tenants where id=t)is distinct from'premium'or r<>'platform_owner'and not attend_private.is_live(t)then return 0;end if;
select employee_id into own from attend_private.members where tenant_id=t and user_id=auth.uid();staff:=attend_private.hr_desk_manager(t);
return(select count(*)from attend_private.hr_service_tickets q where q.tenant_id=t and(q.awaiting='employee'and q.employee_id=own or q.awaiting='staff'and staff and attend_private.hr_desk_visible(t,q.employee_id,q.assigned_to,true)));end$$;
revoke all on function attend_private.hr_desk_count(uuid)from public,anon,authenticated;
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:=$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$;if position(anchor in def)=0 then raise exception 'HR_DESK_COMMAND_ANCHOR';end if;def:=replace(def,anchor,$n$elsif kind like 'hrdesk.%'then result:=attend_private.hr_desk_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$n$);
 anchor:=$f$val:=jsonb_build_object('canApproveRequests'$f$;if position(anchor in def)=0 then raise exception 'HR_DESK_GRANT_ANCHOR';end if;def:=replace(def,anchor,$n$if c?'canManageHrDesk'and jsonb_typeof(c->'canManageHrDesk')is distinct from'boolean'then raise exception 'INVALID_PERMISSION';end if;
if role='hr'and coalesce(c->'canManageHrDesk',old->'canManageHrDesk','false')is distinct from coalesce(old->'canManageHrDesk','false')then raise exception 'FORBIDDEN';end if;
if c->'canManageHrDesk'='true'::jsonb and(c->>'role'<>'hr'or tenant->>'plan'<>'premium')then raise exception 'INVALID_PERMISSION';end if;
val:=jsonb_build_object('canManageHrDesk',case when c->>'role'='hr'then coalesce(c->'canManageHrDesk',old->'canManageHrDesk','false')else'false'::jsonb end)||jsonb_build_object('canApproveRequests'$n$);execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);anchor:='return outjson;end';if position(anchor in def)=0 then raise exception 'HR_DESK_COUNT_ANCHOR';end if;def:=replace(def,anchor,$n$outjson:=outjson||jsonb_build_object('hrDeskPendingCount',attend_private.hr_desk_count(t));return outjson;end$n$);execute def;
 def:=pg_get_functiondef('attend_private.track_employee_history()'::regprocedure);anchor:=$f$'canApproveRequests']$f$;if position(anchor in def)=0 then raise exception 'HR_DESK_HISTORY_ANCHOR';end if;def:=replace(def,anchor,$n$'canApproveRequests','canManageHrDesk']$n$);execute def;
end$patch$;
