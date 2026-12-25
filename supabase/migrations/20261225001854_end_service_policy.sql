-- حاسبة نهاية الخدمة بقت حسب سياسة كل شركة: السياسة محفوظة في tenants.payload->'endService'،
-- والمالك والـ HR بيقروها ويعدّلوها. الواجهة (lib/end-service.ts: normalizeEndPolicy) بتظبط القيم وقت القراية.
create function public.hodoory_end_service(t uuid,p_action text default 'get',p_body jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare r text:=attend_private.role_for(t);p jsonb;k text;
begin
 if auth.uid() is null or r is null or r not in('owner','hr') or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 if p_action='get' then
  return jsonb_build_object('policy',(select payload->'endService' from attend_private.tenants where id=t));
 elsif p_action<>'save' then raise exception 'UNKNOWN_ACTION';end if;
 if not coalesce(attend_private.is_live(t),false) then raise exception 'SUBSCRIPTION_INACTIVE';end if;
 p:=p_body->'policy';
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8000 or jsonb_typeof(p->'rules') is distinct from 'object' then raise exception 'INVALID_POLICY';end if;
 for k in select jsonb_object_keys(p) loop if k not in('divisor','leavePayout','leaveCap','noticeDays','resignNoticeDays','resignDeduct','payDays','note','rules') then raise exception 'INVALID_POLICY';end if;end loop;
 for k in select jsonb_object_keys(p->'rules') loop if k not in('resignation','employer_notice','employer_no_notice','unjustified','fixed_term_end','fixed_term_employer','retirement') or jsonb_typeof(p->'rules'->k) is distinct from 'object' then raise exception 'INVALID_POLICY';end if;end loop;
 if coalesce((p->>'divisor')::numeric,30) not between 1 and 31 then raise exception 'INVALID_POLICY';end if;
 update attend_private.tenants set payload=jsonb_set(payload,'{endService}',p||jsonb_build_object('updatedAt',now(),'updatedBy',auth.uid())) where id=t;
 insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'end_service.policy',p);
 return jsonb_build_object('policy',(select payload->'endService' from attend_private.tenants where id=t));
end$$;
revoke all on function public.hodoory_end_service(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_end_service(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
