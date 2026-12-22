-- Analytics dashboard (hodoory.com/admin), same idea as Dawami's www.dwaami.com/admin.
-- 1) Who may read it: the platform owner, plus accounts listed in attend_private.analytics_viewers.
-- 2) Where a visitor is: attend_private.geo_ip (DB-IP Lite, loaded monthly by .github/workflows/geoip.yml);
--    the IP never leaves the database. New visits get country/region/city when they start.
-- 3) Leads: every signup attempt is copied to attend_private.an_leads (no password, no token) so the people who
--    started paying but did not finish can be contacted for 30 days, then the row is deleted (hodoory-leads-cleanup).
--    The 24-hour deletion of the signup itself (with the password hash) is unchanged.
-- 4) The app sends a short prefix of sha256(enrollment token) with the signup_start event, which links a visit and
--    its ad campaign to the signup and to the payment.

create table if not exists attend_private.analytics_viewers(
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table attend_private.analytics_viewers enable row level security;
revoke all on attend_private.analytics_viewers from public,anon,authenticated;

create or replace function attend_private.analytics_ok()
returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce(auth.uid() is not null and (
    exists(select from attend_private.platform_staff where user_id=auth.uid() and active and role='platform_owner')
    or exists(select from attend_private.analytics_viewers where user_id=auth.uid())),false)
$f$;
revoke all on function attend_private.analytics_ok() from public,anon,authenticated;

-- IP location -------------------------------------------------------------------------------
create table if not exists attend_private.geo_ip(
  ip_from inet not null,
  ip_to inet not null,
  country text not null,
  region text,
  city text
);
create index if not exists geo_ip_from_idx on attend_private.geo_ip(ip_from);
alter table attend_private.geo_ip enable row level security;
revoke all on attend_private.geo_ip from public,anon,authenticated;

create or replace function attend_private.geo_lookup(p_ip inet)
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce((select jsonb_build_object('country',g.country,'region',g.region,'city',g.city)
    from (select * from attend_private.geo_ip where ip_from<=p_ip and family(ip_from)=family(p_ip) order by ip_from desc limit 1) g
    where g.ip_to>=p_ip),'{}'::jsonb)
$f$;
revoke all on function attend_private.geo_lookup(inet) from public,anon,authenticated;

alter table attend_private.an_sessions add column if not exists region text;
alter table attend_private.an_sessions add column if not exists city text;
create index if not exists an_sessions_site_started_idx on attend_private.an_sessions(site,started_at desc);
create index if not exists an_events_eh_idx on attend_private.an_events((m->>'eh')) where t='signup_start';

create or replace function public.hodoory_track_service(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  sid uuid; s attend_private.an_sessions%rowtype; v_ip text:=left(coalesce(p->>'ip',''),64); n integer; e jsonb; added integer:=0; pg integer:=0;
  src text; clk text; rh text; geo jsonb:='{}'::jsonb;
begin
  begin sid:=(p->>'sid')::uuid; exception when others then return jsonb_build_object('ok',false); end;
  if sid is null or coalesce(p->>'vid','')!~'^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('ok',false); end if;
  select * into s from attend_private.an_sessions where id=sid;
  if not found then
    if v_ip<>'' then
      select count(*) into n from attend_private.an_sessions z where z.ip=v_ip and started_at>now()-interval '1 hour';
      if n>=60 then return jsonb_build_object('ok',false,'reason','RATE'); end if;
      begin geo:=attend_private.geo_lookup(v_ip::inet); exception when others then geo:='{}'::jsonb; end;
    end if;
    src:=left(coalesce(p#>>'{utm,source}',''),80); clk:=nullif(left(coalesce(p#>>'{click,type}',''),10),''); rh:=lower(left(coalesce(p->>'refHost',''),120));
    insert into attend_private.an_sessions(id,vid,site,is_new,landing,ref,ref_host,utm,click,channel,lang,ip,country,region,city,device,os,browser)
    values(sid,p->>'vid',case when p->>'site'='web'then'web'else'app'end,coalesce(p->>'isNew'='true',false),left(p->>'landing',300),left(p->>'ref',300),nullif(rh,''),
      jsonb_strip_nulls(jsonb_build_object('source',nullif(src,''),'medium',nullif(left(p#>>'{utm,medium}',80),''),'campaign',nullif(left(p#>>'{utm,campaign}',120),''),'content',nullif(left(p#>>'{utm,content}',120),''),'term',nullif(left(p#>>'{utm,term}',120),''))),
      case when clk is null then null else jsonb_build_object('type',clk,'id',left(p#>>'{click,id}',200))end,
      attend_private.an_channel(src,clk,rh,left(p->>'browser',20),coalesce(p->>'isNew'='true',false)),
      left(p->>'lang',20),nullif(v_ip,''),coalesce(nullif(left(p->>'cc',2),''),geo->>'country'),left(geo->>'region',80),left(geo->>'city',80),left(p->>'device',10),left(p->>'os',10),left(p->>'browser',20))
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

-- Leads (signup attempts) -------------------------------------------------------------------
create table if not exists attend_private.an_leads(
  id uuid primary key,
  email text not null,
  name text,
  company text,
  phone text,
  city text,
  plan text,
  eh text,
  attempts integer not null default 0,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  paid_at timestamptz,
  tenant_id uuid
);
create index if not exists an_leads_email_idx on attend_private.an_leads(lower(email),last_at desc);
create index if not exists an_leads_eh_idx on attend_private.an_leads(eh);
alter table attend_private.an_leads enable row level security;
revoke all on attend_private.an_leads from public,anon,authenticated;

create table if not exists attend_private.lead_notes(
  email text primary key,
  contacted boolean not null default false,
  note text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table attend_private.lead_notes enable row level security;
revoke all on attend_private.lead_notes from public,anon,authenticated;

create or replace function attend_private.an_lead_from_signup()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  insert into attend_private.an_leads(id,email,name,company,phone,city,plan,eh,created_at,last_at,paid_at,tenant_id,status)
  values(new.id,lower(new.email),new.profile->>'name',new.profile->>'company',new.profile->>'phone',new.profile->>'city',new.profile->>'plan',left(new.token_hash,16),new.created_at,new.created_at,new.paid_at,new.tenant_id,
    case when new.paid_at is not null then 'paid' else 'pending' end)
  on conflict(id) do update set paid_at=coalesce(excluded.paid_at,attend_private.an_leads.paid_at),tenant_id=coalesce(excluded.tenant_id,attend_private.an_leads.tenant_id),
    status=case when excluded.paid_at is not null then 'paid' else attend_private.an_leads.status end,
    last_at=case when excluded.paid_at is not null then greatest(attend_private.an_leads.last_at,excluded.paid_at) else attend_private.an_leads.last_at end;
  return new;
end$f$;
revoke all on function attend_private.an_lead_from_signup() from public,anon,authenticated;
drop trigger if exists an_lead_from_signup on attend_private.signups;
create trigger an_lead_from_signup after insert or update of paid_at,tenant_id on attend_private.signups for each row execute function attend_private.an_lead_from_signup();

create or replace function attend_private.an_lead_from_attempt()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if new.signup_id is null then return new; end if;
  update attend_private.an_leads set
    attempts=case when tg_op='INSERT' then attempts+1 else attempts end,
    last_at=greatest(last_at,coalesce(new.applied_at,new.created_at)),
    status=case when status='paid' or new.state='confirmed' then 'paid' when new.state in('failed','expired') then 'failed' when new.state in('review','reversed') then 'review' else 'pending' end
  where id=new.signup_id;
  return new;
end$f$;
revoke all on function attend_private.an_lead_from_attempt() from public,anon,authenticated;
drop trigger if exists an_lead_from_attempt on attend_private.billing_attempts;
create trigger an_lead_from_attempt after insert or update of state on attend_private.billing_attempts for each row execute function attend_private.an_lead_from_attempt();

insert into attend_private.an_leads(id,email,name,company,phone,city,plan,eh,created_at,last_at,paid_at,tenant_id,status,attempts)
select s.id,lower(s.email),s.profile->>'name',s.profile->>'company',s.profile->>'phone',s.profile->>'city',s.profile->>'plan',left(s.token_hash,16),s.created_at,
  greatest(s.created_at,coalesce((select max(coalesce(a.applied_at,a.created_at)) from attend_private.billing_attempts a where a.signup_id=s.id),s.created_at)),
  s.paid_at,s.tenant_id,case when s.paid_at is not null then 'paid' else 'pending' end,(select count(*) from attend_private.billing_attempts a where a.signup_id=s.id)
from attend_private.signups s on conflict(id) do nothing;

create or replace function attend_private.leads_cleanup()
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare n integer;
begin
  delete from attend_private.an_leads where paid_at is null and last_at<now()-interval '30 days';
  get diagnostics n=row_count;
  delete from attend_private.lead_notes l where not exists(select from attend_private.an_leads x where lower(x.email)=l.email and x.paid_at is null);
  return jsonb_build_object('deleted',n);
end$f$;
revoke all on function attend_private.leads_cleanup() from public,anon,authenticated;
select cron.schedule('hodoory-leads-cleanup','47 2 * * *','select attend_private.leads_cleanup()');

-- Dashboard reads -----------------------------------------------------------------------------
create or replace function public.hodoory_an_whoami()
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not attend_private.analytics_ok() then return jsonb_build_object('ok',false); end if;
  return jsonb_build_object('ok',true,'email',(select email from auth.users where id=auth.uid()));
end$f$;

-- A visitor (vid) "paid" when a signup they started was paid.
create or replace function attend_private.an_vid_paid(p_vid text)
returns boolean language sql stable security definer set search_path to '' as $f$
  select exists(select from attend_private.an_events e join attend_private.an_sessions s on s.id=e.session_id
    join attend_private.an_leads l on l.eh=e.m->>'eh' and l.paid_at is not null
    where s.vid=p_vid and e.t='signup_start')
$f$;
revoke all on function attend_private.an_vid_paid(text) from public,anon,authenticated;

-- Website clicks that mean "wants to see the system".
create or replace function attend_private.an_is_try(p_t text,p_n text)
returns boolean language sql immutable set search_path to '' as $f$
  select p_t='click' and (coalesce(p_n,'') like 'visit\_system%' or coalesce(p_n,'') like 'start\_%')
$f$;

create or replace function public.hodoory_an_traffic(p_site text,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare tz text:='Africa/Cairo'; vf timestamptz; vt timestamptz; pf timestamptz; v_site text:=case when p_site='web' then 'web' else 'app' end; r jsonb;
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'INVALID_RANGE'; end if;
  vf:=p_from::timestamp at time zone tz; vt:=(p_to+1)::timestamp at time zone tz; pf:=vf-(vt-vf);
  with s as (select * from attend_private.an_sessions where site=v_site and started_at>=vf and started_at<vt),
  ev as (select e.*,s.vid from attend_private.an_events e join s on s.id=e.session_id),
  tried as (select distinct vid from ev where (v_site='web' and attend_private.an_is_try(ev.t,ev.n)) or (v_site='app' and ev.t='view' and ev.n='register')),
  sg as (select distinct s2.vid,e2.m->>'eh' eh from attend_private.an_events e2 join attend_private.an_sessions s2 on s2.id=e2.session_id
         where e2.t='signup_start' and e2.at>=vf and s2.vid in(select vid from s)),
  paid as (select distinct sg.vid from sg join attend_private.an_leads l on l.eh=sg.eh and l.paid_at is not null)
  select jsonb_build_object(
    'kpi',jsonb_build_object(
      'visitors',(select count(distinct vid) from s),
      'prevVisitors',(select count(distinct vid) from attend_private.an_sessions where site=v_site and started_at>=pf and started_at<vf),
      'sessions',(select count(*) from s),
      'prevSessions',(select count(*) from attend_private.an_sessions where site=v_site and started_at>=pf and started_at<vf),
      'newVisitors',(select count(distinct vid) from s where is_new),
      'pageviews',(select coalesce(sum(greatest(pages,1)),0) from s),
      'avgDuration',(select coalesce(round(avg(dur)),0) from s),
      'bounce',(select case when count(*)=0 then 0 else round(100.0*count(*) filter(where pages<=1 and dur<15)/count(*)) end from s),
      'live',(select count(distinct vid) from attend_private.an_sessions where site=v_site and last_at>now()-interval '5 minutes')),
    'daily',(select coalesce(jsonb_agg(jsonb_build_object('d',g.day::date,'v',(select count(distinct vid) from s where (s.started_at at time zone tz)::date=g.day::date),'s',(select count(*) from s where (s.started_at at time zone tz)::date=g.day::date)) order by g.day),'[]') from generate_series(p_from,p_to,interval '1 day') g(day)),
    'hours',(select coalesce(jsonb_agg(jsonb_build_object('h',h,'n',n)),'[]') from (select extract(hour from started_at at time zone tz)::int h,count(*) n from s group by 1) x),
    'sources',(select coalesce(jsonb_agg(jsonb_build_object('k',channel,'n',n) order by n desc),'[]') from (select channel,count(*) n from s group by 1) x),
    'campaigns',(select coalesce(jsonb_agg(c order by (c->>'visits')::int desc),'[]') from (
       select jsonb_build_object('source',coalesce(s.utm->>'source',s.channel),'campaign',s.utm->>'campaign','content',s.utm->>'content',
         'visits',count(*),'visitors',count(distinct s.vid),
         'tried',count(distinct s.vid) filter(where s.vid in(select vid from tried)),
         'signups',count(distinct s.vid) filter(where s.vid in(select vid from sg)),
         'paid',count(distinct s.vid) filter(where s.vid in(select vid from paid))) c
       from s where s.utm ? 'source' or s.click is not null or s.channel like '%\_ads' group by coalesce(s.utm->>'source',s.channel),s.utm->>'campaign',s.utm->>'content') x),
    'countries',(select coalesce(jsonb_agg(jsonb_build_object('k',country,'n',n) order by n desc),'[]') from (select coalesce(country,'') country,count(distinct vid) n from s group by 1) x),
    'cities',(select coalesce(jsonb_agg(jsonb_build_object('k',city,'c',country,'n',n) order by n desc),'[]') from (select city,country,count(distinct vid) n from s where city is not null group by 1,2) x),
    'devices',(select coalesce(jsonb_agg(jsonb_build_object('k',device,'n',n) order by n desc),'[]') from (select coalesce(device,'') device,count(distinct vid) n from s group by 1) x),
    'browsers',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'n',n) order by n desc),'[]') from (select coalesce(browser,'')||' · '||coalesce(os,'') k,count(distinct vid) n from s group by 1) x),
    'pages',(select coalesce(jsonb_agg(jsonb_build_object('k',p,'n',n) order by n desc),'[]') from (select coalesce(nullif(p,''),'/') p,count(distinct session_id) n from ev where t='page' group by 1 order by 2 desc limit 15) x),
    'actions',(select coalesce(jsonb_agg(jsonb_build_object('t',t,'k',k,'v',v) order by v desc),'[]') from (
       select ev.t,case when ev.t in('click','view') then coalesce(ev.n,'') else '' end k,count(distinct vid) v from ev where ev.t<>'page' group by 1,2) x),
    'scroll',(select jsonb_build_object('s25',count(*) filter(where scroll>=25),'s50',count(*) filter(where scroll>=50),'s75',count(*) filter(where scroll>=75),'s100',count(*) filter(where scroll>=95)) from s),
    'funnel',jsonb_build_object('visitors',(select count(distinct vid) from s),'scrolled',(select count(distinct vid) from s where scroll>=50),
      'tried',(select count(*) from tried),'signups',(select count(distinct vid) from sg),'paid',(select count(*) from paid))
  ) into r;
  return r;
end$f$;

create or replace function public.hodoory_an_visits(p_site text,p_from date,p_to date,p_q text default '',p_limit integer default 50,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare tz text:='Africa/Cairo'; vf timestamptz; vt timestamptz; q text:=lower(trim(coalesce(p_q,''))); v_site text:=case when p_site='web' then 'web' else 'app' end;
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  vf:=p_from::timestamp at time zone tz; vt:=(p_to+1)::timestamp at time zone tz;
  return (with s as (
      select * from attend_private.an_sessions x where x.site=v_site and x.started_at>=vf and x.started_at<vt
        and (q='' or coalesce(x.ip,'') like q||'%' or lower(concat_ws(' ',x.country,x.region,x.city,x.channel,x.utm->>'source',x.utm->>'campaign',x.utm->>'content',x.device,x.browser,x.os,x.landing)) like '%'||q||'%')),
    pg as (select * from s order by started_at desc limit least(greatest(coalesce(p_limit,50),1),200) offset greatest(coalesce(p_offset,0),0))
    select jsonb_build_object('total',(select count(*) from s),'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'at',p.started_at,'last',p.last_at,'ip',p.ip,'country',p.country,'city',p.city,'device',p.device,'browser',p.browser,'os',p.os,
      'source',p.channel,'campaign',p.utm->>'campaign','content',p.utm->>'content','landing',p.landing,'ref',p.ref_host,'pages',p.pages,'scroll',p.scroll,'dur',p.dur,'new',p.is_new,
      'tried',exists(select from attend_private.an_events e where e.session_id=p.id and attend_private.an_is_try(e.t,e.n)),
      'register',exists(select from attend_private.an_events e where e.session_id=p.id and e.t='view' and e.n='register'),
      'chat',exists(select from attend_private.an_events e where e.session_id=p.id and e.t in('chat_open','chat_start')),
      'form',exists(select from attend_private.an_events e where e.session_id=p.id and e.t='contact_submit'),
      'tour',exists(select from attend_private.an_events e where e.session_id=p.id and e.t='tour'),
      'login',exists(select from attend_private.an_events e where e.session_id=p.id and e.t='login'),
      'signup',exists(select from attend_private.an_events e where e.session_id=p.id and e.t='signup_start'),
      'paid',exists(select from attend_private.an_events e join attend_private.an_leads l on l.eh=e.m->>'eh' and l.paid_at is not null where e.session_id=p.id and e.t='signup_start'),
      'customer',(select l.company from attend_private.an_events e join attend_private.an_sessions s2 on s2.id=e.session_id
          join attend_private.an_leads l on l.eh=e.m->>'eh' and l.paid_at is not null
          where s2.vid=p.vid and e.t='signup_start' and e.session_id<>p.id and l.paid_at<p.started_at order by l.paid_at desc limit 1)
    ) order by p.started_at desc) from pg p),'[]'::jsonb)));
end$f$;

create or replace function public.hodoory_an_session(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare s attend_private.an_sessions%rowtype;
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  select * into s from attend_private.an_sessions where id=p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object(
    'session',jsonb_build_object('id',s.id,'site',s.site,'started_at',s.started_at,'last_at',s.last_at,'ip',s.ip,'country',s.country,'region',s.region,'city',s.city,
      'device',s.device,'os',s.os,'browser',s.browser,'lang',s.lang,'source',s.channel,'utm',s.utm,'click_type',s.click->>'type','ref_host',s.ref_host,'landing',s.landing,
      'duration_s',s.dur,'max_scroll',s.scroll,'pages',s.pages,'new',s.is_new),
    'events',(select coalesce(jsonb_agg(jsonb_build_object('at',e.at,'t',e.t,'n',e.n,'p',e.p,'m',e.m - 'eh') order by e.id),'[]') from (select * from attend_private.an_events where session_id=s.id order by id limit 300) e),
    'lead',(select jsonb_build_object('company',l.company,'name',l.name,'paid',l.paid_at is not null) from attend_private.an_events e join attend_private.an_leads l on l.eh=e.m->>'eh'
            where e.session_id=s.id and e.t='signup_start' order by e.id desc limit 1),
    'chats',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'at',c.created_at) order by c.created_at desc),'[]') from attend_private.chat_threads c where c.vid=s.vid),
    'others',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'at',o.started_at,'site',o.site,'source',o.channel,'pages',o.pages) order by o.started_at desc),'[]')
              from (select * from attend_private.an_sessions where vid=s.vid and id<>s.id order by started_at desc limit 30) o));
end$f$;

create or replace function attend_private.an_company_status(p jsonb)
returns text language sql immutable set search_path to '' as $f$
  select case when p->>'billingStatus'='exempt' or coalesce(p->>'special','')='true' then 'special'
    when p ? 'cancelledAt' and coalesce((p->>'expiresAt')::timestamptz,now())>now() then 'cancelled'
    when coalesce((p->>'expiresAt')::timestamptz,now()-interval '1 day')<now() then 'expired'
    when p->>'billingStatus'='trial' then 'trial'
    when p->>'billingStatus'='active' then 'active'
    else coalesce(p->>'billingStatus','pending') end
$f$;

create or replace function public.hodoory_an_system(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare tz text:='Africa/Cairo'; vf timestamptz; vt timestamptz; today date:=(now() at time zone 'Africa/Cairo')::date; r jsonb;
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'INVALID_RANGE'; end if;
  vf:=p_from::timestamp at time zone tz; vt:=(p_to+1)::timestamp at time zone tz;
  with co as (
      select t.id,t.created_at,t.payload,attend_private.an_company_status(t.payload) st,
        coalesce(t.payload->>'plan','standard') plan,
        exists(select from attend_private.internal_companies i where i.tenant_id=t.id) internal
      from attend_private.tenants t where coalesce(t.payload->>'qa','')<>'true'),
    paid as (select a.*,(coalesce(a.applied_at,a.created_at) at time zone tz)::date d from attend_private.billing_attempts a where a.state='confirmed'),
    ld as (select * from attend_private.an_leads where email not like '%@hodoory.test')
  select jsonb_build_object(
    'revenue',jsonb_build_object(
      'period',(select coalesce(sum(amount_minor),0)/100.0 from paid where coalesce(applied_at,created_at)>=vf and coalesce(applied_at,created_at)<vt),
      'today',(select coalesce(sum(amount_minor),0)/100.0 from paid where d=today),
      'month',(select coalesce(sum(amount_minor),0)/100.0 from paid where date_trunc('month',d)=date_trunc('month',today)),
      'all',(select coalesce(sum(amount_minor),0)/100.0 from paid)),
    'mrr',(select coalesce(sum(attend_private.plan_price(plan)),0)/100.0 from co where st='active' and not internal),
    'signups',jsonb_build_object(
      'started',(select count(*) from ld where created_at>=vf and created_at<vt),
      'paid',(select count(*) from ld where paid_at>=vf and paid_at<vt),
      'failed',(select count(*) from ld where created_at>=vf and created_at<vt and paid_at is null and status='failed'),
      'abandoned',(select count(*) from ld where created_at>=vf and created_at<vt and paid_at is null and status<>'failed' and last_at<now()-interval '30 minutes')),
    'tenants',jsonb_build_object(
      'trial',(select count(*) from co where st='trial'),'active',(select count(*) from co where st='active'),
      'cancelled',(select count(*) from co where st='cancelled'),'expired',(select count(*) from co where st='expired'),
      'special',(select count(*) from co where st='special' or internal),
      'premium',(select count(*) from co where plan='premium' and st in('trial','active','cancelled')),
      'standard',(select count(*) from co where plan<>'premium' and st in('trial','active','cancelled'))),
    'trialConversion',jsonb_build_object(
      'ended',(select count(*) from attend_private.trial_claims c where c.ends_at<now()),
      'converted',(select count(distinct c.tenant_id) from attend_private.trial_claims c join paid p on p.tenant_id=c.tenant_id and p.purpose='renew' where c.ends_at<now())),
    'usage',jsonb_build_object(
      'employees',(select count(*) from attend_private.employees e join co on co.id=e.tenant_id),
      'checkinsToday',(select count(*) from attend_private.records r join co on co.id=r.tenant_id where r.day=today)),
    'daily',(select coalesce(jsonb_agg(jsonb_build_object('d',g.day::date,
        'started',(select count(*) from ld where (ld.created_at at time zone tz)::date=g.day::date),
        'paid',(select count(*) from ld where (ld.paid_at at time zone tz)::date=g.day::date),
        'revenue',(select coalesce(sum(amount_minor),0)/100.0 from paid where paid.d=g.day::date)) order by g.day),'[]') from generate_series(p_from,p_to,interval '1 day') g(day)),
    'expiring',(select coalesce(jsonb_agg(x order by x->>'exp'),'[]') from (select jsonb_build_object('id',co.id,'name',co.payload->>'name','exp',co.payload->>'expiresAt','status',co.st,
        'auto',coalesce(co.payload->>'autoRenew','true')='true','owner',b.payload->>'name','phone',b.payload->>'phone') x
        from co left join attend_private.billing_profiles b on b.tenant_id=co.id
        where co.st in('trial','active','cancelled') and not co.internal and (co.payload->>'expiresAt')::timestamptz<now()+interval '7 days') z),
    'reasons',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'n',n) order by n desc),'[]') from (select coalesce(nullif(payload->>'cancelReason',''),'بدون سبب') k,count(*) n from co where payload ? 'cancelledAt' group by 1) x),
    'cancellations',(select coalesce(jsonb_agg(jsonb_build_object('at',payload->>'cancelledAt','name',payload->>'name','reason',payload->>'cancelReason','note',payload->>'cancelNote') order by payload->>'cancelledAt' desc),'[]') from co where payload ? 'cancelledAt'),
    'companies',(select coalesce(jsonb_agg(x order by x->>'created' desc),'[]') from (select jsonb_build_object('id',co.id,'name',co.payload->>'name','plan',co.plan,'status',co.st,
        'special',co.st='special' or co.internal,'exp',co.payload->>'expiresAt','created',co.created_at,
        'owner',coalesce(b.payload->>'name',(select u.email from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=co.id and m.role='owner' limit 1)),
        'email',(select u.email from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=co.id and m.role='owner' limit 1),
        'phone',b.payload->>'phone','city',b.payload->>'city',
        'employees',(select count(*) from attend_private.employees e where e.tenant_id=co.id),
        'members',(select count(*) from attend_private.members m where m.tenant_id=co.id),
        'checkins7',(select count(*) from attend_private.records r where r.tenant_id=co.id and r.day>today-7),
        'lastActivity',greatest((select max(a.created_at) from attend_private.audit a where a.tenant_id=co.id),(select max(r.day)::timestamptz from attend_private.records r where r.tenant_id=co.id)),
        'setup',coalesce(co.payload->>'setupDone','false')='true',
        'from',(select jsonb_build_object('source',s0.channel,'campaign',s0.utm->>'campaign') from attend_private.an_leads l
                 join attend_private.an_events e on e.m->>'eh'=l.eh and e.t='signup_start' join attend_private.an_sessions s on s.id=e.session_id
                 join attend_private.an_sessions s0 on s0.vid=s.vid
                 where l.tenant_id=co.id order by s0.started_at asc limit 1)) x
        from co left join attend_private.billing_profiles b on b.tenant_id=co.id) z),
    'tickets',(select count(*) from attend_private.tickets where coalesce(status,'open')<>'closed'),
    'chats',(select count(*) from attend_private.chat_threads where status='open'),
    'health',jsonb_build_object(
      'openAlerts',(select count(*) from attend_private.ops_alerts where reviewed_at is null or reviewed_at<last_at),
      'autoFailed7d',(select count(*) from attend_private.mail_outbox where kind='card_failed' and created_at>now()-interval '7 days'),
      'clientErrors24h',(select coalesce(sum(hits),0) from attend_private.client_errors where last_at>now()-interval '24 hours'),
      'workerFailures24h',(select count(*) from attend_private.worker_runs where not ok and at>now()-interval '24 hours'))
  ) into r;
  return r;
end$f$;

create or replace function public.hodoory_an_leads()
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  return (with ld as (select * from attend_private.an_leads where paid_at is null and last_at>now()-interval '30 days' and email not like '%@hodoory.test'
                       and not exists(select from attend_private.an_leads p where lower(p.email)=lower(an_leads.email) and p.paid_at is not null)),
    g as (select distinct on (lower(email)) * from ld order by lower(email),last_at desc)
    select coalesce(jsonb_agg(jsonb_build_object('email',g.email,'owner',g.name,'company',g.company,'phone',g.phone,'city',g.city,'plan',g.plan,
      'attempts',(select coalesce(sum(greatest(x.attempts,1)),0) from ld x where lower(x.email)=lower(g.email)),
      'status',case when g.status='failed' then 'failed' when g.last_at>now()-interval '30 minutes' then 'in_progress' else 'abandoned' end,
      'first',(select min(created_at) from ld x where lower(x.email)=lower(g.email)),'last',g.last_at,
      'from',(select jsonb_build_object('source',s.channel,'campaign',s.utm->>'campaign','content',s.utm->>'content','sid',s.id)
              from ld x join attend_private.an_events e on e.m->>'eh'=x.eh and e.t='signup_start' join attend_private.an_sessions s1 on s1.id=e.session_id
              join attend_private.an_sessions s on s.vid=s1.vid where lower(x.email)=lower(g.email) order by s.started_at asc limit 1),
      'contacted',coalesce(n.contacted,false),'note',coalesce(n.note,'')) order by g.last_at desc),'[]'::jsonb)
    from g left join attend_private.lead_notes n on n.email=lower(g.email));
end$f$;

create or replace function public.hodoory_an_lead_note(p_email text,p_contacted boolean,p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare e text:=lower(trim(coalesce(p_email,'')));
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  if not exists(select from attend_private.an_leads where email=e) then raise exception 'NOT_FOUND'; end if;
  insert into attend_private.lead_notes(email,contacted,note,updated_at,updated_by)values(e,coalesce(p_contacted,false),left(coalesce(p_note,''),1000),now(),auth.uid())
  on conflict(email) do update set contacted=excluded.contacted,note=excluded.note,updated_at=now(),updated_by=auth.uid();
  return jsonb_build_object('ok',true);
end$f$;

revoke all on function public.hodoory_an_whoami() from public,anon;
revoke all on function public.hodoory_an_traffic(text,date,date) from public,anon;
revoke all on function public.hodoory_an_visits(text,date,date,text,integer,integer) from public,anon;
revoke all on function public.hodoory_an_session(uuid) from public,anon;
revoke all on function public.hodoory_an_system(date,date) from public,anon;
revoke all on function public.hodoory_an_leads() from public,anon;
revoke all on function public.hodoory_an_lead_note(text,boolean,text) from public,anon;
grant execute on function public.hodoory_an_whoami() to authenticated;
grant execute on function public.hodoory_an_traffic(text,date,date) to authenticated;
grant execute on function public.hodoory_an_visits(text,date,date,text,integer,integer) to authenticated;
grant execute on function public.hodoory_an_session(uuid) to authenticated;
grant execute on function public.hodoory_an_system(date,date) to authenticated;
grant execute on function public.hodoory_an_leads() to authenticated;
grant execute on function public.hodoory_an_lead_note(text,boolean,text) to authenticated;
revoke all on function attend_private.an_company_status(jsonb) from public,anon,authenticated;
revoke all on function attend_private.an_is_try(text,text) from public,anon;
