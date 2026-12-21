-- Support desk (support.hodoory.com): one inbox for visitor chats and company tickets, for the platform owner
-- and support agents. Agents have no access to company workspaces: everything goes through public.hodoory_desk.

create table if not exists attend_private.support_agents(
  user_id uuid primary key references auth.users(id),
  name text not null check(length(name) between 1 and 60),
  active boolean not null default true,
  added_by uuid,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create table if not exists attend_private.desk_notes(
  id bigint generated always as identity primary key,
  kind text not null check(kind in('c','t')),
  ref uuid not null,
  user_id uuid not null,
  body text not null check(length(body) between 1 and 2000),
  at timestamptz not null default now()
);
create index if not exists desk_notes_ref_idx on attend_private.desk_notes(kind,ref,id);
create table if not exists attend_private.desk_snippets(
  id bigint generated always as identity primary key,
  title text not null check(length(title) between 1 and 60),
  body text not null check(length(body) between 1 and 2000),
  created_by uuid,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
alter table attend_private.support_agents enable row level security;
alter table attend_private.desk_notes enable row level security;
alter table attend_private.desk_snippets enable row level security;
insert into attend_private.desk_snippets(title,body) select * from (values
  ('ترحيب','أهلًا {name}، معاك فريق دعم حضوري. إزاي نقدر نساعدك؟'),
  ('الأسعار','الباقة القياسية 699 جنيه في الشهر لحد 30 موظف، والاحترافية 999 جنيه لحد 100 موظف، وأول 15 يوم بجنيه واحد بس. تقدر تبدأ من app.hodoory.com'),
  ('رابط الموظفين','ابعت للموظفين «رابط الموظفين» الخاص بشركتك (من الإعدادات أو صفحة الموظفين)، مش app.hodoory.com العادي. كل موظف يفعّل حسابه بنفس الإيميل اللي اتسجّل بيه.'),
  ('محتاجين تفاصيل','ممكن تبعتلنا سكرين شوت للمشكلة واسم الموظف والوقت اللي حصلت فيه؟ عشان نراجعها بسرعة.'),
  ('اتحلّت','تمام يا {name}، المشكلة اتحلّت. لو احتجت أي حاجة تانية إحنا موجودين.'),
  ('هنرجعلك','وصلتنا رسالتك وبنراجعها دلوقتي، وهنرجعلك في أقرب وقت.')
) v(title,body) where not exists(select from attend_private.desk_snippets);

alter table attend_private.tickets add column if not exists staff_unread integer not null default 0;
alter table attend_private.tickets add column if not exists last_at timestamptz;
alter table attend_private.tickets add column if not exists last_from text;
alter table attend_private.tickets add column if not exists last_push_at timestamptz;
update attend_private.tickets q set last_at=coalesce((select max(m.created_at) from attend_private.messages m where m.ticket_id=q.id),q.created_at),
  last_from=coalesce((select m.author from attend_private.messages m where m.ticket_id=q.id order by m.created_at desc limit 1),'customer')
where q.last_at is null;
create index if not exists tickets_last_idx on attend_private.tickets(last_at desc);
alter table attend_private.chat_threads add column if not exists assigned_to uuid;
alter table attend_private.chat_msgs add column if not exists user_id uuid;

-- Who may use the desk: 'owner' (platform owner) or 'agent' (support agents and platform support staff).
create or replace function attend_private.desk_role()
returns text language sql stable security definer set search_path to '' as $f$
  select case
    when exists(select from attend_private.platform_staff ps where ps.user_id=auth.uid() and ps.active and ps.role='platform_owner') then 'owner'
    when exists(select from attend_private.support_agents a where a.user_id=auth.uid() and a.active)
      or exists(select from attend_private.platform_staff ps where ps.user_id=auth.uid() and ps.active and ps.role='support') then 'agent'
  end
$f$;

create or replace function attend_private.desk_name(p_user uuid)
returns text language sql stable security definer set search_path to '' as $f$
  select coalesce((select a.name from attend_private.support_agents a where a.user_id=p_user),(select split_part(u.email,'@',1) from auth.users u where u.id=p_user),'')
$f$;

-- Customer messages on tickets: track unread/last activity and push to support agents (2-minute throttle).
create or replace function attend_private.ticket_msg_track()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare q attend_private.tickets%rowtype;
begin
  if new.author='customer' then
    update attend_private.tickets set staff_unread=staff_unread+1,last_at=new.created_at,last_from='customer' where id=new.ticket_id returning * into q;
    if q.id is not null and (q.last_push_at is null or q.last_push_at<now()-interval '2 minutes') then
      insert into attend_private.push_jobs(user_id,title,body,path)
      select a.user_id,'رسالة من عميل / Customer message',left(coalesce((select t.payload->>'name' from attend_private.tenants t where t.id=q.tenant_id),'')||' · '||q.subject,90),'/?ticket='||q.id
      from attend_private.support_agents a where a.active and a.user_id<>new.user_id
        and not exists(select from attend_private.platform_staff ps where ps.user_id=a.user_id and ps.active)
        and (q.assigned_to is null or q.assigned_to=a.user_id);
      update attend_private.tickets set last_push_at=now() where id=q.id;
    end if;
  else
    update attend_private.tickets set staff_unread=0,last_at=new.created_at,last_from='support',last_push_at=null where id=new.ticket_id;
  end if;
  return new;
end$f$;
create or replace trigger ticket_msg_track after insert on attend_private.messages for each row execute function attend_private.ticket_msg_track();

-- Visitor chat pushes now also reach support agents.
create or replace function attend_private.chat_notify(p_thread uuid)
returns void language plpgsql security definer set search_path to '' as $f$
declare th attend_private.chat_threads%rowtype;
begin
  select * into th from attend_private.chat_threads where id=p_thread;
  if not found or (th.last_push_at is not null and th.last_push_at>now()-interval '2 minutes') then return; end if;
  insert into attend_private.push_jobs(user_id,title,body,path)
  select u,'محادثة دعم من زائر / Visitor chat',left(th.name,60),'/?chat='||th.id from (
    select ps.user_id u from attend_private.platform_staff ps where ps.active and ps.role in('platform_owner','support')
    union select a.user_id from attend_private.support_agents a where a.active and (th.assigned_to is null or th.assigned_to=a.user_id)) x;
  update attend_private.chat_threads set last_push_at=now() where id=p_thread;
end$f$;

-- Support images: desk users may open attachments of support tickets.
create or replace function attend_private.media_read(path text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m attend_private.media;r text;pr text;begin
if auth.uid()is null then return false;end if;
select *into m from attend_private.media where object_path=path;
if not found or(m.expires_at is not null and m.expires_at<=now())then return false;end if;
r:=attend_private.role_for(m.tenant_id);pr:=attend_private.platform_role();
if pr='platform_owner'then return true;end if;
if m.kind='support'then
 if attend_private.desk_role() is not null and exists(select from attend_private.messages msg where msg.attachment_id=m.id) then return true;end if;
 return exists(select from attend_private.messages msg join attend_private.tickets q on q.id=msg.ticket_id
 where msg.attachment_id=m.id and q.tenant_id=m.tenant_id and
 ((r is not null and(r='owner'or q.creator_id=auth.uid()))or(pr='support'and(q.assigned_to=auth.uid()or q.assigned_to is null))));
end if;
if r is null or not attend_private.is_live(m.tenant_id)then return false;end if;
if m.kind='logo'then return true;end if;
return r in('owner','hr')or exists(select from attend_private.viewer_members own where own.tenant_id=m.tenant_id and own.user_id=auth.uid()and own.employee_id=m.employee_id)or(r='manager'and exists(
 select from attend_private.viewer_members manager join attend_private.employees e on e.payload->>'branchId'=manager.branch_id::text
 where manager.tenant_id=m.tenant_id and manager.user_id=auth.uid()and e.tenant_id=m.tenant_id and e.id=m.employee_id));
end$function$;

-- One row per conversation for the inbox.
create or replace function attend_private.desk_items()
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce(jsonb_agg(x order by x->>'lastAt' desc),'[]'::jsonb) from (
    select jsonb_build_object('kind','c','id',t.id,'title',t.name,'sub',coalesce(t.email,t.phone,''),'email',t.email,'phone',t.phone,
      'status',t.status,'unread',t.staff_unread,'lastAt',t.last_at,'lastFrom',t.last_from,'createdAt',t.created_at,
      'assignee',t.assigned_to,'assigneeName',case when t.assigned_to is null then null else attend_private.desk_name(t.assigned_to) end,
      'last',(select left(m.body,120) from attend_private.chat_msgs m where m.thread_id=t.id and m.sender<>'bot' order by m.id desc limit 1),
      'waitingSince',case when t.last_from='visitor' then (select min(m.at) from attend_private.chat_msgs m where m.thread_id=t.id and m.sender='visitor'
        and m.id>coalesce((select max(s.id) from attend_private.chat_msgs s where s.thread_id=t.id and s.sender='staff'),0)) end) x
    from attend_private.chat_threads t where t.last_at>now()-interval '180 days' or t.status='open'
    union all
    select jsonb_build_object('kind','t','id',q.id,'title',coalesce(tn.payload->>'name','—'),'sub',q.subject,'tenant',q.tenant_id,'plan',tn.payload->>'plan',
      'status',case when q.status='resolved' then 'closed' else 'open' end,'unread',q.staff_unread,'lastAt',coalesce(q.last_at,q.created_at),'lastFrom',case when q.last_from='support' then 'staff' else 'visitor' end,
      'createdAt',q.created_at,'assignee',q.assigned_to,'assigneeName',case when q.assigned_to is null then null else attend_private.desk_name(q.assigned_to) end,
      'last',(select left(m.body,120) from attend_private.messages m where m.ticket_id=q.id order by m.created_at desc limit 1),
      'author',(select m.name from attend_private.messages m where m.ticket_id=q.id and m.author='customer' order by m.created_at limit 1),
      'waitingSince',case when q.last_from='customer' then (select min(m.created_at) from attend_private.messages m where m.ticket_id=q.id and m.author='customer'
        and m.created_at>coalesce((select max(s.created_at) from attend_private.messages s where s.ticket_id=q.id and s.author='support'),'-infinity')) end) x
    from attend_private.tickets q join attend_private.tenants tn on tn.id=q.tenant_id where coalesce(q.last_at,q.created_at)>now()-interval '180 days' or q.status<>'resolved'
  ) z
$f$;

create or replace function attend_private.desk_stats()
returns jsonb language sql stable security definer set search_path to '' as $f$
  with first_resp as (
    select extract(epoch from (select min(s.at) from attend_private.chat_msgs s where s.thread_id=t.id and s.sender='staff')-t.created_at) secs
      from attend_private.chat_threads t where t.created_at>now()-interval '7 days'
    union all
    select extract(epoch from (select min(s.created_at) from attend_private.messages s where s.ticket_id=q.id and s.author='support')-q.created_at)
      from attend_private.tickets q where q.created_at>now()-interval '7 days')
  select jsonb_build_object(
    'open',(select count(*) from attend_private.chat_threads where status='open')+(select count(*) from attend_private.tickets where status<>'resolved'),
    'unread',(select count(*) from attend_private.chat_threads where staff_unread>0)+(select count(*) from attend_private.tickets where staff_unread>0),
    'waiting',(select count(*) from attend_private.chat_threads where status='open' and last_from='visitor')+(select count(*) from attend_private.tickets where status<>'resolved' and last_from='customer'),
    'today',(select count(*) from attend_private.chat_threads where created_at>=date_trunc('day',now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')
      +(select count(*) from attend_private.tickets where created_at>=date_trunc('day',now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo'),
    'firstResponseMin',(select round((percentile_cont(0.5) within group(order by secs))::numeric/60,1) from first_resp where secs is not null),
    'unanswered7d',(select count(*) from first_resp where secs is null))
$f$;

create or replace function public.hodoory_desk(p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare me text:=attend_private.desk_role(); uid uuid:=auth.uid(); k text:=p_body->>'kind'; rid uuid; b text; r jsonb; th attend_private.chat_threads%rowtype; q attend_private.tickets%rowtype;
  tn attend_private.tenants%rowtype; owner_u uuid; owner_e uuid; who uuid; em text; n integer;
begin
  if me is null then raise exception 'FORBIDDEN'; end if;
  update attend_private.support_agents set last_seen_at=now() where user_id=uid and (last_seen_at is null or last_seen_at<now()-interval '1 minute');
  if p_action='whoami' then
    return jsonb_build_object('role',me,'id',uid,'name',attend_private.desk_name(uid),'email',(select email from auth.users where id=uid));
  elsif p_action='inbox' then
    return jsonb_build_object('items',attend_private.desk_items(),'stats',attend_private.desk_stats(),
      'agents',coalesce((select jsonb_agg(jsonb_build_object('id',x.u,'name',attend_private.desk_name(x.u)) order by attend_private.desk_name(x.u)) from (
        select a.user_id u from attend_private.support_agents a where a.active union select ps.user_id from attend_private.platform_staff ps where ps.active and ps.role in('platform_owner','support'))x),'[]'::jsonb));
  elsif p_action in('snippets','snippet_save','snippet_remove') then
    if p_action='snippet_save' then
      if length(btrim(coalesce(p_body->>'title',''))) not between 1 and 60 or length(btrim(coalesce(p_body->>'body',''))) not between 1 and 2000 then raise exception 'INVALID_INPUT'; end if;
      if nullif(p_body->>'id','') is null then insert into attend_private.desk_snippets(title,body,created_by) values(btrim(p_body->>'title'),btrim(p_body->>'body'),uid);
      else update attend_private.desk_snippets set title=btrim(p_body->>'title'),body=btrim(p_body->>'body') where id=(p_body->>'id')::bigint; end if;
    elsif p_action='snippet_remove' then update attend_private.desk_snippets set archived=true where id=(p_body->>'id')::bigint;
    end if;
    return jsonb_build_object('snippets',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body) order by s.id) from attend_private.desk_snippets s where not s.archived),'[]'::jsonb));
  elsif p_action='push_subscribe' then
    if p_body->>'endpoint'!~'^https://([a-zA-Z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' or length(p_body->>'endpoint')>2000
      or length(p_body->'keys'->>'p256dh') not between 20 and 200 or length(p_body->'keys'->>'auth') not between 10 and 100 then raise exception 'INVALID_PUSH'; end if;
    insert into attend_private.push_subscriptions(user_id,endpoint,keys) values(uid,p_body->>'endpoint',p_body->'keys')
    on conflict(endpoint) do update set user_id=excluded.user_id,keys=excluded.keys;
    return jsonb_build_object('ok',true);
  elsif p_action in('team','agent_add','agent_set') then
    if p_action='agent_set' and nullif(p_body->>'id','')::uuid=uid and p_body ? 'name' and not p_body ? 'active' then
      null; -- anyone may rename themselves
    elsif me<>'owner' then raise exception 'FORBIDDEN'; end if;
    if p_action='agent_add' then
      em:=lower(btrim(coalesce(p_body->>'email','')));
      if em!~'^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(btrim(coalesce(p_body->>'name',''))) not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
      select id into who from auth.users where lower(email)=em;
      if who is null then return jsonb_build_object('needInvite',true); end if;
      if exists(select from attend_private.members where user_id=who) then raise exception 'AGENT_IS_CUSTOMER'; end if;
      insert into attend_private.support_agents(user_id,name,added_by) values(who,btrim(p_body->>'name'),uid)
      on conflict(user_id) do update set name=excluded.name,active=true;
    elsif p_action='agent_set' then
      who:=(p_body->>'id')::uuid;
      if p_body ? 'name' then
        if length(btrim(coalesce(p_body->>'name',''))) not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
        insert into attend_private.support_agents(user_id,name,added_by,active) values(who,btrim(p_body->>'name'),uid,exists(select from attend_private.support_agents where user_id=who and active) or me='owner' and who=uid)
        on conflict(user_id) do update set name=excluded.name;
      end if;
      if p_body ? 'active' then
        if who=uid then raise exception 'INVALID_INPUT'; end if;
        update attend_private.support_agents set active=(p_body->>'active')::boolean where user_id=who;
        if not (p_body->>'active')::boolean then
          update attend_private.chat_threads set assigned_to=null where assigned_to=who;
          update attend_private.tickets set assigned_to=null where assigned_to=who;
        end if;
      end if;
    end if;
    return jsonb_build_object('agents',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'name',a.name,'email',u.email,'active',a.active,'lastSeenAt',a.last_seen_at,'createdAt',a.created_at) order by a.created_at)
      from attend_private.support_agents a join auth.users u on u.id=a.user_id),'[]'::jsonb));
  elsif p_action='errors' then
    if me<>'owner' and nullif(p_body->>'tenant','') is null then raise exception 'FORBIDDEN'; end if;
    return jsonb_build_object('errors',coalesce((select jsonb_agg(jsonb_build_object('message',e.message,'page',e.page,'source',e.source,'line',e.line,'hits',e.hits,'lastAt',e.last_at,'role',e.role,'release',e.release,
        'company',(select t.payload->>'name' from attend_private.tenants t where t.id=e.tenant_id),'ua',left(e.user_agent,160)) order by e.last_at desc)
      from (select * from attend_private.client_errors ce where ce.last_at>now()-interval '7 days' and (nullif(p_body->>'tenant','') is null or ce.tenant_id=(p_body->>'tenant')::uuid) order by ce.last_at desc limit 100) e),'[]'::jsonb));
  end if;

  rid:=nullif(p_body->>'id','')::uuid;
  if k='c' then select * into th from attend_private.chat_threads where id=rid; if not found then raise exception 'NOT_FOUND'; end if;
  elsif k='t' then select * into q from attend_private.tickets where id=rid; if not found then raise exception 'NOT_FOUND'; end if;
  else raise exception 'INVALID_INPUT'; end if;

  if p_action='thread' then
    if k='c' then
      update attend_private.chat_threads set staff_unread=0 where id=rid;
      r:=jsonb_build_object(
        'messages',coalesce((select jsonb_agg(jsonb_build_object('id','m'||m.id,'from',case m.sender when 'visitor' then 'customer' when 'staff' then 'staff' else 'bot' end,
          'name',case when m.sender='visitor' then th.name when m.user_id is not null then attend_private.desk_name(m.user_id) else coalesce(m.author,'حضوري') end,'body',m.body,'at',m.at) order by m.at,m.id)
          from attend_private.chat_msgs m where m.thread_id=rid),'[]'::jsonb),
        'contact',jsonb_build_object('name',th.name,'email',th.email,'phone',th.phone,'lang',th.lang,'page',th.page,'createdAt',th.created_at,'status',th.status,'assignee',th.assigned_to),
        'visit',(select jsonb_build_object('channel',s.channel,'landing',s.landing,'ref',s.ref_host,'device',s.device,'os',s.os,'browser',s.browser,'country',s.country,'utm',s.utm,'startedAt',s.started_at,
            'visits',(select count(*) from attend_private.an_sessions z where z.vid=th.vid),
            'actions',(select coalesce(jsonb_agg(jsonb_build_object('t',e.t,'n',e.n,'at',e.at) order by e.id),'[]'::jsonb) from (select ev.* from attend_private.an_events ev join attend_private.an_sessions zz on zz.id=ev.session_id where zz.vid=th.vid and ev.t in('view','signup_start','login','tour','chat_start') order by ev.id desc limit 15) e))
          from attend_private.an_sessions s where th.vid is not null and s.vid=th.vid order by s.started_at asc limit 1),
        'customer',(select jsonb_build_object('tenant',t.id,'company',t.payload->>'name','plan',t.payload->>'plan','role',mb.role)
          from auth.users u join attend_private.members mb on mb.user_id=u.id join attend_private.tenants t on t.id=mb.tenant_id where th.email is not null and lower(u.email)=th.email limit 1),
        'history',coalesce((select jsonb_agg(jsonb_build_object('kind','c','id',o.id,'title',o.name,'status',o.status,'lastAt',o.last_at) order by o.last_at desc) from attend_private.chat_threads o
          where o.id<>rid and ((th.email is not null and o.email=th.email) or (th.phone is not null and o.phone=th.phone) or (th.vid is not null and o.vid=th.vid))),'[]'::jsonb));
    else
      update attend_private.tickets set staff_unread=0 where id=rid;
      select * into tn from attend_private.tenants where id=q.tenant_id;
      select m.user_id,m.employee_id into owner_u,owner_e from attend_private.members m where m.tenant_id=q.tenant_id and m.role='owner' limit 1;
      r:=jsonb_build_object(
        'subject',q.subject,
        'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'from',case when m.author='support' then 'staff' else 'customer' end,
          'name',case when m.author='support' then attend_private.desk_name(m.user_id) else m.name end,'body',m.body,'at',m.created_at,
          'image',(select md.object_path from attend_private.media md where md.id=m.attachment_id)) order by m.created_at)
          from attend_private.messages m where m.ticket_id=rid),'[]'::jsonb),
        'contact',jsonb_build_object('status',case when q.status='resolved' then 'closed' else 'open' end,'assignee',q.assigned_to,'createdAt',q.created_at,
          'name',(select coalesce(e.payload->>'name',split_part(u.email,'@',1)) from auth.users u left join attend_private.members mb on mb.user_id=u.id and mb.tenant_id=q.tenant_id left join attend_private.employees e on e.id=mb.employee_id where u.id=q.creator_id),
          'email',(select email from auth.users where id=q.creator_id),
          'role',(select mb.role from attend_private.members mb where mb.user_id=q.creator_id and mb.tenant_id=q.tenant_id),
          'phone',(select coalesce(e.payload->>'phone',e.payload->>'mobile') from attend_private.members mb join attend_private.employees e on e.id=mb.employee_id where mb.user_id=q.creator_id and mb.tenant_id=q.tenant_id)),
        'company',jsonb_build_object('id',tn.id,'name',tn.payload->>'name','plan',tn.payload->>'plan','billingStatus',tn.payload->>'billingStatus','expiresAt',tn.payload->>'expiresAt',
          'live',attend_private.is_live(tn.id),'setupDone',coalesce((tn.payload->>'setupDone')::boolean,false),'createdAt',tn.created_at,
          'employees',(select count(*) from attend_private.employees e where e.tenant_id=tn.id and coalesce(e.payload->>'active','true')<>'false'),
          'members',(select count(*) from attend_private.members mb where mb.tenant_id=tn.id),
          'lastAttendance',(select max(rc.day) from attend_private.records rc where rc.tenant_id=tn.id),
          'errors7d',(select coalesce(sum(ce.hits),0) from attend_private.client_errors ce where ce.tenant_id=tn.id and ce.last_at>now()-interval '7 days'),
          'ownerName',(select e.payload->>'name' from attend_private.employees e where e.id=owner_e),
          'ownerEmail',(select email from auth.users where id=owner_u),
          'ownerPhone',(select coalesce(bp.payload->>'phone',bp.payload->>'mobile') from attend_private.billing_profiles bp where bp.tenant_id=tn.id limit 1)),
        'history',coalesce((select jsonb_agg(jsonb_build_object('kind','t','id',o.id,'title',o.subject,'status',case when o.status='resolved' then 'closed' else 'open' end,'lastAt',coalesce(o.last_at,o.created_at)) order by coalesce(o.last_at,o.created_at) desc)
          from attend_private.tickets o where o.tenant_id=q.tenant_id and o.id<>rid),'[]'::jsonb));
    end if;
    return r||jsonb_build_object('notes',coalesce((select jsonb_agg(jsonb_build_object('id','n'||d.id,'from','note','name',attend_private.desk_name(d.user_id),'body',d.body,'at',d.at) order by d.id)
      from attend_private.desk_notes d where d.kind=k and d.ref=rid),'[]'::jsonb));
  elsif p_action='reply' then
    b:=btrim(coalesce(p_body->>'body',''));
    if k='c' then
      if length(b) not between 1 and 2000 then raise exception 'INVALID_MESSAGE'; end if;
      insert into attend_private.chat_msgs(thread_id,sender,author,body,user_id) values(rid,'staff',case when th.lang='en' then 'Hodoory team' else 'فريق حضوري' end,b,uid);
      update attend_private.chat_threads set status=case when coalesce((p_body->>'close')::boolean,false) then 'closed' else 'open' end,staff_unread=0,last_at=now(),last_from='staff',last_push_at=null,
        assigned_to=coalesce(assigned_to,uid) where id=rid;
    else
      if length(b) not between 1 and 4000 then raise exception 'INVALID_MESSAGE'; end if;
      insert into attend_private.messages(ticket_id,user_id,author,name,body) values(rid,uid,'support','فريق دعم حضوري',b);
      update attend_private.tickets set status=case when coalesce((p_body->>'close')::boolean,false) then 'resolved' else 'active' end,assigned_to=coalesce(assigned_to,uid) where id=rid;
      insert into attend_private.notices(tenant_id,user_id,title,body) values(q.tenant_id,q.creator_id,'رد الدعم الفني / Support reply',left(b,120));
    end if;
    return jsonb_build_object('ok',true);
  elsif p_action='note' then
    b:=btrim(coalesce(p_body->>'body',''));
    if length(b) not between 1 and 2000 then raise exception 'INVALID_MESSAGE'; end if;
    insert into attend_private.desk_notes(kind,ref,user_id,body) values(k,rid,uid,b);
    return jsonb_build_object('ok',true);
  elsif p_action='assign' then
    who:=case when p_body->>'to'='me' then uid else nullif(p_body->>'to','')::uuid end;
    if who is not null and who<>uid and not exists(select from attend_private.support_agents a where a.user_id=who and a.active)
      and not exists(select from attend_private.platform_staff ps where ps.user_id=who and ps.active and ps.role in('platform_owner','support')) then raise exception 'INVALID_INPUT'; end if;
    if k='c' then update attend_private.chat_threads set assigned_to=who where id=rid; else update attend_private.tickets set assigned_to=who where id=rid; end if;
    if who is not null and who<>uid then
      insert into attend_private.push_jobs(user_id,title,body,path) values(who,'محادثة اتحوّلت لك / Assigned to you',left(coalesce(th.name,q.subject,''),80),case when k='c' then '/?chat=' else '/?ticket=' end||rid);
    end if;
    return jsonb_build_object('ok',true);
  elsif p_action='status' then
    if k='c' then update attend_private.chat_threads set status=case when (p_body->>'open')::boolean then 'open' else 'closed' end,staff_unread=0 where id=rid;
    else update attend_private.tickets set status=case when (p_body->>'open')::boolean then 'active' else 'resolved' end,staff_unread=0 where id=rid; end if;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'UNKNOWN_ACTION';
end$f$;
revoke all on function public.hodoory_desk(text,jsonb) from public,anon;
grant execute on function public.hodoory_desk(text,jsonb) to authenticated;

-- Service side (desk-invite edge function): add an invited account as an agent.
create or replace function public.hodoory_desk_service(p_action text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  if p_action='add_agent' then
    if exists(select from attend_private.members where user_id=(p_body->>'user')::uuid) then raise exception 'AGENT_IS_CUSTOMER'; end if;
    insert into attend_private.support_agents(user_id,name,added_by) values((p_body->>'user')::uuid,left(btrim(p_body->>'name'),60),(p_body->>'by')::uuid)
    on conflict(user_id) do update set name=excluded.name,active=true;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'UNKNOWN_ACTION';
end$f$;
revoke all on function public.hodoory_desk_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.hodoory_desk_service(text,jsonb) to service_role;