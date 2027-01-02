-- Automatic support replies: every customer message (visitor chat or company ticket) opens a Claude session that talks
-- through the edge function support-bridge with a token that works for that one conversation only. It can read the
-- conversation and non-personal technical facts, reply, hand over to the owner, or report a fault to the separate fixer.
-- It has no way to read other conversations or to add, change or delete company data. Off until the owner turns it on.
create table attend_private.support_bot_sessions(
  id uuid primary key default gen_random_uuid(),kind text not null check(kind in('c','t','fix')),ref uuid not null,token_hash text,
  state text not null default 'queued' check(state in('queued','fired','live','closed')),attempts int not null default 0,next_at timestamptz not null default now(),
  cursor_at timestamptz,said int not null default 0,error text,created_at timestamptz not null default now(),fired_at timestamptz,seen_at timestamptz,closed_at timestamptz);
create unique index support_bot_one_open on attend_private.support_bot_sessions(kind,ref) where state<>'closed';
create index support_bot_recent on attend_private.support_bot_sessions(created_at);
create table attend_private.support_fixes(
  id uuid primary key default gen_random_uuid(),kind text not null check(kind in('c','t')),ref uuid not null,area text not null default '',summary text not null,
  state text not null default 'open' check(state in('open','fixed','no_bug','owner')),answer text,created_at timestamptz not null default now(),done_at timestamptz,told_at timestamptz);
create index support_fixes_ref on attend_private.support_fixes(kind,ref);
alter table attend_private.support_bot_sessions enable row level security;
alter table attend_private.support_fixes enable row level security;
revoke all on attend_private.support_bot_sessions,attend_private.support_fixes from public,anon,authenticated;
insert into attend_private.worker_config(key,payload) values('support-bot','{"on":false}'::jsonb) on conflict(key) do nothing;

create or replace function attend_private.support_bot_on()
returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce((select (payload->>'on')::boolean from attend_private.worker_config where key='support-bot'),false)
$f$;

-- Last time a person (not the assistant) answered this conversation, and the last customer message.
create or replace function attend_private.support_bot_marks(k text,r uuid,out human timestamptz,out customer timestamptz,out answered timestamptz)
language sql stable security definer set search_path to '' as $f$
  select max(x.at) filter(where x.who='human'),max(x.at) filter(where x.who='customer'),max(x.at) filter(where x.who in('human','bot')) from(
    select m.at,case when m.sender='visitor' then 'customer' when m.sender='staff' and m.user_id is not null then 'human' when m.sender='staff' then 'bot' end who
      from attend_private.chat_msgs m where k='c' and m.thread_id=r
    union all select m.created_at,case when m.author='customer' then 'customer' when m.name='مساعد حضوري' then 'bot' else 'human' end
      from attend_private.messages m where k='t' and m.ticket_id=r) x
$f$;

create or replace function attend_private.support_bot_fire()
returns void language plpgsql security definer set search_path to '' as $f$
begin
  perform net.http_post(url:='https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/support-bridge?a=fire',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='hodoory_worker_secret')),
    body:='{}'::jsonb,timeout_milliseconds:=20000);
end$f$;

create or replace function attend_private.support_bot_wake(k text,r uuid)
returns boolean language plpgsql security definer set search_path to '' as $f$
declare m record;
begin
  if not attend_private.support_bot_on() then return false; end if;
  select * into m from attend_private.support_bot_marks(k,r);
  if m.human>now()-interval '30 minutes' then return false; end if;
  -- Website contact form entries ask for a phone call; the sender does not see replies there, so they stay for the owner.
  if k='c' and exists(select from attend_private.chat_msgs c where c.thread_id=r and c.sender='visitor' and(c.body like '%(من فورم التواصل في الموقع)' or c.body like '%(website contact form)')) then return false; end if;
  update attend_private.support_bot_sessions set state='closed',closed_at=now(),error='STALE' where kind=k and ref=r
    and((state='live' and seen_at<now()-interval '4 minutes')or(state='fired' and fired_at<now()-interval '4 minutes'));
  if exists(select from attend_private.support_bot_sessions where kind=k and ref=r and state<>'closed') then return false; end if;
  if(select count(*) from attend_private.support_bot_sessions where kind=k and ref=r and created_at>now()-interval '1 day')>=12
    or(select count(*) from attend_private.support_bot_sessions where kind<>'fix' and created_at>now()-interval '1 day')>=150 then
    perform attend_private.ops_alert('support:limit:'||r,'محادثة دعم محتاجاك / Support needs you','الرد التلقائي وصل للحد اليومي، ادخل رد بنفسك.',interval '6 hours','critical');
    return false;
  end if;
  insert into attend_private.support_bot_sessions(kind,ref) values(k,r) on conflict do nothing;
  perform attend_private.support_bot_fire();
  return true;
end$f$;

-- A problem here must never stop a customer's message from being saved.
create or replace function attend_private.support_bot_on_message()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  begin
    if tg_table_name='chat_msgs' then
      if new.sender='visitor' then perform attend_private.support_bot_wake('c',new.thread_id); end if;
    elsif new.author='customer' then perform attend_private.support_bot_wake('t',new.ticket_id); end if;
  exception when others then null; end;
  return null;
end$f$;
create trigger support_bot_chat after insert on attend_private.chat_msgs for each row execute function attend_private.support_bot_on_message();
create trigger support_bot_ticket after insert on attend_private.messages for each row execute function attend_private.support_bot_on_message();

-- Every minute: anything unanswered gets a session (up to 3 per message, then the owner is told), and old rows are removed.
create or replace function attend_private.support_bot_sweep()
returns void language plpgsql security definer set search_path to '' as $f$
declare x record;m record;n int;
begin
  delete from attend_private.support_bot_sessions where state='closed' and created_at<now()-interval '30 days';
  delete from attend_private.support_fixes where state<>'open' and created_at<now()-interval '180 days';
  update attend_private.support_bot_sessions set state='closed',closed_at=now(),error='STALE' where kind='fix' and state in('fired','live') and coalesce(seen_at,fired_at)<now()-interval '90 minutes';
  if not attend_private.support_bot_on() then return; end if;
  for x in select 'c' k,id r,name title from attend_private.chat_threads where status='open' and last_from='visitor' and last_at between now()-interval '24 hours' and now()-interval '45 seconds'
    union all select 't',id,subject from attend_private.tickets where status<>'resolved' and last_from='customer' and last_at between now()-interval '24 hours' and now()-interval '45 seconds' loop
    select * into m from attend_private.support_bot_marks(x.k,x.r);
    if m.customer is null or m.answered>m.customer then continue; end if;
    select count(*) into n from attend_private.support_bot_sessions where kind=x.k and ref=x.r and created_at>=m.customer;
    if n>=3 and not exists(select from attend_private.support_bot_sessions where kind=x.k and ref=x.r and state<>'closed') then
      perform attend_private.ops_alert('support:wait:'||x.r,'عميل مستني رد / Customer waiting',left(coalesce(x.title,''),80)||' · الرد التلقائي ماقدرش يرد، ادخل رد بنفسك.',interval '6 hours','critical');
    else perform attend_private.support_bot_wake(x.k,x.r); end if;
  end loop;
  for x in select f.* from attend_private.support_fixes f where f.state='open' and not exists(select from attend_private.support_bot_sessions s where s.kind='fix' and s.ref=f.id and s.state<>'closed') loop
    if(select count(*) from attend_private.support_bot_sessions where kind='fix' and ref=x.id)>=2 then
      update attend_private.support_fixes set state='owner',done_at=now(),answer='المشكلة اتحوّلت لفريق حضوري يراجعها بنفسه.' where id=x.id;
      perform attend_private.ops_alert('support:fix:'||x.id,'عطل محتاج مراجعتك / Fault needs you',left(x.summary,400),interval '1 day','critical');
    else insert into attend_private.support_bot_sessions(kind,ref) values('fix',x.id) on conflict do nothing; end if;
  end loop;
  if exists(select from attend_private.support_bot_sessions where state='queued' and next_at<=now()) then perform attend_private.support_bot_fire(); end if;
end$f$;

-- Technical state of one person: nothing personal (no salary, phone, email, photos or documents).
create or replace function attend_private.support_person_facts(t uuid,e uuid)
returns jsonb language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('active',coalesce(emp.payload->>'active','true')<>'false','hasAccount',mb.user_id is not null,'role',coalesce(mb.role,emp.payload->>'role'),
    'hasBranch',br.id is not null,'branchHasLocation',br.payload->>'lat' is not null and br.payload->>'lng' is not null,'branchRadiusMeters',br.payload->'radius',
    'todayCheckedIn',rc.payload->>'inTime' is not null,'todayCheckedOut',rc.payload->>'outTime' is not null,
    'monthClosed',exists(select from attend_private.month_locks l where l.tenant_id=t and l.month=to_char(now() at time zone 'Africa/Cairo','YYYY-MM')),
    'recentErrors',coalesce((select jsonb_agg(jsonb_build_object('message',left(c.message,200),'page',c.page,'times',c.hits,'last',c.last_at,'device',left(c.user_agent,160)) order by c.last_at desc)
      from(select * from attend_private.client_errors ce where ce.tenant_id=t and ce.user_id=mb.user_id and ce.last_at>now()-interval '3 days' order by ce.last_at desc limit 5) c),'[]'::jsonb))
  from attend_private.employees emp
  left join attend_private.members mb on mb.tenant_id=t and mb.employee_id=emp.id
  left join attend_private.branches br on br.tenant_id=t and br.id::text=coalesce(mb.branch_id::text,emp.payload->>'branchId')
  left join attend_private.records rc on rc.tenant_id=t and rc.employee_id=emp.id and rc.day=(now() at time zone 'Africa/Cairo')::date
  where emp.tenant_id=t and emp.id=e limit 1
$f$;

create or replace function public.hodoory_support_bot(p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare s attend_private.support_bot_sessions%rowtype;c attend_private.chat_threads%rowtype;q attend_private.tickets%rowtype;fx attend_private.support_fixes%rowtype;mk record;v_role text;v_emp uuid;tn attend_private.tenants%rowtype;
  cfg jsonb;out_ jsonb:='[]'::jsonb;r jsonb;tok text;act text;b text;own uuid;ln text;nm text;
begin
  if p_action='claim' then
    select payload into cfg from attend_private.worker_config where key='support-bot';
    for s in select * from attend_private.support_bot_sessions where state='queued' and next_at<=now() order by created_at limit 5 for update skip locked loop
      tok:=encode(extensions.gen_random_bytes(24),'hex');
      update attend_private.support_bot_sessions set state='fired',fired_at=now(),attempts=attempts+1,token_hash=encode(extensions.digest(tok,'sha256'),'hex') where id=s.id;
      out_:=out_||jsonb_build_object('request',s.id,'token',tok,'fix',s.kind='fix','routine',case when s.kind='fix' then cfg->>'fixer' else cfg->>'routine' end);
    end loop;
    return out_;
  elsif p_action='fired' then
    if(p_body->>'ok')::boolean then
      update attend_private.worker_config set payload=payload||jsonb_build_object('linkedAt',now()) where key='support-bot';
    else
      update attend_private.support_bot_sessions set error=left(p_body->>'error',200),state=case when attempts>=3 then 'closed' else 'queued' end,
        closed_at=case when attempts>=3 then now() end,next_at=now()+make_interval(secs=>attempts*20) where id=(p_body->>'request')::uuid and state='fired';
      perform attend_private.ops_alert('support:link','الرد التلقائي مش قادر يبدأ / Auto-reply cannot start',coalesce(left(p_body->>'error',200),''),interval '1 hour','critical');
    end if;
    return jsonb_build_object('ok',true);
  elsif p_action<>'talk' then raise exception 'UNKNOWN_ACTION'; end if;

  act:=p_body->>'do';
  select * into s from attend_private.support_bot_sessions where id=(p_body->>'request')::uuid and token_hash=encode(extensions.digest(coalesce(p_body->>'token',''),'sha256'),'hex') and state in('fired','live') for update;
  if not found then return jsonb_build_object('state','closed'); end if;
  update attend_private.support_bot_sessions set state='live',seen_at=now() where id=s.id;

  if s.kind='fix' then
    select * into fx from attend_private.support_fixes where id=s.ref;
    if act='start' then
      if fx.kind='t' then select * into q from attend_private.tickets where id=fx.ref; end if;
      return jsonb_build_object('state','fix','area',fx.area,'summary',fx.summary,'reportedAt',fx.created_at,
        'customerErrors',coalesce((select jsonb_agg(to_jsonb(e)) from(select left(message,300) message,source,line,col,left(stack,1200) stack,page,release,left(user_agent,200) device,role,hits,last_at from attend_private.client_errors
          where q.id is not null and tenant_id=q.tenant_id and last_at>now()-interval '3 days' order by last_at desc limit 12) e),'[]'::jsonb),
        'allErrors24h',coalesce((select jsonb_agg(to_jsonb(e)) from(select left(message,300) message,source,line,left(stack,800) stack,page,release,sum(hits) hits,max(last_at) last_at from attend_private.client_errors
          where last_at>now()-interval '1 day' group by 1,2,3,4,5,6 order by max(last_at) desc limit 12) e),'[]'::jsonb),
        'openAlerts',coalesce((select jsonb_agg(jsonb_build_object('title',a.title,'body',left(a.body,300),'last',a.last_at)) from(select * from attend_private.ops_alerts where last_at>now()-interval '1 day' and key not like 'support:%' and key not like 'payment:%' order by last_at desc limit 10) a),'[]'::jsonb));
    elsif act='ping' then return jsonb_build_object('state','ok');
    elsif act='done' then
      if p_body->>'result' not in('fixed','no_bug','owner') or length(btrim(coalesce(p_body->>'answer','')))<5 then raise exception 'INVALID_INPUT'; end if;
      update attend_private.support_fixes set state=p_body->>'result',answer=left(p_body->>'answer',1500),done_at=now() where id=fx.id and state='open';
      update attend_private.support_bot_sessions set state='closed',closed_at=now() where id=s.id;
      perform attend_private.ops_alert('support:fix:'||fx.id,case p_body->>'result' when 'fixed' then 'عطل من الدعم اتصلّح / Support fault fixed' when 'no_bug' then 'بلاغ دعم اتراجع، مفيش عطل / No fault found' else 'عطل محتاج مراجعتك / Fault needs you' end,
        left(coalesce(p_body->>'ownerNote',p_body->>'answer'),500),interval '1 day',case when p_body->>'result'='owner' then 'critical' else 'info' end);
      perform attend_private.support_bot_wake(fx.kind,fx.ref);
      return jsonb_build_object('state','ok');
    end if;
    raise exception 'UNKNOWN_ACTION';
  end if;

  if s.kind='c' then select * into c from attend_private.chat_threads where id=s.ref; ln:=c.lang; nm:=c.name;
  else select * into q from attend_private.tickets where id=s.ref; end if;
  if c.id is null and q.id is null then update attend_private.support_bot_sessions set state='closed',closed_at=now() where id=s.id; return jsonb_build_object('state','closed'); end if;
  select * into mk from attend_private.support_bot_marks(s.kind,s.ref);
  if not attend_private.support_bot_on() or mk.human>greatest(s.created_at,now()-interval '30 minutes') then
    update attend_private.support_bot_sessions set state='closed',closed_at=now(),error='HUMAN' where id=s.id;
    return jsonb_build_object('state','human');
  end if;
  select ps.user_id into own from attend_private.platform_staff ps where ps.active and ps.role='platform_owner' limit 1;
  if s.kind='t' then
    select * into tn from attend_private.tenants where id=q.tenant_id;
    select m.role,m.employee_id,e.payload->>'name' into v_role,v_emp,nm from attend_private.members m left join attend_private.employees e on e.id=m.employee_id where m.tenant_id=q.tenant_id and m.user_id=q.creator_id;
  end if;

  if act in('start','wait') then
    r:=jsonb_build_object('fixes',coalesce((select jsonb_agg(jsonb_build_object('result',f.state,'answer',f.answer)) from attend_private.support_fixes f where f.kind=s.kind and f.ref=s.ref and f.state<>'open' and f.told_at is null),'[]'::jsonb));
    update attend_private.support_fixes set told_at=now() where kind=s.kind and ref=s.ref and state<>'open' and told_at is null;
    if act='start' then
      r:=r||jsonb_build_object('state','start','who',case when s.kind='c' then 'visitor' else coalesce(v_role,'unknown') end,'name',split_part(coalesce(nm,''),' ',1),'lang',ln,'page',c.page,'subject',q.subject,
        'messages',(select coalesce(jsonb_agg(jsonb_build_object('from',h.who,'body',h.body,'at',h.at) order by h.at),'[]'::jsonb) from(
          select m.at,m.body,case when m.sender='visitor' then 'customer' when m.user_id is not null then 'team' else 'you' end who from attend_private.chat_msgs m where s.kind='c' and m.thread_id=s.ref and m.sender<>'bot'
          union all select m.created_at,m.body,case when m.author='customer' then 'customer' when m.name='مساعد حضوري' then 'you' else 'team' end from attend_private.messages m where s.kind='t' and m.ticket_id=s.ref
          order by 1 desc limit 40) h));
    else
      r:=r||jsonb_build_object('messages',(select coalesce(jsonb_agg(h.body order by h.at),'[]'::jsonb) from(
          select m.at,m.body from attend_private.chat_msgs m where s.kind='c' and m.thread_id=s.ref and m.sender='visitor' and m.at>coalesce(s.cursor_at,'-infinity')
          union all select m.created_at,m.body from attend_private.messages m where s.kind='t' and m.ticket_id=s.ref and m.author='customer' and m.created_at>coalesce(s.cursor_at,'-infinity')) h));
      r:=r||jsonb_build_object('state',case when jsonb_array_length(r->'messages')>0 or jsonb_array_length(r->'fixes')>0 then 'message' else 'idle' end);
    end if;
    update attend_private.support_bot_sessions set cursor_at=mk.customer where id=s.id;
    return r;
  elsif act='say' then
    b:=btrim(coalesce(p_body->>'body',''));
    if length(b) not between 1 and 1900 then raise exception 'INVALID_MESSAGE'; end if;
    if s.said>=60 then raise exception 'RATE_LIMITED'; end if;
    update attend_private.support_bot_sessions set said=said+1 where id=s.id;
    if s.kind='c' then
      insert into attend_private.chat_msgs(thread_id,sender,author,body) values(s.ref,'staff',case when ln='en' then 'Hodoory assistant' else 'مساعد حضوري' end,b);
      update attend_private.chat_threads set status='open',staff_unread=0,last_at=now(),last_from='staff' where id=s.ref;
    else
      insert into attend_private.messages(ticket_id,user_id,author,name,body) values(s.ref,own,'support','مساعد حضوري',b);
      update attend_private.tickets set status='active' where id=s.ref;
      insert into attend_private.notices(tenant_id,user_id,title,body) values(q.tenant_id,q.creator_id,'رد الدعم الفني / Support reply',left(b,120));
    end if;
    return jsonb_build_object('state','ok');
  elsif act='facts' then
    if s.kind<>'t' or v_role is null then return jsonb_build_object('state','none','note','not signed in to a company'); end if;
    r:=jsonb_build_object('state','ok','companyActive',attend_private.is_live(q.tenant_id),'plan',tn.payload->>'plan','me',attend_private.support_person_facts(q.tenant_id,v_emp));
    if v_role in('owner','hr') then
      r:=r||jsonb_build_object('setupDone',coalesce((tn.payload->>'setupDone')::boolean,false),'subscriptionEnds',left(tn.payload->>'expiresAt',10),'billingStatus',tn.payload->>'billingStatus',
        'activeEmployees',(select count(*) from attend_private.employees e where e.tenant_id=tn.id and coalesce(e.payload->>'active','true')<>'false'),
        'branches',(select count(*) from attend_private.branches z where z.tenant_id=tn.id),
        'branchesWithoutLocation',(select count(*) from attend_private.branches z where z.tenant_id=tn.id and(z.payload->>'lat' is null or z.payload->>'lng' is null)));
      b:=btrim(coalesce(p_body->>'employee',''));
      if length(b)>=2 then
        r:=r||jsonb_build_object('employees',(select coalesce(jsonb_agg(jsonb_build_object('name',e.n)||attend_private.support_person_facts(tn.id,e.id)),'[]'::jsonb) from(
          select id,payload->>'name' n from attend_private.employees where tenant_id=tn.id and position(lower(b) in lower(coalesce(payload->>'name','')))>0 order by 2 limit 3) e));
      end if;
    end if;
    return r;
  elsif act='fix' then
    b:=btrim(coalesce(p_body->>'summary',''));
    if length(b) not between 20 and 2000 then raise exception 'INVALID_INPUT'; end if;
    if exists(select from attend_private.support_fixes where kind=s.kind and ref=s.ref and state='open') then return jsonb_build_object('state','already'); end if;
    if attend_private.rate_hit('support:fix:'||s.ref,interval '1 day')>3 or attend_private.rate_hit('support:fix',interval '1 day')>15 then act:='escalate';
    else
      insert into attend_private.support_fixes(kind,ref,area,summary) values(s.kind,s.ref,left(coalesce(p_body->>'area',''),80),b) returning * into fx;
      insert into attend_private.support_bot_sessions(kind,ref) values('fix',fx.id);
      perform attend_private.support_bot_fire();
      return jsonb_build_object('state','ok');
    end if;
  end if;
  if act='escalate' then
    b:=btrim(coalesce(p_body->>'reason',p_body->>'summary',''));
    if length(b)<5 then raise exception 'INVALID_INPUT'; end if;
    if own is not null then insert into attend_private.desk_notes(kind,ref,user_id,body) values(s.kind,s.ref,own,left('🤖 مساعد حضوري: '||b,2000)); end if;
    perform attend_private.ops_alert('support:'||s.ref,'محادثة دعم محتاجاك / Support needs you',left(coalesce(tn.payload->>'name',nm,'')||' · '||b,500),interval '10 minutes','critical');
    return jsonb_build_object('state','ok');
  elsif act='end' then
    update attend_private.support_bot_sessions set state='closed',closed_at=now() where id=s.id;
    -- A message that arrived while closing still gets an answer.
    if mk.customer>coalesce(s.cursor_at,'-infinity') then perform attend_private.support_bot_wake(s.kind,s.ref);
    elsif coalesce((p_body->>'resolved')::boolean,false) then
      if s.kind='c' then update attend_private.chat_threads set status='closed' where id=s.ref; else update attend_private.tickets set status='resolved' where id=s.ref; end if;
    end if;
    return jsonb_build_object('state','closed');
  end if;
  raise exception 'UNKNOWN_ACTION';
end$f$;

-- Which replies in a company ticket came from the assistant (the desk labels them).
create or replace function public.hodoory_support_mine(p_ticket uuid)
returns jsonb language sql stable security definer set search_path to '' as $f$
  select case when attend_private.desk_role() is null then '[]'::jsonb else coalesce((select jsonb_agg(m.id) from attend_private.messages m where m.ticket_id=p_ticket and m.author='support' and m.name='مساعد حضوري'),'[]'::jsonb) end
$f$;

-- Owner switch in the support desk.
create or replace function public.hodoory_support_auto(p_on boolean default null)
returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  if not attend_private.platform_owner_ok() then raise exception 'FORBIDDEN'; end if;
  if p_on is not null then update attend_private.worker_config set payload=payload||jsonb_build_object('on',p_on) where key='support-bot'; end if;
  return(select jsonb_build_object('on',attend_private.support_bot_on(),'linked',payload->>'linkedAt' is not null,
    'today',(select count(*) from attend_private.support_bot_sessions where kind<>'fix' and created_at>now()-interval '1 day'),
    'fixes',(select count(*) from attend_private.support_fixes where state='open')) from attend_private.worker_config where key='support-bot');
end$f$;

revoke all on function attend_private.support_bot_on(),attend_private.support_bot_marks(text,uuid),attend_private.support_bot_fire(),attend_private.support_bot_wake(text,uuid),attend_private.support_bot_on_message(),attend_private.support_bot_sweep(),attend_private.support_person_facts(uuid,uuid) from public,anon,authenticated;
revoke all on function public.hodoory_support_bot(text,jsonb),public.hodoory_support_auto(boolean),public.hodoory_support_mine(uuid) from public,anon,authenticated;
grant execute on function public.hodoory_support_bot(text,jsonb) to service_role;
grant execute on function public.hodoory_support_auto(boolean),public.hodoory_support_mine(uuid) to authenticated;
select cron.schedule('hodoory-support-bot','* * * * *','select attend_private.support_bot_sweep()');
