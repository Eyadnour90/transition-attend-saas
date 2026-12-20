-- Internal Transition only. Ordinary tenants keep the original approval route.
create or replace function attend_private.transition_reviewer(t uuid,b uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select m.user_id from attend_private.members m
 join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id
 join attend_private.branches br on br.id=m.branch_id and br.tenant_id=m.tenant_id
 join attend_private.internal_companies i on i.tenant_id=m.tenant_id
 where m.tenant_id=t and m.branch_id=b and m.role='manager' and e.payload->>'legacyRole'='branch_manager'
 and e.payload->>'branchId'=b::text and e.payload->>'active'='true'
 and e.payload->>'legacyId'=case br.payload->>'legacyCode'
 when '41' then '14f0a6d0-5495-4202-8092-89822a7882b4' when '52' then 'd33127dc-7839-438a-9123-235f1b013c58' end
$$;
revoke all on function attend_private.transition_reviewer(uuid,uuid) from public,anon,authenticated;

create or replace function attend_private.transition_review(t uuid,off integer,rid uuid,endorse boolean,note text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid; manager_name text; q attend_private.requests%rowtype; result jsonb; syncing boolean;
begin
 if auth.uid() is null or attend_private.role_for(t) is distinct from 'manager' or not attend_private.is_live(t) then raise exception 'FORBIDDEN';end if;
 select m.branch_id,e.payload->>'name' into b,manager_name from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.user_id=auth.uid() and m.tenant_id=t;
 if b is null or attend_private.transition_reviewer(t,b) is distinct from auth.uid() then raise exception 'FORBIDDEN';end if;
 syncing:=exists(select from attend_private.worker_config where key='transition-sync' and payload->>'enabled'='true');
 if rid is null then
  if off is null or off<0 or off>100000 then raise exception 'INVALID_PAGE';end if;
  with scoped as (
   select r.id,r.created_at,r.payload||jsonb_build_object('employeeName',e.payload->>'name','branchName',br.payload->>'name','employeeId',r.employee_id,'id',r.id,'createdAt',r.created_at) item
   from attend_private.requests r join attend_private.employees e on e.id=r.employee_id and e.tenant_id=r.tenant_id
   join attend_private.branches br on br.tenant_id=t and br.id=b
   where r.tenant_id=t and e.payload->>'branchId'=b::text and e.payload->>'active'='true'
   and r.payload->>'status'='pending_branch' and not(syncing and r.payload?'legacyId'))
  select jsonb_build_object('total',(select count(*) from scoped),'items',coalesce((select jsonb_agg(x.item order by x.created_at,x.id) from(select * from scoped order by created_at,id limit 50 offset off)x),'[]'::jsonb)) into result;
  return result;
 end if;
 if endorse is null or length(trim(coalesce(note,'')))>1000 or (not endorse and trim(coalesce(note,''))='') then raise exception 'REASON_REQUIRED';end if;
 perform 1 from attend_private.tenants where id=t for update;
 if attend_private.transition_reviewer(t,b) is distinct from auth.uid() then raise exception 'FORBIDDEN';end if;
 select r.* into q from attend_private.requests r join attend_private.employees e on e.tenant_id=r.tenant_id and e.id=r.employee_id
 where r.id=rid and r.tenant_id=t and r.payload->>'status'='pending_branch' and e.payload->>'branchId'=b::text
 and e.payload->>'active'='true' and not(syncing and r.payload?'legacyId') for update of r;
 if not found then raise exception 'REQUEST_ALREADY_DECIDED';end if;
 result:=q.payload||jsonb_build_object('status',case when endorse then 'pending' else 'rejected' end,'branchRejected',not endorse,'branchReviewer',manager_name,'branchReviewedAt',now(),'branchNote',trim(coalesce(note,'')),'decision',case when endorse then '' else trim(note) end,'legacyManagedLocally',true);
 update attend_private.requests set payload=result where tenant_id=t and id=rid;
 insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)values(t,auth.uid(),'transition.branch_review',jsonb_build_object('id',rid,'status','pending_branch'),jsonb_build_object('id',rid,'status',result->>'status','note',note));
 insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'طلب إذن',case when endorse then 'اعتمد مدير الفرع الطلب وأرسله للـCEO' else 'رفض مدير الفرع الطلب: '||note end from attend_private.members m where m.tenant_id=t and m.employee_id=q.employee_id;
 if endorse then insert into attend_private.notices(tenant_id,user_id,title,body)select t,m.user_id,'إذن معتمد من الفرع',manager_name from attend_private.members m where m.tenant_id=t and m.role='owner';end if;
 update attend_private.tenants set payload=jsonb_set(payload,'{revision}',to_jsonb(coalesce((payload->>'revision')::int,0)+1)) where id=t;
 return jsonb_build_object('ok',true);
end$$;
revoke all on function attend_private.transition_review(uuid,integer,uuid,boolean,text) from public,anon;
grant execute on function attend_private.transition_review(uuid,integer,uuid,boolean,text) to authenticated;
create or replace function public.hodoory_transition_review(p_tenant uuid,p_offset integer default 0,p_id uuid default null,p_endorse boolean default null,p_note text default '') returns jsonb language sql security invoker set search_path='' as $$select attend_private.transition_review(p_tenant,p_offset,p_id,p_endorse,p_note)$$;
revoke all on function public.hodoory_transition_review(uuid,integer,uuid,boolean,text) from public,anon;
grant execute on function public.hodoory_transition_review(uuid,integer,uuid,boolean,text) to authenticated;

do $patch$
declare def text; pos int; finish int;
begin
 select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure) into def;
 if position('TRANSITION_BRANCH_GATE_V1' in def)=0 then
  pos:=position('insert into attend_private.requests(tenant_id,employee_id,payload)values(t,eid,val)returning id into rid;' in def);
  finish:=position('elsif kind=''request.decide''then' in def);
  if pos=0 or finish<=pos or finish-pos>1600 or position('طلب جديد' in substring(def from pos for finish-pos))=0 then raise exception 'UNEXPECTED_REQUEST_DEFINITION';end if;
  def:=left(def,pos-1)||$route$
  -- TRANSITION_BRANCH_GATE_V1
  if val->>'kind' in ('arrival','departure','remote') and exists(select from attend_private.internal_companies where tenant_id=t)
   and exists(select from attend_private.worker_config where key='transition-migration' and payload->>'tenantId'=t::text)
   and role='employee' then
   if attend_private.transition_reviewer(t,(emp->>'branchId')::uuid) is null then raise exception 'BRANCH_REVIEWER_UNAVAILABLE';end if;
   val:=val||jsonb_build_object('status','pending_branch');
   insert into attend_private.requests(tenant_id,employee_id,payload)values(t,eid,val)returning id into rid;
   insert into attend_private.notices(tenant_id,user_id,title,body)values
    (t,attend_private.transition_reviewer(t,(emp->>'branchId')::uuid),'طلب إذن للمراجعة',emp->>'name'),
    (t,auth.uid(),'تم إرسال طلب الإذن','طلبك عند مدير الفرع للتصديق قبل الموافقة النهائية للـCEO');
  else
  $route$||substring(def from pos for finish-pos)||' end if; '||substring(def from finish);
  execute def;
 end if;
 select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure) into def;
 if position('transitionReviewer' in def)=0 then
  if position('return outjson;end' in def)=0 then raise exception 'UNEXPECTED_WORKSPACE_DEFINITION';end if;
  def:=replace(def,'return outjson;end',$route$
  if r in ('owner','platform_owner','hr') and exists(select from attend_private.internal_companies where tenant_id=t) and outjson?'requests' then
   outjson:=jsonb_set(outjson,'{requests}',coalesce((select jsonb_agg(x) from jsonb_array_elements(outjson->'requests') x where x->>'status'<>'pending_branch' and (x->>'legacyStage') is distinct from 'branch_rejected' and not(x?'branchReviewer' and x->>'status'='rejected' and coalesce(x->>'branchRejected','false')='true')),'[]'::jsonb));
  end if;
  if r='manager' and auth.uid()=attend_private.transition_reviewer(t,bid) then
   outjson:=jsonb_set(outjson,'{me,transitionReviewer}','true'::jsonb)||jsonb_build_object('requestApprovalCount',(attend_private.transition_review(t,0,null,null,'')->'total'));
  end if;
  return outjson;end$route$);
  execute def;
 end if;
end$patch$;
