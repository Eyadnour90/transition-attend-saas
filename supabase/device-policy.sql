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
