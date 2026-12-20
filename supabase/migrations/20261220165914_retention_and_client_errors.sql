-- DATA_RETENTION_V1 + CLIENT_ERRORS_V1 (2026-12-20)
-- 1) A company whose subscription stopped is deleted 90 days later, after three owner warnings
--    (day 30, day 60, day 80). Nothing is deleted unless all three emails were really sent and
--    the last one at least 10 days earlier. Special/internal companies are never deleted.
--    Billing receipts are kept in billing_archive (no personal data) for the accounting record.
-- 2) Every browser error is stored with its details, grouped per day, from every page.

-- Retention -----------------------------------------------------------------------------------
create table if not exists attend_private.retention_notices(
 tenant_id uuid not null references attend_private.tenants(id) on delete cascade,
 stop_at timestamptz not null,
 stage smallint not null check(stage between 1 and 3),
 outbox_id bigint references attend_private.mail_outbox(id) on delete set null,
 notified_at timestamptz not null default now(),
 primary key(tenant_id,stop_at,stage)
);
alter table attend_private.retention_notices enable row level security;
revoke all on attend_private.retention_notices from public,anon,authenticated;

create table if not exists attend_private.purge_log(
 id bigserial primary key,
 tenant_id uuid not null,
 company text,
 stop_at timestamptz,
 purged_at timestamptz not null default now(),
 detail jsonb not null default '{}'
);
alter table attend_private.purge_log enable row level security;
revoke all on attend_private.purge_log from public,anon,authenticated;

create table if not exists attend_private.billing_archive(
 attempt_id uuid primary key,
 tenant_id uuid not null,
 company text,
 receipt_no bigint,
 purpose text,
 plan text,
 amount_minor bigint,
 paid_at timestamptz,
 period_start timestamptz,
 period_end timestamptz,
 transaction_id text,
 archived_at timestamptz not null default now()
);
alter table attend_private.billing_archive enable row level security;
revoke all on attend_private.billing_archive from public,anon,authenticated;

-- When the subscription stopped: end date plus the paid grace days (none for the 15-day start).
create or replace function attend_private.retention_stop(t uuid)
 returns timestamptz language plpgsql stable security definer set search_path to ''
as $function$
declare p jsonb;c timestamptz;begin
 select payload,created_at into p,c from attend_private.tenants where id=t;
 if p is null then return null;end if;
 return greatest(coalesce((p->>'expiresAt')::timestamptz,c)+case when p->>'billingStatus'='trial'then interval '0 days'else interval '3 days'end,c);
end$function$;

-- A company may be deleted only if it is still stopped for the same period and every warning was sent.
create or replace function attend_private.retention_due(t uuid)
 returns boolean language plpgsql stable security definer set search_path to ''
as $function$
declare s timestamptz:=attend_private.retention_stop(t);begin
 if s is null or attend_private.is_live(t)or attend_private.is_special(t)or now()<s+interval '90 days'then return false;end if;
 return(select count(*)from attend_private.retention_notices r join attend_private.mail_outbox o on o.id=r.outbox_id
  where r.tenant_id=t and r.stop_at=s and o.sent_at is not null)=3
  and exists(select from attend_private.retention_notices r join attend_private.mail_outbox o on o.id=r.outbox_id
  where r.tenant_id=t and r.stop_at=s and r.stage=3 and o.sent_at<=now()-interval '10 days');
end$function$;

-- Users that belong only to this company (never platform staff, never another company).
create or replace function attend_private.retention_users(t uuid)
 returns uuid[] language sql stable security definer set search_path to ''
as $function$
select coalesce(array_agg(distinct m.user_id),'{}')from attend_private.members m
 where m.tenant_id=t
 and not exists(select from attend_private.members o where o.user_id=m.user_id and o.tenant_id<>t)
 and not exists(select from attend_private.platform_staff p where p.user_id=m.user_id)
 and not exists(select from attend_private.internal_companies i where i.owner_id=m.user_id)
 and not exists(select from attend_private.employees e join auth.users u on lower(u.email)=lower(e.payload->>'email')where u.id=m.user_id and e.tenant_id<>t)
$function$;

create or replace function attend_private.retention_service(action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record;s timestamptz;age interval;st smallint;address text;oid bigint;warned integer:=0;due jsonb:='[]';t uuid;users uuid[];company text;pass integer;remaining integer;counts jsonb:='{}';n integer;
begin
 if action='scan'then
  for r in select id,payload,created_at from attend_private.tenants loop
   if attend_private.is_live(r.id)or attend_private.is_special(r.id)then continue;end if;
   s:=attend_private.retention_stop(r.id);age:=now()-s;
   for st in 1..3 loop
    exit when age<case st when 1 then interval '30 days'when 2 then interval '60 days'else interval '80 days'end;
    continue when exists(select from attend_private.retention_notices where tenant_id=r.id and stop_at=s and stage=st);
    select u.email into address from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=r.id and m.role='owner'order by u.created_at limit 1;
    exit when address is null;
    insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload)
    values(r.id,address,'retention_warning',jsonb_build_object('stage',st,'company',r.payload->>'name','stoppedAt',s,'deleteAt',s+interval '90 days','warningsLeft',3-st))returning id into oid;
    insert into attend_private.retention_notices(tenant_id,stop_at,stage,outbox_id)values(r.id,s,st,oid);
    insert into attend_private.notices(tenant_id,user_id,title,body)
    select r.id,m.user_id,'تنبيه حذف البيانات · Data deletion notice',
     'اشتراك الشركة متوقف. لو ماجدّدتش، كل بيانات الشركة هتتحذف نهائيًا يوم '||to_char((s+interval '90 days')at time zone 'Africa/Cairo','YYYY-MM-DD')||'. · If you do not renew, all company data will be permanently deleted on '||to_char((s+interval '90 days')at time zone 'Africa/Cairo','YYYY-MM-DD')||'.'
    from attend_private.members m where m.tenant_id=r.id and m.role='owner';
    insert into attend_private.audit(tenant_id,event,after_value)values(r.id,'retention.warning',jsonb_build_object('stage',st,'deleteAt',s+interval '90 days'));
    warned:=warned+1;
   end loop;
   if attend_private.retention_due(r.id)then due:=due||to_jsonb(r.id);end if;
  end loop;
  return jsonb_build_object('warned',warned,'due',due);
 end if;

 t:=(b->>'tenant')::uuid;
 if action='plan'then
  if not attend_private.retention_due(t)then raise exception 'NOT_DUE';end if;
  return jsonb_build_object('objects',coalesce((select jsonb_agg(jsonb_build_object('bucket',bucket_id,'name',name))from storage.objects where name like t::text||'/%'),'[]'),
   'users',to_jsonb(attend_private.retention_users(t)));
 end if;

 if action='purge'then
  perform 1 from attend_private.tenants where id=t for update;
  if not attend_private.retention_due(t)then raise exception 'NOT_DUE';end if;
  if exists(select from storage.objects where name like t::text||'/%')then raise exception 'FILES_REMAIN';end if;
  users:=attend_private.retention_users(t);
  s:=attend_private.retention_stop(t);
  select payload->>'name' into company from attend_private.tenants where id=t;
  -- Accounting record without personal data.
  insert into attend_private.billing_archive(attempt_id,tenant_id,company,receipt_no,purpose,plan,amount_minor,paid_at,period_start,period_end,transaction_id)
  select a.id,t,company,a.receipt_no,a.purpose,a.plan,a.amount_minor,a.applied_at,a.period_start,a.period_end,a.applied_transaction_id
  from attend_private.billing_attempts a where a.tenant_id=t and a.applied_at is not null on conflict do nothing;
  -- Rows linked through another table first.
  delete from attend_private.messages where ticket_id in(select id from attend_private.tickets where tenant_id=t);
  delete from attend_private.saved_cards where tenant_id=t or attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.paymob_transactions where attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.enrollments where attempt_id in(select id from attend_private.billing_attempts where tenant_id=t);
  delete from attend_private.push_jobs where user_id=any(users);
  delete from attend_private.push_subscriptions where user_id=any(users);
  -- Every company table, retried until foreign keys allow it.
  for pass in 1..10 loop
   remaining:=0;
   for r in select c.table_name tbl,c.column_name col from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name
    where c.table_schema='attend_private'and x.table_type='BASE TABLE'and c.column_name in('tenant_id','tenant','t')
    and c.table_name not in('tenants','purge_log','billing_archive')order by c.table_name loop
    begin
     execute format('delete from attend_private.%I where %I::text=$1',r.tbl,r.col)using t::text;
     get diagnostics n=row_count;
     if n>0 then counts:=counts||jsonb_build_object(r.tbl,coalesce((counts->>r.tbl)::integer,0)+n);end if;
    exception when foreign_key_violation then remaining:=remaining+1;
    end;
   end loop;
   exit when remaining=0;
  end loop;
  if remaining>0 then raise exception 'PURGE_INCOMPLETE';end if;
  delete from attend_private.tenants where id=t;
  insert into attend_private.purge_log(tenant_id,company,stop_at,detail)values(t,company,s,jsonb_build_object('rows',counts,'users',coalesce(array_length(users,1),0)));
  return jsonb_build_object('ok',true,'users',to_jsonb(users));
 end if;
 raise exception 'INVALID_RETENTION_ACTION';
end$function$;

create or replace function public.hodoory_retention_service(p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.retention_service(p_action,coalesce(p_body,'{}'::jsonb))$function$;

revoke all on function attend_private.retention_stop(uuid) from public;
revoke all on function attend_private.retention_due(uuid) from public;
revoke all on function attend_private.retention_users(uuid) from public;
revoke all on function attend_private.retention_service(text,jsonb) from public;
grant execute on function attend_private.retention_service(text,jsonb) to service_role;
revoke all on function public.hodoory_retention_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.hodoory_retention_service(text,jsonb) to service_role;

-- Browser errors ------------------------------------------------------------------------------
create table if not exists attend_private.client_errors(
 id bigserial primary key,
 day date not null default((now()at time zone 'Africa/Cairo')::date),
 fingerprint text not null,
 kind text not null check(kind in('runtime','promise','react','resource')),
 message text not null,
 source text,
 line integer,
 col integer,
 stack text,
 page text,
 release text,
 user_agent text,
 tenant_id uuid references attend_private.tenants(id) on delete cascade,
 user_id uuid,
 role text,
 hits integer not null default 1,
 first_at timestamptz not null default now(),
 last_at timestamptz not null default now(),
 unique(fingerprint,day)
);
create index if not exists client_errors_last_idx on attend_private.client_errors(last_at desc);
alter table attend_private.client_errors enable row level security;
revoke all on attend_private.client_errors from public,anon,authenticated;

create or replace function public.hodoory_log_error(p jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare k text:=p->>'kind';msg text:=left(btrim(coalesce(p->>'message','')),500);src text:=left(coalesce(p->>'source',''),300);ln integer;cl integer;
 hdr jsonb;ip text;rate_key text;n integer;t uuid;r text;fp text;
begin
 if jsonb_typeof(p)is distinct from 'object'or k is null or k not in('runtime','promise','react','resource')or msg=''then return;end if;
 -- Noise with no detail or from outside our code.
 if msg~*'^(uncaught )?script error\.?$'or msg~*'ResizeObserver loop'or src~*'^(chrome|moz|safari|safari-web|ms-browser)-extension://'
  or msg~*'(failed to fetch|load failed|networkerror when attempting|network request failed|the internet connection appears to be offline|aborterror|the operation was aborted)'then return;end if;
 ln:=case when coalesce(p->>'line','')~'^[0-9]{1,9}$'then(p->>'line')::integer end;
 cl:=case when coalesce(p->>'col','')~'^[0-9]{1,9}$'then(p->>'col')::integer end;
 begin hdr:=nullif(current_setting('request.headers',true),'')::jsonb;exception when others then hdr:=null;end;
 ip:=btrim(split_part(coalesce(hdr->>'cf-connecting-ip',hdr->>'x-forwarded-for',''),',',1));
 rate_key:='err:'||coalesce(auth.uid()::text,encode(extensions.digest(coalesce(nullif(ip,''),'unknown'),'sha256'),'hex'));
 insert into attend_private.portal_rate_limits values(rate_key,1,now()+interval '10 minutes')on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '10 minutes'else attend_private.portal_rate_limits.expires_at end returning hits into n;
 if n>30 then return;end if;
 if(select count(*)from attend_private.client_errors where day=(now()at time zone 'Africa/Cairo')::date)>=5000 then return;end if;
 -- Only a member can attach an error to a company.
 if coalesce(p->>'tenant','')~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'and auth.uid()is not null then
  r:=attend_private.role_for((p->>'tenant')::uuid);if r is not null then t:=(p->>'tenant')::uuid;end if;
 end if;
 fp:=md5(k||'|'||regexp_replace(msg,'[0-9]+','#','g')||'|'||regexp_replace(src,'[?#].*$','')||'|'||coalesce(ln,0));
 insert into attend_private.client_errors as e(fingerprint,kind,message,source,line,col,stack,page,release,user_agent,tenant_id,user_id,role)
 values(fp,k,msg,nullif(src,''),ln,cl,nullif(left(coalesce(p->>'stack',''),2000),''),nullif(left(regexp_replace(coalesce(p->>'page',''),'[?#].*$',''),200),''),
  nullif(left(coalesce(p->>'release',''),60),''),nullif(left(coalesce(hdr->>'user-agent',p->>'agent',''),300),''),t,auth.uid(),r)
 on conflict(fingerprint,day)do update set hits=least(e.hits+1,100000),last_at=now(),tenant_id=coalesce(e.tenant_id,excluded.tenant_id),
  user_id=coalesce(e.user_id,excluded.user_id),role=coalesce(e.role,excluded.role),release=coalesce(excluded.release,e.release);
 if random()<0.01 then delete from attend_private.client_errors where last_at<now()-interval '30 days';end if;
end$function$;
revoke all on function public.hodoory_log_error(jsonb) from public;
grant execute on function public.hodoory_log_error(jsonb) to anon,authenticated,service_role;

-- For the platform owner (support panel later): latest grouped errors.
create or replace function public.hodoory_client_errors(p_days integer default 7)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$begin
 if coalesce(attend_private.platform_role(),'')<>'platform_owner'then raise exception 'FORBIDDEN';end if;
 return coalesce((select jsonb_agg(x order by x.last_at desc)from(
  select e.fingerprint,max(e.message)message,max(e.kind)kind,max(e.source)source,max(e.line)line,max(e.stack)stack,max(e.page)page,max(e.release)release,
   sum(e.hits)::integer hits,min(e.first_at)first_at,max(e.last_at)last_at,count(distinct e.tenant_id)::integer companies,
   (array_agg(t.payload->>'name')filter(where t.id is not null))[1]company,max(e.user_agent)user_agent
  from attend_private.client_errors e left join attend_private.tenants t on t.id=e.tenant_id
  where e.last_at>now()-make_interval(days=>least(greatest(coalesce(p_days,7),1),30))
  group by e.fingerprint order by max(e.last_at)desc limit 200)x),'[]');
end$function$;
revoke all on function public.hodoory_client_errors(integer) from public,anon;
grant execute on function public.hodoory_client_errors(integer) to authenticated;
