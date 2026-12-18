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
