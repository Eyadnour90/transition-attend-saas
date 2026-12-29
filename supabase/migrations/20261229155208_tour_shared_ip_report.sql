-- Eyad 2026-12-29: show how often a first-time visitor finds the tour closed because other people share the IP.
create table attend_private.tour_tries(
 id bigint generated always as identity primary key,day date not null default current_date,first_at timestamptz not null default now(),last_at timestamptz not null default now(),
 ip inet not null,vid text,outcome text not null check(outcome in('started','already_used')),presses integer not null default 1);
alter table attend_private.tour_tries enable row level security;
revoke all on attend_private.tour_tries from public,anon,authenticated;
create unique index tour_tries_once on attend_private.tour_tries(day,ip,coalesce(vid,''),outcome);
create index tour_tries_vid on attend_private.tour_tries(vid,first_at);
do $do$declare d text;n text;begin
 d:=pg_get_functiondef('attend_private.tour_visit(text,jsonb)'::regprocedure);
 n:=replace(d,$q$delete from attend_private.tour_visits where day<current_date-90;$q$,$q$delete from attend_private.tour_visits where day<current_date-90;
delete from attend_private.tour_tries where day<current_date-90;
if b->>'outcome'in('started','already_used')and(select count(*)from attend_private.tour_tries where day=current_date and ip=(b->>'ip')::inet)<200 then
 insert into attend_private.tour_tries(ip,vid,outcome)values((b->>'ip')::inet,case when b->>'vid'~'^[A-Za-z0-9_-]{8,64}$'then b->>'vid'end,b->>'outcome')
 on conflict(day,ip,coalesce(vid,''),outcome)do update set last_at=now(),presses=least(attend_private.tour_tries.presses+1,1000000);
end if;$q$);
 if n=d then raise exception 'PATCH_MISMATCH tour_visit';end if;execute n;
end$do$;
create function public.hodoory_an_tour(p_from date,p_to date)returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare tz text:='Africa/Cairo';vf timestamptz;vt timestamptz;
begin
 if not attend_private.analytics_ok()then raise exception 'FORBIDDEN';end if;
 vf:=p_from::timestamp at time zone tz;vt:=(p_to+1)::timestamp at time zone tz;
 return(with t as(select * from attend_private.tour_tries where first_at>=vf and first_at<vt),
  -- One row per blocked person: "fresh" never opened the tour before; "repeat" already had a turn; "unknown" has no visitor id.
  bl as(select b.vid,(array_agg(b.ip order by b.last_at desc))[1]ip,max(b.last_at)at,min(b.first_at)first_at,sum(b.presses)presses from t b where b.outcome='already_used'and b.vid is not null group by b.vid),
  k as(select bl.*,exists(select from attend_private.tour_tries s where s.vid=bl.vid and s.outcome='started'and s.first_at<=bl.at)seen from bl),
  fresh as(select k.*,s.id sid,s.channel,s.utm->>'campaign'campaign,s.city,s.country,s.device,
    (select count(distinct o.vid)from attend_private.tour_tries o where o.ip=k.ip and o.outcome='started'and o.vid<>k.vid)others,
    exists(select from attend_private.an_sessions z join attend_private.an_events e on e.session_id=z.id and e.t='signup_start'join attend_private.an_leads l on l.eh=e.m->>'eh'and l.paid_at is not null where z.vid=k.vid)paid
   from k left join lateral(select * from attend_private.an_sessions a where a.vid=k.vid order by a.started_at desc limit 1)s on true where not k.seen)
  select jsonb_build_object('limit',2,'since',(select min(first_at)from attend_private.tour_tries),
   'opened',(select count(distinct coalesce(vid,host(ip)))from t where outcome='started'),
   'blockedNew',(select count(*)from fresh),'blockedRepeat',(select count(*)from k where seen),
   'blockedUnknown',(select count(distinct ip)from t where outcome='already_used'and vid is null),
   'networks',(select count(distinct ip)from fresh),'fromAds',(select count(*)from fresh where channel like '%\_ads'),'paid',(select count(*)from fresh where paid),
   'rows',coalesce((select jsonb_agg(jsonb_build_object('at',f.at,'ip',host(f.ip),'city',f.city,'country',f.country,'device',f.device,'source',f.channel,'campaign',f.campaign,'presses',f.presses,'others',f.others,'paid',f.paid,'sid',f.sid)order by f.at desc)from(select * from fresh order by at desc limit 50)f),'[]'::jsonb)));
end$f$;
revoke all on function public.hodoory_an_tour(date,date)from public,anon;
grant execute on function public.hodoory_an_tour(date,date)to authenticated;
