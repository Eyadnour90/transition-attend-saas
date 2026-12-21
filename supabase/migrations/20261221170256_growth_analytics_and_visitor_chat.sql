-- Growth: own visitor analytics (an_*), visitor support chat (chat_*), and a platform inbox for it.
-- Analytics: the page sends batches to the `track` edge function, which adds IP/device and calls
-- public.hodoory_track_service (service role only). Sessions are kept 90 days; chats 12 months after the last message.

create table if not exists attend_private.an_sessions(
  id uuid primary key,
  vid text not null,
  site text not null default 'app',
  started_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  is_new boolean not null default false,
  landing text,
  ref text,
  ref_host text,
  utm jsonb not null default '{}'::jsonb,
  click jsonb,
  channel text not null default 'link',
  lang text,
  ip text,
  country text,
  device text,
  os text,
  browser text,
  pages integer not null default 0,
  events integer not null default 0,
  dur integer not null default 0,
  scroll integer not null default 0,
  user_id uuid
);
create index if not exists an_sessions_started_idx on attend_private.an_sessions(started_at desc);
create index if not exists an_sessions_vid_idx on attend_private.an_sessions(vid,started_at desc);
create index if not exists an_sessions_ip_idx on attend_private.an_sessions(ip,started_at desc);

create table if not exists attend_private.an_events(
  id bigint generated always as identity primary key,
  session_id uuid not null references attend_private.an_sessions(id) on delete cascade,
  at timestamptz not null default now(),
  t text not null,
  n text,
  p text,
  m jsonb
);
create index if not exists an_events_session_idx on attend_private.an_events(session_id,id);
create index if not exists an_events_t_idx on attend_private.an_events(t,at desc);

alter table attend_private.an_sessions enable row level security;
alter table attend_private.an_events enable row level security;

-- Where a visit came from. Never 'direct': no referrer means an in-app browser link, a returning visitor, or a shared link.
create or replace function attend_private.an_channel(p_source text,p_click text,p_ref_host text,p_browser text,p_is_new boolean)
returns text language sql immutable set search_path to '' as $f$
  select case
    when p_click='fbclid' or lower(coalesce(p_source,'')) in('facebook','fb','meta') then case when lower(coalesce(p_source,''))in('ig','instagram')then'instagram_ads'else'facebook_ads'end
    when lower(coalesce(p_source,'')) in('ig','instagram') then 'instagram_ads'
    when p_click='ttclid' or lower(coalesce(p_source,''))='tiktok' then 'tiktok_ads'
    when p_click='ScCid' or lower(coalesce(p_source,'')) in('snap','snapchat') then 'snapchat_ads'
    when p_click in('gclid','gbraid','wbraid') or lower(coalesce(p_source,''))in('google','adwords') then 'google_ads'
    when coalesce(p_source,'')<>'' then 'campaign'
    when p_ref_host ~* '(^|\.)google\.' then 'google_search'
    when p_ref_host ~* '(^|\.)(bing|yahoo|duckduckgo|yandex|ecosia)\.' then 'search'
    when p_ref_host ~* '(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$' then 'facebook'
    when p_ref_host ~* '(^|\.)instagram\.com$' then 'instagram'
    when p_ref_host ~* '(^|\.)(tiktok\.com)$' then 'tiktok'
    when p_ref_host ~* '(^|\.)(snapchat\.com)$' then 'snapchat'
    when p_ref_host ~* '(^|\.)(youtube\.com|youtu\.be)$' then 'youtube'
    when p_ref_host ~* '(^|\.)(linkedin\.com|lnkd\.in)$' then 'linkedin'
    when p_ref_host ~* '(^|\.)(t\.co|x\.com|twitter\.com)$' then 'x'
    when p_ref_host ~* '(^|\.)(whatsapp\.com|wa\.me)$' then 'whatsapp'
    when p_ref_host ~* '(^|\.)hodoory\.com$' then 'hodoory'
    when coalesce(p_ref_host,'')<>'' then 'referral'
    when p_browser='Facebook' then 'facebook_link'
    when p_browser='Instagram' then 'instagram_link'
    when p_browser='TikTok' then 'tiktok_link'
    when p_browser='Snapchat' then 'snapchat_link'
    when not coalesce(p_is_new,false) then 'returning'
    else 'link' end
$f$;

create or replace function public.hodoory_track_service(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  sid uuid; s attend_private.an_sessions%rowtype; v_ip text:=left(coalesce(p->>'ip',''),64); n integer; e jsonb; added integer:=0; pg integer:=0;
  src text; clk text; rh text;
begin
  begin sid:=(p->>'sid')::uuid; exception when others then return jsonb_build_object('ok',false); end;
  if sid is null or coalesce(p->>'vid','')!~'^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('ok',false); end if;
  select * into s from attend_private.an_sessions where id=sid;
  if not found then
    if v_ip<>'' then
      select count(*) into n from attend_private.an_sessions z where z.ip=v_ip and started_at>now()-interval '1 hour';
      if n>=60 then return jsonb_build_object('ok',false,'reason','RATE'); end if;
    end if;
    src:=left(coalesce(p#>>'{utm,source}',''),80); clk:=nullif(left(coalesce(p#>>'{click,type}',''),10),''); rh:=lower(left(coalesce(p->>'refHost',''),120));
    insert into attend_private.an_sessions(id,vid,site,is_new,landing,ref,ref_host,utm,click,channel,lang,ip,country,device,os,browser)
    values(sid,p->>'vid',case when p->>'site'='web'then'web'else'app'end,coalesce(p->>'isNew'='true',false),left(p->>'landing',300),left(p->>'ref',300),nullif(rh,''),
      jsonb_strip_nulls(jsonb_build_object('source',nullif(src,''),'medium',nullif(left(p#>>'{utm,medium}',80),''),'campaign',nullif(left(p#>>'{utm,campaign}',120),''),'content',nullif(left(p#>>'{utm,content}',120),''),'term',nullif(left(p#>>'{utm,term}',120),''))),
      case when clk is null then null else jsonb_build_object('type',clk,'id',left(p#>>'{click,id}',200))end,
      attend_private.an_channel(src,clk,rh,left(p->>'browser',20),coalesce(p->>'isNew'='true',false)),
      left(p->>'lang',20),nullif(v_ip,''),nullif(left(p->>'cc',2),''),left(p->>'device',10),left(p->>'os',10),left(p->>'browser',20))
    on conflict(id) do nothing;
    select * into s from attend_private.an_sessions where id=sid;
  end if;
  if s.vid<>p->>'vid' then return jsonb_build_object('ok',false); end if;
  if s.events<600 then
    for e in select value from jsonb_array_elements(case when jsonb_typeof(p->'ev')='array'then p->'ev' else '[]'::jsonb end) limit 40 loop
      exit when s.events+added>=600;
      if coalesce(e->>'t','')!~'^[a-z_]{2,24}$' then continue; end if;
      insert into attend_private.an_events(session_id,t,n,p,m)values(sid,e->>'t',left(e->>'n',80),left(e->>'p',200),case when jsonb_typeof(e->'m')='object' and length((e->'m')::text)<=600 then e->'m' end);
      added:=added+1; if e->>'t'='page' then pg:=pg+1; end if;
    end loop;
  end if;
  update attend_private.an_sessions set last_at=now(),events=events+added,pages=pages+pg,
    dur=greatest(dur,least(case when p->>'dur'~'^[0-9]{1,6}$'then(p->>'dur')::integer else 0 end,86400)),scroll=greatest(scroll,least(case when p->>'scroll'~'^[0-9]{1,3}$'then(p->>'scroll')::integer else 0 end,100))
  where id=sid;
  return jsonb_build_object('ok',true,'added',added);
end$f$;
revoke all on function public.hodoory_track_service(jsonb) from public,anon,authenticated;
grant execute on function public.hodoory_track_service(jsonb) to service_role;

-- Platform owner: a short summary until the analytics dashboard exists.
create or replace function public.hodoory_an_summary(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare d integer:=greatest(1,least(coalesce(p_days,7),90)); since timestamptz;
begin
  if not exists(select from attend_private.platform_staff where user_id=auth.uid() and active and role='platform_owner') then raise exception 'FORBIDDEN'; end if;
  since:=now()-make_interval(days=>d);
  return jsonb_build_object(
    'days',d,
    'sessions',(select count(*) from attend_private.an_sessions where started_at>=since),
    'visitors',(select count(distinct vid) from attend_private.an_sessions where started_at>=since),
    'channels',coalesce((select jsonb_object_agg(channel,c) from(select channel,count(*) c from attend_private.an_sessions where started_at>=since group by 1)x),'{}'::jsonb),
    'devices',coalesce((select jsonb_object_agg(device,c) from(select coalesce(device,'?')device,count(*) c from attend_private.an_sessions where started_at>=since group by 1)x),'{}'::jsonb),
    'actions',coalesce((select jsonb_object_agg(k,c) from(select t||coalesce(':'||n,'') k,count(*) c from attend_private.an_events where at>=since and t<>'page' group by 1 order by 2 desc limit 30)x),'{}'::jsonb)
  );
end$f$;
revoke all on function public.hodoory_an_summary(integer) from public,anon;
grant execute on function public.hodoory_an_summary(integer) to authenticated;

-- Visitor support chat (signed-out visitors on app.hodoory.com).
create table if not exists attend_private.chat_threads(
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,
  name text not null,
  email text,
  phone text,
  lang text not null default 'ar',
  page text,
  vid text,
  ip text,
  status text not null default 'open' check(status in('open','closed')),
  staff_unread integer not null default 0,
  last_at timestamptz not null default now(),
  last_from text not null default 'visitor',
  last_push_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_threads_last_idx on attend_private.chat_threads(last_at desc);
create table if not exists attend_private.chat_msgs(
  id bigint generated always as identity primary key,
  thread_id uuid not null references attend_private.chat_threads(id) on delete cascade,
  sender text not null check(sender in('visitor','staff','bot')),
  author text,
  body text not null check(length(body) between 1 and 2000),
  at timestamptz not null default now()
);
create index if not exists chat_msgs_thread_idx on attend_private.chat_msgs(thread_id,id);
alter table attend_private.chat_threads enable row level security;
alter table attend_private.chat_msgs enable row level security;

create or replace function attend_private.request_ip()
returns text language plpgsql stable set search_path to '' as $f$
declare hdr jsonb;
begin
  begin hdr:=nullif(current_setting('request.headers',true),'')::jsonb; exception when others then hdr:=null; end;
  return nullif(btrim(split_part(coalesce(hdr->>'cf-connecting-ip',hdr->>'x-forwarded-for',''),',',1)),'');
end$f$;

-- One hit on a rate bucket; returns the hits in the current window.
create or replace function attend_private.rate_hit(p_key text,p_window interval)
returns integer language plpgsql set search_path to '' as $f$
declare n integer;
begin
  insert into attend_private.portal_rate_limits values(p_key,1,now()+p_window)
  on conflict(key) do update set hits=case when attend_private.portal_rate_limits.expires_at<now() then 1 else attend_private.portal_rate_limits.hits+1 end,
    expires_at=case when attend_private.portal_rate_limits.expires_at<now() then now()+p_window else attend_private.portal_rate_limits.expires_at end
  returning hits into n;
  return n;
end$f$;

-- Push to platform staff about a visitor chat; at most once every 2 minutes per thread while nobody replied.
create or replace function attend_private.chat_notify(p_thread uuid)
returns void language plpgsql security definer set search_path to '' as $f$
declare th attend_private.chat_threads%rowtype;
begin
  select * into th from attend_private.chat_threads where id=p_thread;
  if not found or (th.last_push_at is not null and th.last_push_at>now()-interval '2 minutes') then return; end if;
  insert into attend_private.push_jobs(user_id,title,body,path)
  select ps.user_id,'محادثة دعم من زائر / Visitor chat',left(th.name,60),'/?chat='||th.id
  from attend_private.platform_staff ps where ps.active and ps.role in('platform_owner','support');
  update attend_private.chat_threads set last_push_at=now() where id=p_thread;
end$f$;

create or replace function attend_private.chat_view(p_thread uuid,p_after bigint)
returns jsonb language sql stable set search_path to '' as $f$
  select jsonb_build_object('id',t.id,'status',t.status,'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'from',m.sender,'author',case when m.sender='visitor'then null else coalesce(m.author,'فريق حضوري')end,'body',m.body,'at',m.at)order by m.id)
    from attend_private.chat_msgs m where m.thread_id=t.id and m.id>coalesce(p_after,0)),'[]'::jsonb))
  from attend_private.chat_threads t where t.id=p_thread
$f$;

create or replace function public.hodoory_chat_start(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare v_ip text:=attend_private.request_ip(); nm text:=btrim(coalesce(p->>'name','')); em text:=lower(btrim(coalesce(p->>'email',''))); ph text:=btrim(coalesce(p->>'phone',''));
  body text:=btrim(coalesce(p->>'body','')); ln text:=case when p->>'lang'='en'then'en'else'ar'end; tok text; tid uuid; v text:=p->>'vid';
begin
  if length(nm) not between 2 and 80 then raise exception 'NAME_REQUIRED'; end if;
  if em<>'' and (length(em)>160 or em!~'^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'INVALID_EMAIL'; end if;
  ph:=regexp_replace(ph,'[^0-9+]','','g');
  if ph<>'' and length(ph) not between 7 and 16 then raise exception 'INVALID_PHONE'; end if;
  if em='' and ph='' then raise exception 'CONTACT_REQUIRED'; end if;
  if length(body) not between 2 and 2000 then raise exception 'INVALID_MESSAGE'; end if;
  if attend_private.rate_hit('chat:ip:'||coalesce(v_ip,'unknown'),interval '1 hour')>5 then raise exception 'RATE_LIMITED'; end if;
  if attend_private.rate_hit('chat:all',interval '1 day')>400 then raise exception 'RATE_LIMITED'; end if;
  if v is null or v!~'^[A-Za-z0-9_-]{8,64}$' then
    select s.vid into v from attend_private.an_sessions s where v_ip is not null and s.ip=v_ip and s.started_at>now()-interval '2 hours' order by s.last_at desc limit 1;
  end if;
  tok:=encode(extensions.gen_random_bytes(24),'hex');
  insert into attend_private.chat_threads(token_hash,name,email,phone,lang,page,vid,ip,staff_unread,last_from)
  values(encode(extensions.digest(tok,'sha256'),'hex'),nm,nullif(em,''),nullif(ph,''),ln,left(p->>'page',200),v,v_ip,1,'visitor') returning id into tid;
  insert into attend_private.chat_msgs(thread_id,sender,body)values(tid,'visitor',body);
  insert into attend_private.chat_msgs(thread_id,sender,author,body)values(tid,'bot','حضوري',case when ln='en'
    then 'Thanks '||nm||'! Your message reached the Hodoory team. We usually reply within a few minutes during working hours, and you can keep this window open or come back later.'
    else 'أهلًا '||nm||'، رسالتك وصلت لفريق حضوري. بنرد عادةً خلال دقايق في مواعيد العمل، وتقدر تسيب النافذة مفتوحة أو ترجع لها بعدين.' end);
  perform attend_private.chat_notify(tid);
  return jsonb_build_object('id',tid,'token',tok)||jsonb_build_object('chat',attend_private.chat_view(tid,0));
end$f$;

create or replace function public.hodoory_chat_send(p_id uuid,p_token text,p_body text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare b text:=btrim(coalesce(p_body,'')); th attend_private.chat_threads%rowtype;
begin
  select * into th from attend_private.chat_threads where id=p_id and token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex');
  if not found then raise exception 'NOT_FOUND'; end if;
  if length(b) not between 1 and 2000 then raise exception 'INVALID_MESSAGE'; end if;
  if attend_private.rate_hit('chat:t:'||p_id,interval '10 minutes')>20 then raise exception 'RATE_LIMITED'; end if;
  insert into attend_private.chat_msgs(thread_id,sender,body)values(p_id,'visitor',b);
  update attend_private.chat_threads set status='open',staff_unread=staff_unread+1,last_at=now(),last_from='visitor' where id=p_id;
  perform attend_private.chat_notify(p_id);
  return jsonb_build_object('ok',true);
end$f$;

create or replace function public.hodoory_chat_poll(p_id uuid,p_token text,p_after bigint default 0)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not exists(select from attend_private.chat_threads where id=p_id and token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex')) then raise exception 'NOT_FOUND'; end if;
  return attend_private.chat_view(p_id,p_after);
end$f$;
revoke all on function public.hodoory_chat_start(jsonb) from public;
revoke all on function public.hodoory_chat_send(uuid,text,text) from public;
revoke all on function public.hodoory_chat_poll(uuid,text,bigint) from public;
grant execute on function public.hodoory_chat_start(jsonb) to anon,authenticated;
grant execute on function public.hodoory_chat_send(uuid,text,text) to anon,authenticated;
grant execute on function public.hodoory_chat_poll(uuid,text,bigint) to anon,authenticated;

-- Platform staff inbox for visitor chats (until support.hodoory.com exists).
create or replace function public.hodoory_visitor_chats(p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare me text; tid uuid; b text; nm text; th attend_private.chat_threads%rowtype; ses jsonb;
begin
  select role into me from attend_private.platform_staff where user_id=auth.uid() and active and role in('platform_owner','support');
  if me is null then raise exception 'FORBIDDEN'; end if;
  if p_action='inbox' then
    return jsonb_build_object('threads',coalesce((select jsonb_agg(x order by x->>'lastAt' desc) from(
      select jsonb_build_object('id',t.id,'name',t.name,'status',t.status,'unread',t.staff_unread,'lastAt',t.last_at,'lastFrom',t.last_from,
        'last',(select left(m.body,90) from attend_private.chat_msgs m where m.thread_id=t.id and m.sender<>'bot' order by m.id desc limit 1)) x
      from attend_private.chat_threads t order by t.last_at desc limit 200)q),'[]'::jsonb),
      'unread',(select count(*) from attend_private.chat_threads where staff_unread>0));
  end if;
  tid:=nullif(p_body->>'id','')::uuid;
  select * into th from attend_private.chat_threads where id=tid;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_action='thread' then
    update attend_private.chat_threads set staff_unread=0 where id=tid;
    select jsonb_build_object('channel',s.channel,'landing',s.landing,'device',s.device,'os',s.os,'browser',s.browser,'country',s.country,'utm',s.utm,'startedAt',s.started_at,'visits',(select count(*) from attend_private.an_sessions z where z.vid=th.vid))
      into ses from attend_private.an_sessions s where th.vid is not null and s.vid=th.vid order by s.started_at asc limit 1;
    return jsonb_build_object('thread',jsonb_build_object('id',th.id,'name',th.name,'email',th.email,'phone',th.phone,'lang',th.lang,'page',th.page,'status',th.status,'createdAt',th.created_at,'visit',ses))
      ||attend_private.chat_view(tid,0);
  elsif p_action='reply' then
    b:=btrim(coalesce(p_body->>'body',''));
    if length(b) not between 1 and 2000 then raise exception 'INVALID_MESSAGE'; end if;
    nm:=case when th.lang='en'then'Hodoory team'else'فريق حضوري'end;
    insert into attend_private.chat_msgs(thread_id,sender,author,body)values(tid,'staff',nm,b);
    update attend_private.chat_threads set status='open',staff_unread=0,last_at=now(),last_from='staff',last_push_at=null where id=tid;
    return jsonb_build_object('ok',true);
  elsif p_action in('close','open') then
    update attend_private.chat_threads set status=case when p_action='close'then'closed'else'open'end,staff_unread=0 where id=tid;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'UNKNOWN_ACTION';
end$f$;
revoke all on function public.hodoory_visitor_chats(text,jsonb) from public,anon;
grant execute on function public.hodoory_visitor_chats(text,jsonb) to authenticated;

-- Retention: visits 90 days, visitor chats 12 months after the last message.
create or replace function attend_private.growth_cleanup()
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare a integer; c integer;
begin
  delete from attend_private.an_sessions where last_at<now()-interval '90 days'; get diagnostics a=row_count;
  delete from attend_private.chat_threads where last_at<now()-interval '12 months'; get diagnostics c=row_count;
  return jsonb_build_object('sessions',a,'chats',c);
end$f$;
select cron.schedule('hodoory-growth-cleanup','41 2 * * *','select attend_private.growth_cleanup()');