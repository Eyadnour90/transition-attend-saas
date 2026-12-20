create table attend_private.device_settings(t uuid primary key references attend_private.tenants on delete cascade,enabled boolean not null default false);
create table attend_private.device_binding(t uuid references attend_private.tenants on delete cascade,u uuid references auth.users on delete cascade,d uuid not null,k bytea not null,primary key(t,u));
create table attend_private.device_session(t uuid,u uuid,s uuid references auth.sessions on delete cascade,d uuid,nonce uuid,until_at timestamptz,primary key(t,u,s),foreign key(t,u) references attend_private.device_binding on delete cascade);
create table attend_private.device_request(id uuid primary key default gen_random_uuid(),t uuid references attend_private.tenants on delete cascade,u uuid references auth.users on delete cascade,d uuid not null,k bytea,note text,created timestamptz default now(),status text default 'pending');
create unique index device_wait on attend_private.device_request(t,u) where status='pending';
revoke all on attend_private.device_settings,attend_private.device_binding,attend_private.device_session,attend_private.device_request from public,anon,authenticated;
create function attend_private.trusted(co uuid,who uuid,job text) returns boolean language sql stable security definer set search_path='' as $$
 select job='owner' or not exists(select from attend_private.device_settings where t=co and enabled)
 or exists(select from attend_private.device_session join attend_private.device_binding using(t,u,d) where t=co and u=who and s::text=auth.jwt()->>'session_id')
$$;
revoke all on function attend_private.trusted(uuid,uuid,text) from public,anon,authenticated;
do $patch$
declare f text:=pg_get_functiondef('attend_private.role_for(uuid)'::regprocedure); a text:='and (select attend_private.session_is_current())';
begin
 if strpos(f,a)=0 then raise exception 'ROLE_CHANGED';end if;
 execute replace(f,a,a||' and attend_private.trusted(t,m.user_id,m.role)');
end $patch$;
create function public.hodoory_devices(co uuid,act text,p jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();sess uuid:=(auth.jwt()->>'session_id')::uuid;job text;enabled0 boolean;dev uuid;secret bytea;challenge uuid;row0 attend_private.device_request;
begin
 if who is null or sess is null or not attend_private.session_is_current() or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 select m.role into job from attend_private.members m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=co join auth.users a on a.id=who
 where m.tenant_id=co and m.user_id=who and e.payload->>'active'='true' and lower(e.payload->>'email')=lower(a.email) and a.email_confirmed_at is not null;
 if job is null then raise exception 'FORBIDDEN';end if;
 perform pg_advisory_xact_lock(hashtext('devices'),hashtext(co::text));
 enabled0:=exists(select from attend_private.device_settings where t=co and enabled);
 if act='status' then
  if not enabled0 or job='owner' then return '{"state":"open"}';end if;
  select d into dev from attend_private.device_binding where t=co and u=who;
  if dev is null then return '{"state":"first"}';end if;
  if dev::text is distinct from p->>'device' then
   return jsonb_build_object('state',coalesce((select status from attend_private.device_request where t=co and u=who and d::text=p->>'device' and status in('pending','rejected') and created>now()-interval '24 hours' order by created desc limit 1),'other'));
  end if;
  challenge:=gen_random_uuid();
  insert into attend_private.device_session values(co,who,sess,null,challenge,now()+interval '2 minutes') on conflict(t,u,s)do update set nonce=excluded.nonce,until_at=excluded.until_at;
  return jsonb_build_object('state','proof','nonce',challenge);
 elsif act in ('register','request') then
  if not enabled0 or job='owner' or coalesce(p->>'secret','')!~'^[a-f0-9]{64}$' then raise exception 'FORBIDDEN';end if;
  dev:=(p->>'device')::uuid;secret:=decode(p->>'secret','hex');
  if act='register' then
   insert into attend_private.device_binding values(co,who,dev,secret);
   insert into attend_private.device_session values(co,who,sess,dev,null,null);
   return '{"state":"open"}';
  end if;
  if length(trim(coalesce(p->>'reason',''))) not between 3 and 300 or not exists(select from attend_private.device_binding where t=co and u=who and d<>dev) then raise exception 'INVALID_REQUEST';end if;
  update attend_private.device_request set status='expired',k=null where t=co and u=who and status='pending' and created<=now()-interval '24 hours';
  insert into attend_private.device_request(t,u,d,k,note)values(co,who,dev,secret,trim(p->>'reason'));
  insert into attend_private.notices(tenant_id,user_id,title,body)select co,user_id,'طلب تغيير الجهاز / Device change','تحقق من هوية الموظف قبل الاعتماد' from attend_private.members where tenant_id=co and (role='owner' or role='hr' and job<>'hr') and user_id<>who;
  return '{"state":"pending"}';
 elsif act='verify' then
  select nonce into challenge from attend_private.device_session where t=co and u=who and s=sess and until_at>now();
  select k,d into secret,dev from attend_private.device_binding where t=co and u=who;
  update attend_private.device_session set nonce=null where t=co and u=who and s=sess;
  if challenge is null or secret is null or encode(extensions.hmac(convert_to(challenge::text,'utf8'),secret,'sha256'),'hex') is distinct from p->>'signature' then return '{"state":"other"}';end if;
  update attend_private.device_session set d=dev where t=co and u=who and s=sess;
  return '{"state":"open"}';
 end if;
 if job not in('owner','hr') or attend_private.role_for(co) is distinct from job then raise exception 'FORBIDDEN';end if;
 if act='policy' and job='owner' and jsonb_typeof(p->'enabled')='boolean' then
  enabled0:=(p->>'enabled')::boolean;
  insert into attend_private.device_settings values(co,enabled0) on conflict(t)do update set enabled=excluded.enabled;
  if not enabled0 then delete from attend_private.device_session where t=co;update attend_private.device_request set status='expired',k=null where t=co and status='pending';end if;
 elsif act in('approve','reject') and enabled0 then
  select * into row0 from attend_private.device_request where t=co and id=(p->>'id')::uuid and status='pending' and created>now()-interval '24 hours' for update;
  if not found or row0.u=who or not exists(select from attend_private.members where tenant_id=co and user_id=row0.u and (role in('employee','manager') or (job='owner' and role='hr'))) then raise exception 'FORBIDDEN';end if;
  if act='approve' then
   delete from attend_private.device_session where t=co and u=row0.u;
   update attend_private.device_binding set d=row0.d,k=row0.k where t=co and u=row0.u;
  end if;
  update attend_private.device_request set status=case when act='approve' then 'approved' else 'rejected' end,k=null where id=row0.id;
  insert into attend_private.notices(tenant_id,user_id,title,body)values(co,row0.u,'تغيير الجهاز / Device change',case when act='approve' then 'تم الاعتماد / Approved' else 'مرفوض / Rejected' end);
 elsif act<>'list' then raise exception 'FORBIDDEN';end if;
 if act<>'list' then insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(co,who,'device.'||act,jsonb_build_object('request',row0.id,'enabled',enabled0));end if;
 return jsonb_build_object('enabled',enabled0,'items',(select coalesce(jsonb_agg(jsonb_build_object('id',dr.id,'name',e.payload->>'name','reason',dr.note,'created',dr.created,'code',left(dr.d::text,8)) order by dr.created),'[]')
 from attend_private.device_request dr join attend_private.members m on m.tenant_id=co and m.user_id=dr.u join attend_private.employees e on e.id=m.employee_id and e.tenant_id=co
 where dr.t=co and dr.u<>who and dr.status='pending' and dr.created>now()-interval '24 hours' and (m.role in('employee','manager') or (job='owner' and m.role='hr'))));
end$$;
revoke all on function public.hodoory_devices(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_devices(uuid,text,jsonb) to authenticated;
alter table attend_private.device_settings enable row level security;
alter table attend_private.device_binding enable row level security;
alter table attend_private.device_session enable row level security;
alter table attend_private.device_request enable row level security;

create table attend_private.grants_chain(t uuid,e uuid,k text,issuer uuid,b uuid,job text,parent text,primary key(t,e,k),foreign key(t,e) references attend_private.employees(tenant_id,id) on delete cascade);
create table attend_private.flow_config(t uuid primary key references attend_private.tenants on delete cascade,enabled boolean not null);
revoke all on attend_private.grants_chain,attend_private.flow_config from public,anon,authenticated;
create function attend_private.is_reviewer(co uuid,emp uuid,kind0 text)returns boolean language sql stable security definer set search_path='' as $$
 with recursive chain as (
 select g.*,1 depth from attend_private.grants_chain g where t=co and e=emp and k=kind0
 union all select g.*,c.depth+1 from chain c join attend_private.grants_chain g on g.t=co and g.e=c.issuer and g.k=kind0 and g.job=c.parent where c.depth<3 and c.parent<>'owner'
 )
 select coalesce(bool_and(coalesce(e.payload->>'active'='true' and e.payload->>'role'=c.job and e.payload->>'branchId'=c.b::text and a.payload->>'active'='true' and a.payload->>'role'=c.parent and (c.parent<>'manager' or a.payload->>'branchId'=c.b::text),false)) and bool_or(c.parent='owner'),false)
 from chain c left join attend_private.employees e on e.tenant_id=co and e.id=c.e left join attend_private.employees a on a.tenant_id=co and a.id=c.issuer
$$;
revoke all on function attend_private.is_reviewer(uuid,uuid,text) from public,anon,authenticated;
create function attend_private.start_review()returns trigger language plpgsql security definer set search_path='' as $$
declare branch uuid; kind0 text:=new.payload->>'kind';stage text;begin
 if new.payload->>'status'<>'pending' or new.payload?'legacyId' or kind0 not in('arrival','departure','remote','mission') or not exists(select from attend_private.flow_config where t=new.tenant_id and enabled) then return new;end if;
 select (payload->>'branchId')::uuid into branch from attend_private.employees where tenant_id=new.tenant_id and id=new.employee_id and payload->>'role'='employee';
 if branch is null then return new;end if;
 select m.role into stage from attend_private.members m where m.tenant_id=new.tenant_id and m.branch_id=branch and m.employee_id<>new.employee_id and m.role in('employee','manager') and attend_private.is_reviewer(new.tenant_id,m.employee_id,kind0) order by m.role limit 1;
 if stage is null then raise exception 'REVIEWER_REQUIRED';end if;
 new.payload:=new.payload||jsonb_build_object('status','pending_branch','flowStage',stage);
 insert into attend_private.notices(tenant_id,user_id,title,body)select new.tenant_id,m.user_id,'طلب للمراجعة / Review needed',new.payload->>'start' from attend_private.members m where m.tenant_id=new.tenant_id and m.branch_id=branch and m.employee_id<>new.employee_id and m.role=stage and attend_private.is_reviewer(new.tenant_id,m.employee_id,kind0);
 return new;
end$$;
revoke all on function attend_private.start_review()from public,anon,authenticated;
create trigger route_staff before insert on attend_private.requests for each row execute function attend_private.start_review();
create function public.hodoory_reviews(co uuid,act text,p jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(co);me uuid;branch uuid;target attend_private.employees;q attend_private.requests;v text;opts text[]:=array['arrival','departure','remote','mission'];kind0 text;stage text;remark text;begin
 if r is null or r not in('owner','hr','manager','employee') or not attend_private.is_live(co) or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 select employee_id,branch_id into me,branch from attend_private.members where tenant_id=co and user_id=auth.uid();
 if me is null then raise exception 'FORBIDDEN';end if;
 if act<>'list' then perform 1 from attend_private.tenants where id=co for update;end if;
 if act='set' and r<>'employee' then
  select * into target from attend_private.employees where tenant_id=co and id=(p->>'employee')::uuid and payload->>'active'='true';
  v:=target.payload->>'role';
  if target.id is null or me=target.id or not ((r='owner' and v in('hr','manager')) or (r='hr' and v='manager') or (r='manager' and v='employee' and target.payload->>'branchId'=branch::text)) then raise exception 'FORBIDDEN';end if;
  if jsonb_typeof(p->'rights') is distinct from 'array' then raise exception 'INVALID_PERMISSION';end if;
  foreach kind0 in array opts loop
   if p->'rights'?kind0 then
    if r<>'owner' and (not attend_private.is_reviewer(co,me,kind0) or exists(select from attend_private.grants_chain where t=co and e=target.id and k=kind0 and issuer<>me)) then raise exception 'FORBIDDEN';end if;
    insert into attend_private.grants_chain values(co,target.id,kind0,me,(target.payload->>'branchId')::uuid,v,r)
     on conflict(t,e,k)do update set issuer=excluded.issuer,b=excluded.b,job=v,parent=r;
   else delete from attend_private.grants_chain where t=co and e=target.id and k=kind0 and (issuer=me or r='owner');end if;
  end loop;
 elsif act='policy' and r='owner' and jsonb_typeof(p->'enabled')='boolean' then
  if (p->>'enabled')::boolean then
   if exists(select from attend_private.employees where tenant_id=co and payload?'legacyId')then raise exception 'CUSTOM_ROUTE';end if;
   if exists(select from attend_private.employees e cross join unnest(opts) typ where e.tenant_id=co and e.payload->>'role'='employee' and e.payload->>'active'='true' and not exists(select from attend_private.members m where m.tenant_id=co and m.role='manager' and m.branch_id::text=e.payload->>'branchId' and attend_private.is_reviewer(co,m.employee_id,typ)))then raise exception 'REVIEWER_REQUIRED';end if;
  end if;
  insert into attend_private.flow_config values(co,(p->>'enabled')::boolean)on conflict(t)do update set enabled=excluded.enabled;
 elsif act in('pass','reject') then
  select * into q from attend_private.requests where tenant_id=co and id=(p->>'id')::uuid and payload->>'status'='pending_branch' and payload?'flowStage' for update;
  kind0:=q.payload->>'kind';remark:=trim(coalesce(p->>'reason',''));
  if q.id is null or q.employee_id=me or length(remark) not between 1 and 500 or not exists(select from attend_private.employees where tenant_id=co and id=q.employee_id and (r in('hr','owner') or payload->>'branchId'=branch::text)) or
   (r<>'owner' and (q.payload->>'flowStage' is distinct from r or not attend_private.is_reviewer(co,me,kind0))) then raise exception 'FORBIDDEN';end if;
  if r='owner' and exists(select from attend_private.flow_config where t=co and enabled)then raise exception 'FORBIDDEN';end if;
  perform attend_private.unlocked_range(co,(q.payload->>'start')::date,(q.payload->>'end')::date);
  if act='pass' and r<>'owner' then
   select m.role into stage from attend_private.members m where m.tenant_id=co and m.employee_id<>q.employee_id and
   ((r='employee' and m.role='manager' and m.branch_id=branch) or (r in('employee','manager') and m.role='hr'))and attend_private.is_reviewer(co,m.employee_id,kind0) order by m.role desc limit 1;
  end if;
  update attend_private.requests set payload=payload||jsonb_build_object('flowStage',coalesce(stage,'done'),'status',case when act='reject' then 'rejected' when stage is null then 'pending' else 'pending_branch'end,'decision',remark,'branchReviewer',(select payload->>'name' from attend_private.employees where tenant_id=co and id=me),'branchNote',remark) where id=q.id;
  insert into attend_private.notices(tenant_id,user_id,title,body)select co,m.user_id,'مراجعة الطلب / Request review',remark from attend_private.members m where m.tenant_id=co and (m.employee_id=q.employee_id or (act='pass' and (m.role='owner' and stage is null or (m.role=stage and (stage='hr' or m.branch_id=branch) and attend_private.is_reviewer(co,m.employee_id,kind0)))));
 elsif act<>'list' then raise exception 'FORBIDDEN';end if;
 if act<>'list' then insert into attend_private.audit(tenant_id,actor_id,event,after_value) values(co,auth.uid(),'workflow.'||act,p);end if;
 return jsonb_build_object('enabled',exists(select from attend_private.flow_config where t=co and enabled),
 'rights',(select coalesce(jsonb_agg(x),'[]')from unnest(opts)x where r='owner' or attend_private.is_reviewer(co,me,x)),
 'assigned',(select coalesce(jsonb_object_agg(id,rights),'{}') from(select e id,jsonb_agg(k)rights from attend_private.grants_chain where t=co and (issuer=me or r='owner')group by e)z),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',e.payload->>'name','kind',a.payload->>'kind','start',a.payload->>'start','end',a.payload->>'end','reason',a.payload->>'reason','note',a.payload->>'branchNote','minutes',a.payload->'minutes')order by a.created_at),'[]')
 from attend_private.requests a join attend_private.employees e on e.tenant_id=co and e.id=a.employee_id where a.tenant_id=co and a.employee_id<>me and a.payload->>'status'='pending_branch' and a.payload?'flowStage' and
 ((r='owner' and not exists(select from attend_private.flow_config where t=co and enabled)) or
 (a.payload->>'flowStage'=r and (r='hr' or e.payload->>'branchId'=branch::text) and attend_private.is_reviewer(co,me,a.payload->>'kind')))));
end$$;
revoke all on function public.hodoory_reviews(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_reviews(uuid,text,jsonb)to authenticated;
alter table attend_private.flow_config enable row level security;
alter table attend_private.grants_chain enable row level security;

do $patch$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);a text;start0 int;stop0 int;
begin
 a:=$x$then if kind='adjustment.add'and role='hr'$x$;
 if strpos(f,a)=0 then raise exception 'STAFF_AUTH_ANCHOR';end if;
 f:=replace(f,a,$x$then if role='hr' and kind in('company.save','policy.save','branch.save','regulations.save','attendance.manual','overtime.approve','month.close','month.reopen')
 and exists(select from attend_private.members mm join attend_private.employees ee on ee.tenant_id=t and ee.id=mm.employee_id where mm.tenant_id=t and mm.user_id=auth.uid() and ee.payload->'adminActions'?kind)
 then null;elsif kind='adjustment.add'and role='hr'$x$);
 start0:=strpos(f,$x$elsif kind in('attendance.manual','attendance.clock')then$x$);
 stop0:=strpos(substr(f,start0),$x$if role not in('owner','platform_owner')and not exists$x$);
 if start0=0 or stop0 not between 1 and 430 then raise exception 'ATTENDANCE_AUTH_ANCHOR';end if;
 f:=overlay(f placing $x$if kind='attendance.manual' and role='hr' and exists(select from attend_private.members where tenant_id=t and user_id=auth.uid() and employee_id=eid)then raise exception 'FORBIDDEN';end if; if not (kind='attendance.manual' and role='hr') and $x$ from start0+stop0-1 for 3);
 a:=$x$val:=jsonb_build_object('canManageHrDesk',$x$;
 if strpos(f,a)=0 then raise exception 'STAFF_ACTION_ANCHOR';end if;
 f:=replace(f,a,$x$if c?'adminActions' and (role not in('owner','platform_owner') or jsonb_typeof(c->'adminActions') is distinct from 'array' or exists(select from jsonb_array_elements_text(c->'adminActions') x where x is null or x not in('company.save','policy.save','branch.save','regulations.save','attendance.manual','overtime.approve','month.close','month.reopen')))then raise exception 'INVALID_PERMISSION';end if;
 val:=jsonb_build_object('adminActions',case when c->>'role'='hr' then coalesce(c->'adminActions',old->'adminActions','[]') else '[]'::jsonb end,'canManageHrDesk',$x$);
 a:=$x$elsif kind='notice.read'then update attend_private.notices set read_at=now()where user_id=auth.uid()and(tenant_id=t or tenant_id is null);$x$;
 if strpos(f,a)=0 then raise exception 'NOTICE_ANCHOR';end if;
 f:=replace(f,a,replace(a,'where user_id','where (not c?''id'' or id=(c->>''id'')::uuid)and user_id'));
 a:=$x$(emp->>'salary')::numeric,rr.payload->>'inTime'$x$;
 if strpos(f,a)=0 then raise exception 'ARRIVAL_ANCHOR';end if;
 f:=replace(f,a,$x$coalesce((rr.payload->>'calculationSalary')::numeric,(emp->>'salary')::numeric),rr.payload->>'inTime'$x$);
 a:=$x$'طلب جديد / New request',emp->>'name'from attend_private.viewer_members$x$;
 if strpos(f,a)=0 then raise exception 'NOTIFY_ANCHOR';end if;
 start0:=strpos(f,a);stop0:=strpos(substr(f,start0),';');
 f:=overlay(f placing $x$ and not exists(select from attend_private.requests where id=rid and tenant_id=t and payload?'flowStage')$x$ from start0+stop0-1 for 0);
 execute f;
end $patch$;
do $patch$
declare f text:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);a text;
begin
 a:=$x$cutoff:=attend_private.minute(pol->>'end')+case when pol->'overnight'='true'::jsonb then 1440 else 0 end;$x$;
 if strpos(f,a)=0 then raise exception 'REMINDER_ANCHOR';end if;
 f:=replace(f,a,$x$if localnow between dd::timestamp+(cutoff+16)*interval '1 minute' and dd::timestamp+(cutoff+45)*interval '1 minute'
 and not exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>'')
 and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='لم يُسجل الحضور / Missing check-in' and body like dd::text||'%')
 then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'لم يُسجل الحضور / Missing check-in',dd::text||' · راجع سجل اليوم / Check your attendance.');end if;
 $x$||a);
 a:=$x$end loop;end loop;
-- Renewal reminders$x$;
 if strpos(f,a)=0 then raise exception 'FOLLOWUP_ANCHOR';end if;
 f:=replace(f,a,$x$if localnow between dd::timestamp+(cutoff+16)*interval '1 minute' and dd::timestamp+(cutoff+45)*interval '1 minute'
 and exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>'' and coalesce(payload->>'outTime','')='')
 and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='لم يُسجل الانصراف / Missing check-out' and body like dd::text||'%')
 then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'لم يُسجل الانصراف / Missing check-out',dd::text||' · راجع سجل اليوم / Check your attendance.');end if;
 $x$||a);
 execute f;
end $patch$;
