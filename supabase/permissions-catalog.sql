-- Read-only, complete authorization ledger. Never materializes or edits payroll.
create index if not exists approved_attendance_permissions on attend_private.requests(tenant_id,employee_id)where payload->>'status'='approved'and payload->>'kind'in('arrival','departure','remote');
create or replace function attend_private.permissions_catalog(t uuid,filter_status text,filter_kind text,branch uuid,search_name text,off integer)returns jsonb language plpgsql stable security definer set search_path=''as $$
declare r text:=attend_private.role_for(t);emp uuid;bid uuid;ops boolean:=false;today date;result jsonb;begin
if auth.uid()is null or r is null or r not in('owner','platform_owner','hr','manager','employee')then raise exception 'FORBIDDEN';end if;
if r<>'platform_owner'and not attend_private.is_live(t)then raise exception 'SUBSCRIPTION_BLOCKED';end if;
if filter_status is null or filter_status not in('all','current','upcoming','expired')or filter_kind is null or filter_kind not in('all','arrival','departure','remote','schedule')or off is null or off<0 or off>1000000 or off%50<>0 or search_name is null or length(search_name)>120 then raise exception 'INVALID_FILTER';end if;
select employee_id,branch_id into emp,bid from attend_private.viewer_members where tenant_id=t and user_id=auth.uid();
if r='manager'and to_regprocedure('attend_private.transition_operations(uuid)')is not null then execute 'select attend_private.transition_operations($1)'into ops using t;end if;
select(now()at time zone(payload->'policy'->>'timezone'))::date into today from attend_private.tenants where id=t;
with visible as materialized(
 select e.id,e.payload,b.payload->>'name'branch_name from attend_private.employees e left join attend_private.branches b on b.tenant_id=t and b.id=(e.payload->>'branchId')::uuid
 where e.tenant_id=t and(r in('owner','platform_owner','hr')or e.id=emp or r='manager'and(ops or e.payload->>'branchId'=bid::text))
 and(branch is null or e.payload->>'branchId'=branch::text)
 and strpos(translate(regexp_replace(lower(e.payload->>'name'),'[ًٌٍَُِّْٰـ]','','g'),'أإآىة','ااايه'),translate(regexp_replace(lower(trim(search_name)),'[ًٌٍَُِّْٰـ]','','g'),'أإآىة','ااايه'))>0
),windows as(
 select s.*,lead(effective_from)over(partition by employee_id order by effective_from)next_start from attend_private.employee_schedules s where s.tenant_id=t and s.employee_id in(select id from visible)
),ledger as(
 select 'request:'||q.id::text id,q.employee_id,q.payload->>'kind'kind,(q.payload->>'start')::date starts,
 case when q.payload?'legacyId'and q.payload->>'end'='2099-12-31'and coalesce(q.payload->>'legacyRevokedDay','')=''then null else(q.payload->>'end')::date end ends,
 coalesce(q.payload->'weekdays','[]'::jsonb)weekdays,case when q.payload->>'kind'='remote'then ''else lpad(((q.payload->>'minutes')::int/60)::text,2,'0')||':'||lpad(((q.payload->>'minutes')::int%60)::text,2,'0')end at_time,''end_time,coalesce(q.payload->>'reason','')reason,'request'source
 from attend_private.requests q where q.tenant_id=t and q.employee_id in(select id from visible)and q.payload->>'status'='approved'and q.payload->>'kind'in('arrival','departure','remote')
 union all
 select 'schedule:'||s.id::text,s.employee_id,'schedule',s.effective_from,least(s.effective_to,s.next_start-1),coalesce(s.payload->'weekdays','[]'::jsonb),s.payload->>'start',s.payload->>'end',coalesce(s.payload->>'label',''),'schedule'
 from windows s where s.payload->'inherit'='false'::jsonb
),classified as materialized(
 select l.*,v.payload->>'name'employee_name,coalesce((v.payload->>'active')::boolean,false)active,v.payload->>'branchId'branch_id,v.branch_name,
 case when starts>today then'upcoming'when ends<today then'expired'else'current'end status
 from ledger l join visible v on v.id=l.employee_id where(filter_kind='all'or l.kind=filter_kind)
),selected as(select *from classified where filter_status='all'or status=filter_status),page as(select *from selected order by starts desc,id limit 50 offset off)
select jsonb_build_object('today',today,'total',(select count(*)from selected),'counts',jsonb_build_object('all',(select count(*)from classified),'current',(select count(*)from classified where status='current'),'upcoming',(select count(*)from classified where status='upcoming'),'expired',(select count(*)from classified where status='expired')),
'items',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'employeeId',employee_id,'employeeName',employee_name,'employeeActive',active,'branchId',branch_id,'branchName',coalesce(branch_name,''),'kind',kind,'start',starts,'end',ends,'weekdays',weekdays,'time',at_time,'endTime',end_time,'reason',reason,'source',source,'status',status)order by starts desc,id),'[]')from page))into result;
return result;end$$;
revoke all on function attend_private.permissions_catalog(uuid,text,text,uuid,text,integer)from public,anon;
grant execute on function attend_private.permissions_catalog(uuid,text,text,uuid,text,integer)to authenticated;
create or replace function public.hodoory_permissions(p_tenant uuid,p_status text default'current',p_kind text default'all',p_branch uuid default null,p_search text default'',p_offset integer default 0)returns jsonb language sql stable security invoker set search_path=''as $$select attend_private.permissions_catalog(p_tenant,p_status,p_kind,p_branch,p_search,p_offset)$$;
revoke all on function public.hodoory_permissions(uuid,text,text,uuid,text,integer)from public,anon;
grant execute on function public.hodoory_permissions(uuid,text,text,uuid,text,integer)to authenticated;
-- User previews use exactly the same checked reader under the target's scope.
do $patch$declare def text;begin
select pg_get_functiondef('attend_private.preview_read(uuid,uuid,text,jsonb)'::regprocedure)into def;
def:=replace(def,'''attend_workspace'',''hodoory_employee_file''','''attend_workspace'',''hodoory_permissions'',''hodoory_employee_file''');execute def;
end$patch$;
notify pgrst,'reload schema';
