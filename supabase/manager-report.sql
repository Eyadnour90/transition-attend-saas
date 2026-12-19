-- Independent owner-only grant, applied atomically with employee.save and its receipt.
create table attend_private.manager_readers(tenant uuid,employee uuid,granted_by uuid not null,granted_at timestamptz default now(),primary key(tenant,employee),foreign key(tenant,employee) references attend_private.employees(tenant_id,id) on delete cascade);
create table attend_private.manager_days(tenant uuid references attend_private.tenants(id) on delete cascade,day date,summary text not null,primary key(tenant,day));
alter table attend_private.manager_readers enable row level security;
alter table attend_private.manager_days enable row level security;
revoke all on attend_private.manager_days,attend_private.manager_readers from public,anon,authenticated;

create function attend_private.manager_grant()returns trigger language plpgsql security definer set search_path='' as $$
declare t uuid:=new.tenant_id; p jsonb:=new.payload; e uuid;
begin
 if tg_table_name='employees' then
 if p->>'role' is distinct from 'hr' or p->>'active' is distinct from 'true' or lower(p->>'email') is distinct from lower(old.payload->>'email') then
 delete from attend_private.manager_readers where tenant=t and employee=new.id;
 end if;return new;
 end if;
 if p->>'type'='employee.save' and p?'managerAccess' then
 if new.actor_id is distinct from auth.uid() or attend_private.role_for(t) is distinct from 'owner' or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 e:=(p->>'id')::uuid;
 if p->>'managerAccess'='confirm_read_only' then
 if not exists(select from attend_private.employees where tenant_id=t and id=e and payload->>'role'='hr' and payload->>'active'='true')then raise exception 'FORBIDDEN';end if;
 insert into attend_private.manager_readers(tenant,employee,granted_by)values(t,e,new.actor_id)on conflict do nothing;
 elsif p->>'managerAccess'='revoke' then delete from attend_private.manager_readers where tenant=t and employee=e;
 else raise exception 'FORBIDDEN';end if;
 end if;return new;
end$$;
create trigger manager_access_saved after insert on attend_private.receipts for each row execute function attend_private.manager_grant();
create trigger manager_access_reset after update of payload on attend_private.employees for each row execute function attend_private.manager_grant();

-- Only derived events, no photos, free text, salaries, contact details or banking fields.
create function attend_private.manager_events(t uuid,d date,span_days integer)returns table(person uuid,day0 date,metric int)language sql stable security definer set search_path='' as $$
with rec as (
 select employee_id e,day dy,payload p,coalesce(payload->>'inTime','')<>'' punched,
 coalesce(payload->>'missionStatus','')='full' mission,
 coalesce((payload->>'lateMinutes')::numeric,0) mins
 from attend_private.records where tenant_id=t and day>=d-span_days and day<d
), hits as (
 select e,dy,p,mins,punched,mission, punched and mins>coalesce((p#>>'{policy,grace}')::numeric,0) late,
 not punched and not mission and not exists(select from attend_private.requests q where q.tenant_id=t and q.employee_id=e and q.payload->>'kind'='leave' and q.payload->>'status'='approved' and dy::text between q.payload->>'start' and q.payload->>'end' and (coalesce(q.payload->'weekdays','[]')='[]' or q.payload->'weekdays' @> jsonb_build_array(extract(dow from dy)::int))) absent
 from rec
)
select e,dy,k::int from hits cross join lateral unnest(array[
 punched,late,absent,punched and coalesce(p->>'outTime','')='',late and mins>=30,
 late and mins>=60,punched and (p->>'early'='true' or (p->>'earlyMinutes')::numeric>0),
 punched and p->>'source'='manual',punched and p->>'source'='photo',
 p->>'reviewTravel'='true',mission,p->>'missionStatus'='partial',
 (p->>'overtime')::numeric>0 and p->>'overtimeApproved'='true',
 (p->>'overtime')::numeric>0 and coalesce(p->>'overtimeApproved','false')='false'
 ]) with ordinality a(ok,k) where ok
union all
select q.employee_id,(q.created_at at time zone coalesce(c.payload#>>'{policy,timezone}','Africa/Cairo'))::date,14+array_position(array['arrival','departure','leave','remote','mission','correction'],q.payload->>'kind')
from attend_private.requests q join attend_private.tenants c on c.id=q.tenant_id where q.tenant_id=t and (q.created_at at time zone coalesce(c.payload#>>'{policy,timezone}','Africa/Cairo'))::date between d-span_days and d-1 and q.payload->>'kind' in ('arrival','departure','leave','remote','mission','correction')
$$;
create index manager_request_recent on attend_private.requests(tenant_id,created_at);

create function attend_private.manager_digest(t uuid,d date)returns text language sql stable security definer set search_path='' as $$
with events as materialized(select * from attend_private.manager_events(t,d,14)),
summary as (select count(*)filter(where day0=d-1 and metric=2) late,count(*)filter(where day0=d-1 and metric=3) absent,
 count(*)filter(where day0=d-1 and metric=4) unfinished,
 round(100.0*count(*)filter(where day0>=d-7 and metric=2)/nullif(count(*)filter(where day0>=d-7 and metric=1),0),1) rate,
 round(100.0*count(*)filter(where day0<d-7 and metric=2)/nullif(count(*)filter(where day0<d-7 and metric=1),0),1) prev from events)
select format('أمس %s · تأخير %s، غياب مسجل %s، خروج ناقص %s. متكرر ٣ أيام فأكثر خلال أسبوع %s. نسبة التأخير %s مقابل %s. طلبات معلقة %s. عقود تنتهي خلال ١٥ يومًا %s. نهاية اختبار خلال ١٥ يومًا %s. أعلى فرع في عدد التأخيرات الأسبوعية %s. عهد مع غير النشطين %s. افتح المدير الذكي للتفاصيل.',
 d-1,late,absent,unfinished,(select count(*)from(select person from events where metric=2 and day0>=d-7 group by person having count(*)>=3)a),
 coalesce(rate::text||'%','—'),coalesce(prev::text||'%','—'),
 (select count(*)from attend_private.requests where tenant_id=t and payload->>'status' in('pending','pending_branch')),
 (select count(*)from attend_private.hr5_cases where tenant=t and kind='contract' and status in('open','done') and until_date between d and d+15),
 (select count(*)from attend_private.hr5_cases where tenant=t and kind='probation' and status='open' and until_date between d and d+15),
 coalesce((select b.payload->>'name' from events x join attend_private.employees e on e.tenant_id=t and e.id=x.person join attend_private.branches b on b.tenant_id=t and b.id::text=e.payload->>'branchId' where metric=2 and day0>=d-7 group by b.id order by count(*) desc,b.id limit 1),'—'),
 (select count(*)from attend_private.custody_assets a join attend_private.employees e on e.id=a.employee_id and e.tenant_id=t where a.tenant_id=t and a.status='assigned' and e.payload->>'active'='false'))from summary
$$;
create function attend_private.manager_daily(at_time timestamptz default now())returns void language plpgsql security definer set search_path='' as $$
declare co record;msg text;
begin
 for co in select id,local_time::date dy from attend_private.tenants cross join lateral(select at_time at time zone coalesce(payload#>>'{policy,timezone}','Africa/Cairo') local_time)z where extract(hour from local_time)>=9 and attend_private.is_live(id) and not exists(select from attend_private.manager_days where tenant=id and day=local_time::date)loop
 begin
 msg:=attend_private.manager_digest(co.id,co.dy);
 insert into attend_private.manager_days values(co.id,co.dy,msg)on conflict do nothing;
 if found then
 insert into attend_private.notices(tenant_id,user_id,title,body)
 select co.id,m.user_id,'المدير الذكي · تقرير الصباح',msg from attend_private.members m where m.tenant_id=co.id and m.role='owner';
 end if;
 exception when others then raise warning 'manager report failure %',sqlstate;
 end;
 end loop;
end$$;
revoke all on function attend_private.manager_grant(),attend_private.manager_events(uuid,date,integer),attend_private.manager_digest(uuid,date),attend_private.manager_daily(timestamptz)from public,anon,authenticated;
do $$declare f text:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);a text:='perform attend_private.hr5_alert();';
begin if strpos(f,a)=0 then raise exception 'MANAGER_VERSION';end if;
 execute replace(f,a,a||'perform attend_private.manager_daily();');end$$;

create function public.hodoory_manager(t uuid,report boolean default false)returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(t); d date;ok boolean;res jsonb;
begin
 if auth.uid() is null or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) or r is null or r not in ('owner','hr') then raise exception 'FORBIDDEN';end if;
 ok:=r='owner' or exists(select from attend_private.members m join attend_private.manager_readers g on g.tenant=m.tenant_id and g.employee=m.employee_id join attend_private.employees e on e.tenant_id=g.tenant and e.id=g.employee where g.tenant=t and m.user_id=auth.uid() and m.role='hr' and e.payload->>'role'='hr' and e.payload->>'active'='true');
 if not report then return jsonb_build_object('allowed',ok,'readers',case when r='owner' then coalesce((select jsonb_agg(employee)from attend_private.manager_readers where tenant=t),'[]')else '[]'::jsonb end);end if;
 if not ok then raise exception 'FORBIDDEN';end if;
 select (now() at time zone coalesce(payload#>>'{policy,timezone}','Africa/Cairo'))::date into d from attend_private.tenants where id=t;
 select jsonb_build_object('date',d,'summary',attend_private.manager_digest(t,d),
 'days',coalesce((select jsonb_agg(a order by day desc) from(select day,summary from attend_private.manager_days where tenant=t order by day desc limit 30)a),'[]'),
 'staff',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.payload->>'name','branch',b.payload->>'name','branchId',b.id,'active',e.payload->>'active'='true','role',e.payload->>'role','title',e.payload->>'title','department',p.department,'team',p.team,'manager',p.manager,'cost',p.cost,'level',p.level_id,'job',p.job))
 from attend_private.employees e left join attend_private.branches b on b.tenant_id=t and b.id::text=e.payload->>'branchId'
 left join attend_private.hr5_people p on p.tenant=t and p.employee=e.id where e.tenant_id=t),'[]'),
 'events',coalesce((select jsonb_agg(jsonb_build_array(person,d-day0,metric,n))from(select person,day0,metric,count(*)n from attend_private.manager_events(t,d,56)group by 1,2,3)a),'[]'),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('employee',employee,'kind',kind,'status',status,'due',until_date-d,'signed',signature is not null))from attend_private.hr5_cases where tenant=t and kind not in('investigation','medical','warning','peer','template','benefit')and status in('open','done')),'[]'),
 'queue',coalesce((select jsonb_agg(jsonb_build_object('employee',employee_id,'kind',payload->>'kind','stage',payload->>'status','age',floor(extract(epoch from now()-created_at)/86400),'start',(payload->>'start')::date-d))from attend_private.requests where tenant_id=t and payload->>'status' in('pending','pending_branch')),'[]'),
 'assets',coalesce((select jsonb_agg(jsonb_build_object('employee',employee_id,'status',status,'condition',condition,'code',code))from attend_private.custody_assets where tenant_id=t),'[]'),
 'jobs',coalesce((select jsonb_agg(jsonb_build_object('title',j.title,'age',d-j.created_at::date,'count',(select count(*)from attend_private.hr5_candidates c where c.tenant=t and c.vacancy=j.id)))from attend_private.hr5_vacancies j where j.tenant=t and j.active),'[]'),
 'pipeline',coalesce((select jsonb_agg(jsonb_build_object('title',j.title,'stage',c.stage,'age',d-c.created_at::date,'missed',c.interview<now()))from attend_private.hr5_candidates c join attend_private.hr5_vacancies j on c.tenant=t and j.tenant=t and c.vacancy=j.id where c.stage not in ('rejected','hired')),'[]'))into res;
 return res;
end$$;
revoke all on function public.hodoory_manager(uuid,boolean)from public,anon;
grant execute on function public.hodoory_manager(uuid,boolean)to authenticated;
notify pgrst,'reload schema';
