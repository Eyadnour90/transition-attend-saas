-- HR scope is independent of payroll, device and tenant administration.
create table attend_private.hr5_units(
 tenant uuid references attend_private.tenants(id), id uuid,kind text not null check(kind in ('department','team','job','level','cost')),name text not null,description text not null,parent uuid,
 primary key(tenant,id),foreign key(tenant,parent) references attend_private.hr5_units(tenant,id),unique(tenant,kind,name));
create table attend_private.hr5_people(
 tenant uuid,employee uuid,department uuid,team uuid,manager uuid,job uuid,level_id uuid,cost uuid,primary key(tenant,employee),
 foreign key(tenant,employee)references attend_private.employees(tenant_id,id),foreign key(tenant,manager)references attend_private.employees(tenant_id,id));
create table attend_private.hr5_rights(tenant uuid,employee uuid,unit uuid,scope text check(scope in('people','performance')),primary key(tenant,employee,unit,scope),
 foreign key(tenant,unit)references attend_private.hr5_units(tenant,id),foreign key(tenant,employee)references attend_private.employees(tenant_id,id));
create table attend_private.hr5_cases(
 tenant uuid, id uuid, employee uuid,kind text not null,title text not null,body text not null,starts date,until_date date,amount numeric(14,2),target numeric(14,2),branch uuid,
 status text default 'open',created_by uuid not null,created_at timestamptz default now(),decision text,decided_by uuid,decided_at timestamptz,signature jsonb,
 primary key(tenant,id),foreign key(tenant,employee) references attend_private.employees(tenant_id,id));
create index hr5_cases_employee on attend_private.hr5_cases(tenant,employee,kind);
create index hr5_due on attend_private.hr5_cases(until_date) where status='open' or (kind='contract' and status='done');
create table attend_private.hr5_reviews(tenant uuid,case_id uuid,reviewer uuid,kind text,score numeric check(score between 0 and 100),note text,at_time timestamptz default now(),primary key(tenant,case_id,reviewer),foreign key(tenant,case_id) references attend_private.hr5_cases(tenant,id));
create table attend_private.hr5_alerts(tenant uuid,case_id uuid,due date,milestone int,primary key(tenant,case_id,due,milestone));
create table attend_private.hr5_vacancies(tenant uuid references attend_private.tenants(id),id uuid,title text not null,description text not null,branch uuid,active boolean default true,created_at timestamptz default now(),primary key(tenant,id));
create table attend_private.hr5_candidates(
 tenant uuid,id uuid default gen_random_uuid(),vacancy uuid,name text not null,email text not null,resume text not null,cv bytea,stage text default 'received',category text,score int check(score between 0 and 100),notes text,interview timestamptz,offer text,employee uuid,created_at timestamptz default now(),revision int default 1,
 primary key(tenant,id),foreign key(tenant,vacancy)references attend_private.hr5_vacancies(tenant,id),unique(tenant,vacancy,email));
create table attend_private.hr5_events(tenant uuid,subject uuid,actor uuid,event text,details jsonb,created_at timestamptz default now());
create index hr5_events_key on attend_private.hr5_events(tenant,subject,created_at desc);
do $$declare n text;begin
 foreach n in array array['units','people','rights','cases','reviews','alerts','vacancies','candidates','events']loop
 execute format('alter table attend_private.hr5_%I enable row level security',n);
 execute format('revoke all on attend_private.hr5_%I from public,anon,authenticated',n);
 end loop;
end$$;

create function attend_private.hr5_scoped(t uuid,actor uuid,subject uuid,area text)returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from attend_private.hr5_people p join attend_private.hr5_rights g on g.tenant=p.tenant and g.unit in(p.department,p.team)
 where p.tenant=t and p.employee=subject and g.employee=actor and g.scope=area)
$$;
create function attend_private.hr5_alert()returns void language plpgsql security definer set search_path='' as $$
declare x record;
begin
 for x in select c.*,c.until_date-(now() at time zone coalesce(a.payload->'policy'->>'timezone','Africa/Cairo'))::date remaining
 from attend_private.hr5_cases c join attend_private.tenants a on a.id=c.tenant where c.kind in('contract','probation') and (c.status='open' or (c.kind='contract' and c.status='done')) and c.until_date<=current_date+31 and attend_private.is_live(c.tenant) loop
 if x.remaining>30 then continue;end if;
 insert into attend_private.hr5_alerts values(x.tenant,x.id,x.until_date,case when x.remaining<=0 then 0 when x.remaining<=7 then 7 else 30 end)on conflict do nothing;
 if found then
 insert into attend_private.notices(tenant_id,user_id,title,body)
 select x.tenant,user_id,case when x.kind='contract' then 'موعد انتهاء العقد' else 'نهاية فترة الاختبار' end,x.title||' · '||x.until_date::text
 from attend_private.members where tenant_id=x.tenant and (role='owner' or employee_id=x.employee);
 end if;end loop;
end$$;
do $$declare f text:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);a text:=$x$return jsonb_build_object('missingCreated'$x$;
begin if strpos(f,a)=0 then raise exception 'HR5_REMINDER_VERSION';end if;
 execute replace(f,a,'perform attend_private.hr5_alert();'||a);
end$$;
revoke all on function attend_private.hr5_alert(),attend_private.hr5_scoped(uuid,uuid,uuid,text) from public,anon,authenticated;

create function public.hodoory_careers(t uuid,job uuid default null,p jsonb default null)returns jsonb language plpgsql security definer set search_path='' as $$
declare company text;mail text:=lower(trim(p->>'email'));person text:=trim(p->>'name');cv bytea;begin
 if not coalesce(attend_private.is_live(t),false) then raise exception 'CLOSED';end if;
 select payload->>'name'into company from attend_private.tenants where id=t;
 if p is null then
 if not exists(select from attend_private.hr5_vacancies where tenant=t and active)then return '{"jobs":[]}';end if;
 return jsonb_build_object('company',company,'jobs',(select jsonb_agg(jsonb_build_object('id',id,'title',title,'description',description) order by created_at desc)from attend_private.hr5_vacancies where tenant=t and active));end if;
 if coalesce(length(person),0) not between 2 and 100 or coalesce(length(mail),0)>180 or coalesce(mail,'')!~'^[^ @]+@[^ @]+\.[^ @]+$' or coalesce(length(trim(p->>'resume')),0) not between 10 and 12000 or p->'consent' is distinct from 'true'::jsonb or octet_length(p::text)>1450000 then raise exception 'INVALID_APPLICATION';end if;
 perform 1 from attend_private.hr5_vacancies where tenant=t and id=job and active for update;
 if not found then raise exception 'CLOSED';end if;
 if exists(select from attend_private.hr5_candidates where tenant=t and vacancy=job and email=mail) then return '{"ok":true}';end if;
 if exists(select from attend_private.hr5_candidates where tenant=t and vacancy=job and created_at>now()-interval '1 hour' offset 59 limit 1)then raise exception 'TRY_LATER';end if;
 if p->>'pdf' is not null then cv:=decode(p->>'pdf','base64');if length(cv)>1048576 or substring(cv from 1 for 5)<>convert_to('%PDF-','UTF8') then raise exception 'INVALID_PDF';end if;end if;
 insert into attend_private.hr5_candidates(tenant,vacancy,name,email,resume,cv)values(t,job,person,mail,trim(p->>'resume'),cv);
 return '{"ok":true}';end$$;
revoke all on function public.hodoory_careers(uuid,uuid,jsonb) from public;
grant execute on function public.hodoory_careers(uuid,uuid,jsonb) to anon,authenticated;
create function public.hodoory_people(t uuid,op text default 'view',p jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();r text;boss boolean;admin boolean;me uuid;e uuid:=(p->>'employee')::uuid;i uuid:=coalesce((p->>'id')::uuid,gen_random_uuid());b uuid:=(p->>'branch')::uuid;
k text:=p->>'kind';title0 text:=trim(p->>'title');body0 text:=trim(coalesce(p->>'body',''));target0 jsonb;d uuid:=(p->>'department')::uuid;team0 uuid:=(p->>'team')::uuid;mgr uuid:=(p->>'manager')::uuid;
x attend_private.hr5_cases;candidate attend_private.hr5_candidates;vac attend_private.hr5_vacancies;f date:=(p->>'starts')::date;z date:=(p->>'until')::date;amount0 numeric:=(p->>'amount')::numeric;goal numeric:=(p->>'target')::numeric;state0 text:=p->>'status';result jsonb;area text;people_ok boolean;perf_ok boolean;score0 numeric:=(p->>'score')::numeric;
performance_types text[]:=array['kpi','monthly','quarterly','improve','training']; docs text[]:=array['contract','experience','letter','warning','clearance'];req text[]:=array['resign','transfer','change'];evaluation text[]:=array['kpi','monthly','quarterly'];
begin
 if u is null or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) or octet_length(p::text)>45000 then raise exception 'FORBIDDEN';end if;
 if op not in('view','cv','candidate')then perform 1 from attend_private.tenants where id=t for update;end if;
 r:=attend_private.role_for(t);if r is null or r='support'then raise exception 'FORBIDDEN';end if;
 boss:=r in ('owner','platform_owner');admin:=boss or (r='hr' and coalesce(attend_private.can_manage_employee_files(t),false));
 select employee_id into me from attend_private.members where tenant_id=t and user_id=u;
 if op='view'then
 select jsonb_build_object('admin',admin,'owner',boss,'me',me,
 'units',coalesce((select jsonb_agg(to_jsonb(a)-'tenant' order by name) from attend_private.hr5_units a where tenant=t and (admin or kind<>'cost')),'[]'),
 'staff',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.payload->>'name','title',a.payload->>'title',
 'org',case when admin then to_jsonb(o)-'tenant' else to_jsonb(o)-'tenant'-'cost' end,'people',admin or attend_private.hr5_scoped(t,me,a.id,'people'),
 'performance',admin or coalesce(o.manager=me,false) or attend_private.hr5_scoped(t,me,a.id,'performance')) order by a.payload->>'name')
 from attend_private.employees a left join attend_private.hr5_people o on o.tenant=t and o.employee=a.id
 where a.tenant_id=t and (a.payload->>'active'='true' or admin)),'[]'),
 'rights',case when boss then coalesce((select jsonb_agg(to_jsonb(g)-'tenant')from attend_private.hr5_rights g where tenant=t),'[]')else '[]'::jsonb end,
 'cases',coalesce((select jsonb_agg((to_jsonb(c)-'tenant'-'created_by'-'decided_by')||jsonb_build_object(
 'amount',case when admin or c.employee=me then c.amount end,'decision',case when admin or c.employee=me then c.decision end,'canScore',case when c.employee=me then 'self' when exists(select from attend_private.hr5_people h where h.tenant=t and h.employee=c.employee and h.manager=me)then 'manager'
 when exists(select from attend_private.hr5_cases y where y.tenant=t and y.kind='peer' and y.employee=me and y.body=c.id::text)then 'peer' end,
 'reviews',coalesce((select jsonb_agg(jsonb_build_object('kind',v.kind,'score',v.score,'note',v.note))from attend_private.hr5_reviews v where v.tenant=t and v.case_id=c.id and (admin or v.reviewer=me or c.status in ('done','awarded') and c.employee=me or exists(select from attend_private.hr5_people h where h.tenant=t and h.employee=c.employee and h.manager=me))),'[]'))
 order by c.created_at desc)from attend_private.hr5_cases c where c.tenant=t and c.kind<>'peer' and (admin or
 (c.employee=me and c.kind not in ('investigation','template')) or
 (c.kind=any(performance_types)and (attend_private.hr5_scoped(t,me,c.employee,'performance') or exists(select from attend_private.hr5_people h where h.tenant=t and h.employee=c.employee and h.manager=me) or exists(select from attend_private.hr5_cases y where y.tenant=t and y.kind='peer' and y.employee=me and y.body=c.id::text)))or
 (c.kind in('onboard','probation','transfer','change','clearance') and attend_private.hr5_scoped(t,me,c.employee,'people')))),'[]')) into result;
 if admin then
 result:=result||jsonb_build_object('jobs',coalesce((select jsonb_agg(to_jsonb(j)-'tenant' order by j.created_at desc)from attend_private.hr5_vacancies j where tenant=t),'[]'),
 'candidates',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'vacancy',a.vacancy,'name',a.name,'stage',a.stage,'category',a.category,'revision',a.revision,'pdf',a.cv is not null,'score',a.score,'interview',a.interview) order by a.created_at desc) from attend_private.hr5_candidates a where tenant=t),'[]'));
 end if;return result;end if;
 if length(body0)>10000 or length(title0)>160 or (amount0 is not null and amount0 not between 0 and 10000000) or (goal is not null and goal<=0)then raise exception 'INVALID_INPUT';end if;
 if b is not null and not exists(select from attend_private.branches where tenant_id=t and id=b)then raise exception 'INVALID_BRANCH';end if;
 if op in ('sign','decide','score','award','invite','archive') then
 select *into x from attend_private.hr5_cases where tenant=t and id=i for update;
 if not found then raise exception 'NOT_FOUND';end if;
 e:=x.employee;k:=x.kind;
 end if;
 if e is not null then select payload into target0 from attend_private.employees where tenant_id=t and id=e and payload->>'active'='true';if not found then raise exception 'EMPLOYEE_NOT_FOUND';end if;end if;
 people_ok:=admin or attend_private.hr5_scoped(t,me,e,'people');
 perf_ok:=admin or attend_private.hr5_scoped(t,me,e,'performance') or exists(select from attend_private.hr5_people h where h.tenant=t and h.employee=e and h.manager=me);
 if op='unit' and admin then
 if coalesce(title0,'')='' or (k='team' and not exists(select from attend_private.hr5_units where tenant=t and id=d and kind='department')) or (k='job' and body0='')then raise exception 'INVALID_UNIT';end if;
 insert into attend_private.hr5_units values(t,i,k,title0,body0,case when k='team'then d end)
 on conflict(tenant,id)do update set name=excluded.name,description=excluded.description;
 elsif op='assign' and admin and e is not null then
 if exists(select from (values(d,'department'),(team0,'team'),((p->>'job')::uuid,'job'),((p->>'level')::uuid,'level'),((p->>'cost')::uuid,'cost'))v(id0,typ)where id0 is not null and not exists(select from attend_private.hr5_units a where a.tenant=t and a.id=id0 and a.kind=typ and (typ<>'team' or a.parent=d)))then raise exception 'INVALID_UNIT';end if;
 if mgr is not null and (not exists(select from attend_private.employees where tenant_id=t and id=mgr and payload->>'active'='true')or exists(with recursive chain(j)as(select mgr union select h.manager from attend_private.hr5_people h join chain c on c.j=h.employee where h.tenant=t)select from chain where j=e))then raise exception 'MANAGER_CYCLE';end if;
 insert into attend_private.hr5_people values(t,e,d,team0,mgr,(p->>'job')::uuid,(p->>'level')::uuid,(p->>'cost')::uuid)
 on conflict(tenant,employee)do update set department=d,team=team0,manager=mgr,job=excluded.job,level_id=excluded.level_id,cost=excluded.cost;
 elsif op='scope' and boss and e is not null and exists(select from attend_private.hr5_units where tenant=t and id=d and kind in('department','team'))then
 if state0='grant' then insert into attend_private.hr5_rights values(t,e,d,k)on conflict do nothing;
 elsif state0='revoke'then delete from attend_private.hr5_rights where tenant=t and employee=e and unit=d and scope=k;else raise exception 'INVALID_SCOPE';end if;
 elsif op='create' then
 if e is null or k is null or coalesce(title0,'')='' or (z is not null and z<f) then raise exception 'INVALID_INPUT';end if;
 if not (admin or (k=any(req) and e is not distinct from me) or (perf_ok and k=any(performance_types) and e is distinct from me) or (people_ok and k in('onboard','probation','clearance')))then raise exception 'FORBIDDEN';end if;
 if k<>all(req||docs||performance_types||array['template','benefit','medical','probation','onboard','terminate','investigation'])then raise exception 'INVALID_KIND';end if;
 if k in('contract','probation','monthly','quarterly','kpi') and (f is null or z is null)then raise exception 'DATES_REQUIRED';end if;
 if k=any(evaluation)and coalesce(goal,0)<=0 then raise exception 'GOAL_REQUIRED';end if;
 if k='transfer' and b is null then raise exception 'INVALID_BRANCH';end if;
 if k=any(docs||array['template','investigation','terminate','resign']) and body0='' then raise exception 'BODY_REQUIRED';end if;
 insert into attend_private.hr5_cases(tenant,id,employee,kind,title,body,starts,until_date,amount,target,branch,created_by)
 values(t,i,e,k,title0,body0,f,z,case when admin then amount0 end,goal,b,u);
 if k=any(req) then insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,title0,'طلب جديد من الموظف' from attend_private.members where tenant_id=t and role='owner';
 elsif k not in ('template','investigation')then insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,title0,'شؤون الموظفين' from attend_private.members where tenant_id=t and employee_id=e;end if;
 if k in('contract','probation') then perform attend_private.hr5_alert();end if;
 elsif op='sign' and me=e and k=any(docs) and x.status='open' and x.signature is null and p->'confirm'='true'::jsonb then
 update attend_private.hr5_cases set signature=jsonb_build_object('by',u,'name',target0->>'name','at',now(),'sha256',encode(sha256(convert_to(jsonb_build_array(t,i,e,x.title,x.body,x.starts,x.until_date,x.amount)::text,'UTF8')),'hex'))where tenant=t and id=i;
 elsif op='decide' and x.status='open' and state0 in ('done','rejected')then
 if not(admin or (perf_ok and k=any(performance_types)) or (people_ok and k='onboard')) or (me=e and not boss) then raise exception 'FORBIDDEN';end if;
 if state0='done' then
 if k='clearance' and (x.signature is null or exists(select from attend_private.custody_assets where tenant_id=t and employee_id=e and status='assigned'))then raise exception 'CLEARANCE_BLOCKED';end if;
 if k='contract' and x.signature is null then raise exception 'SIGN_REQUIRED';end if;
 if k in('transfer','change')then
 if not boss or target0->>'role'<>'employee' then raise exception 'FORBIDDEN';end if;
 perform attend_private.command(t,gen_random_uuid(),target0||jsonb_build_object('type','employee.save','id',e,'title',case when k='change'then x.title else target0->>'title' end,'branchId',case when k='transfer'then x.branch::text else target0->>'branchId' end));
 if k='change' then update attend_private.hr5_people set job=null where tenant=t and employee=e;end if;
 if k='transfer' then delete from attend_private.hr5_rights where tenant=t and employee=e;
 delete from attend_private.clock_rules where tenant_id=t and employee_id=e;
 update attend_private.hr5_people set manager=null where tenant=t and manager=e;
 update attend_private.hr5_people set manager=null,department=null,team=null where tenant=t and employee=e;end if;
 end if;
 if k=any(evaluation)and not exists(select from attend_private.hr5_reviews where tenant=t and case_id=i and kind='manager' and reviewer=(select manager from attend_private.hr5_people where tenant=t and employee=e))then raise exception 'MANAGER_REQUIRED';end if;
 end if;
 update attend_private.hr5_cases set status=state0,decision=body0,decided_by=u,decided_at=now()where tenant=t and id=i;
 if k not in ('investigation','template')then insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,x.title,case when state0='done'then 'تم الاعتماد' else 'تم الرفض' end from attend_private.members where tenant_id=t and employee_id=e;end if;
 elsif op='archive' and boss and x.status='done' and k in('resign','terminate') and p->'confirm'='true'::jsonb then
 if not exists(select from attend_private.hr5_cases where tenant=t and employee=e and kind='clearance' and status='done' and signature is not null and created_at>=x.created_at) or exists(select from attend_private.custody_assets where tenant_id=t and employee_id=e and status='assigned')then raise exception 'CLEARANCE_BLOCKED';end if;
 perform attend_private.command(t,gen_random_uuid(),jsonb_build_object('type','employee.archive','employeeId',e,'expectedEmployee',target0,'reason',x.title));
 update attend_private.hr5_cases set status='archived' where tenant=t and id=i;
 delete from attend_private.hr5_rights where tenant=t and employee=e;
 update attend_private.hr5_people set manager=null where tenant=t and manager=e;
 elsif op='invite' and perf_ok and k=any(evaluation)and x.status='open' and mgr<>e and me is distinct from e then
 if not exists(select from attend_private.employees where tenant_id=t and id=mgr and payload->>'active'='true')then raise exception 'EMPLOYEE_NOT_FOUND';end if;
 insert into attend_private.hr5_cases(tenant,id,employee,kind,title,body,created_by)values(t,gen_random_uuid(),mgr,'peer',x.title,i::text,u);
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,user_id,x.title,'دعوة تقييم 360' from attend_private.members where tenant_id=t and employee_id=mgr;
 elsif op='score' and k=any(evaluation)and x.status='open' and score0 between 0 and 100 and me is not null then
 area:=case when me=e then 'self' when exists(select from attend_private.hr5_people where tenant=t and employee=e and manager=me)then 'manager'
 when exists(select from attend_private.hr5_cases where tenant=t and employee=me and kind='peer' and body=i::text)then 'peer'end;
 if area is null then raise exception 'FORBIDDEN';end if;
 insert into attend_private.hr5_reviews values(t,i,me,area,score0,body0,now())on conflict(tenant,case_id,reviewer)do update set score=score0,note=body0,kind=area,at_time=now();
 elsif op='award' and boss and k=any(evaluation)and x.status='done' and x.amount>0 and p->'confirm'='true'::jsonb then
 select score into score0 from attend_private.hr5_reviews where tenant=t and case_id=i and kind='manager' and reviewer=(select manager from attend_private.hr5_people where tenant=t and employee=e) order by at_time desc limit 1;
 amount0:=round(x.amount*score0/100,2);
 if coalesce(amount0,0)<=0 then raise exception 'INVALID_BONUS';end if;
 perform attend_private.command(t,gen_random_uuid(),jsonb_build_object('type','adjustment.add','kind','bonus','mode','cash','employeeId',e,'value',amount0,'month',to_char(x.until_date,'YYYY-MM'),'reason','KPI '||left(x.title,100)));
 update attend_private.hr5_cases set status='awarded',decision=amount0::text where tenant=t and id=i;
 elsif op='publish' and admin and b is not null and coalesce(title0,'')<>'' and body0<>'' then
 insert into attend_private.hr5_vacancies(tenant,id,title,description,branch)values(t,i,title0,body0,b);
 elsif op='vacancy' and admin then
 update attend_private.hr5_vacancies set active=(p->>'active')::boolean where tenant=t and id=i;
 if not found then raise exception 'NOT_FOUND';end if;
 elsif op in ('candidate','cv','stage','hire') and admin then
 select *into candidate from attend_private.hr5_candidates where tenant=t and id=i;
 if not found then raise exception 'NOT_FOUND';end if;
 if op='candidate'then return (to_jsonb(candidate)-'cv'-'tenant')||jsonb_build_object('history',coalesce((select jsonb_agg(jsonb_build_object('at',created_at,'details',details)order by created_at desc)from attend_private.hr5_events where tenant=t and subject=i),'[]'));end if;
 if op='cv'then return jsonb_build_object('pdf',encode(candidate.cv,'base64'));end if;
 if candidate.revision is distinct from (p->>'revision')::int or candidate.stage in('hired','rejected')then raise exception 'STALE_APPLICATION';end if;
 if op='hire'then
 if not boss or candidate.stage<>'accepted' or amount0 is null or p->'confirm' is distinct from 'true'::jsonb then raise exception 'FORBIDDEN';end if;
 select *into vac from attend_private.hr5_vacancies where tenant=t and id=candidate.vacancy;
 if exists(select from attend_private.employees where tenant_id=t and lower(payload->>'email')=candidate.email)then raise exception 'DUPLICATE_EMPLOYEE';end if;
 e:=gen_random_uuid();
 perform attend_private.command(t,gen_random_uuid(),jsonb_build_object('type','employee.save','id',e,'role','employee','name',candidate.name,'email',candidate.email,'title',left(vac.title,100),'branchId',vac.branch,'active',true,'salary',amount0,'leaveBalance',coalesce((p->>'leave')::numeric,0),'permissionBalance',coalesce((p->>'permissions')::numeric,0)));
 update attend_private.hr5_candidates set stage='hired',employee=e,revision=revision+1 where tenant=t and id=i;
 insert into attend_private.hr5_cases(tenant,id,employee,kind,title,body,created_by)values(t,gen_random_uuid(),e,'onboard','استقبال الموظف الجديد','استكمال بيانات التعيين وتسليم العُهد والتعريف بسياسات الشركة',u);
 else
 if state0 is null or not(state0='rejected' or state0=candidate.stage or (candidate.stage,state0)in(('received','screened'),('screened','interview'),('interview','evaluated'),('evaluated','offer'),('offer','accepted'))) then raise exception 'INVALID_STAGE';end if;
 if (state0='evaluated' and (score0 is null or body0='')) or (state0='interview' and p->>'interview' is null) or (state0='offer' and coalesce(trim(p->>'offer'),'')='') or (state0='accepted' and body0='')then raise exception 'DETAIL_REQUIRED';end if;
 update attend_private.hr5_candidates set stage=state0,category=left(p->>'category',80),notes=body0,score=coalesce(score0,score),interview=coalesce((p->>'interview')::timestamptz,interview),offer=case when state0='offer'then left(p->>'offer',10000)else offer end,revision=revision+1 where tenant=t and id=i;
 end if;
 else raise exception 'FORBIDDEN';end if;
 insert into attend_private.hr5_events values(t,i,u,op,jsonb_build_object('status',state0,'kind',k,'employee',e,'notes',case when op='stage' then body0 end,'score',score0),now());
 return jsonb_build_object('ok',true,'id',i,'employee',e);
end$$;
revoke all on function public.hodoory_people(uuid,text,jsonb)from public,anon;
grant execute on function public.hodoory_people(uuid,text,jsonb)to authenticated;
notify pgrst,'reload schema';
