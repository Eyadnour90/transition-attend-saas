-- Owner-only, passive tour analytics. No precise coordinates or identity collection.
create table attend_private.tour_visits(id uuid primary key default gen_random_uuid(),ip inet not null,day date not null default(current_date),first_at timestamptz not null default now(),last_at timestamptz not null default now(),attempts integer not null default 1,outcome text not null,country text not null default '',region text not null default '',city text not null default '',lookup_requested boolean not null default false,geo_source text not null default '',unique(ip,day));
create index tour_visits_recent on attend_private.tour_visits(last_at desc,id);
alter table attend_private.tour_visits enable row level security;
revoke all on attend_private.tour_visits from public,anon,authenticated;
create function attend_private.tour_visit(action text,b jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare v attend_private.tour_visits;lookup boolean;begin
if action='tour.visit'then
 if b->>'outcome'not in('started','resumed','already_used','expired','unavailable')then raise exception 'INVALID_VISIT';end if;
 perform pg_advisory_xact_lock(64318221);
 delete from attend_private.tour_visits where day<current_date-90;
 select *into v from attend_private.tour_visits where ip=(b->>'ip')::inet and day=current_date;
 if found then update attend_private.tour_visits set last_at=now(),attempts=least(attempts+1,1000000),outcome=b->>'outcome'where id=v.id;return jsonb_build_object('id',v.id,'lookup',false);end if;
 if(select count(*)from attend_private.tour_visits)>=50000 then return '{"lookup":false}';end if;
 lookup:=(select count(*)from attend_private.tour_visits where day=current_date and lookup_requested)<800;
 insert into attend_private.tour_visits(ip,outcome,lookup_requested,geo_source)values((b->>'ip')::inet,b->>'outcome',lookup,case when lookup then 'pending'else 'unavailable'end)returning *into v;
 return jsonb_build_object('id',v.id,'lookup',lookup);
elsif action='tour.geo'then
 update attend_private.tour_visits set country=left(coalesce(b->>'country',''),100),region=left(coalesce(b->>'region',''),100),city=left(coalesce(b->>'city',''),100),geo_source=case when b->>'source'='ipwho.is'then 'ipwho.is'else 'unavailable'end where id=(b->>'id')::uuid and ip=(b->>'ip')::inet and geo_source='pending';return '{"ok":true}';
end if;raise exception 'UNKNOWN_WORKER_ACTION';end$$;
revoke all on function attend_private.tour_visit(text,jsonb)from public,anon,authenticated;
do $$declare def text;anchor text:='else raise exception ''UNKNOWN_WORKER_ACTION'';end if;end';begin
 def:=pg_get_functiondef('attend_private.worker(text,jsonb)'::regprocedure);
 if position(anchor in def)=0 then raise exception 'TOUR_VISITS_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,'elsif action in(''tour.visit'',''tour.geo'')then return attend_private.tour_visit(action,body);'||anchor);execute def;
end$$;
create function attend_private.tour_visits_read(p_offset integer,p_days integer)returns jsonb language plpgsql security definer set search_path='' as $$declare cutoff timestamptz;begin
 if auth.uid()is null or attend_private.platform_role()is distinct from'platform_owner'then raise exception 'FORBIDDEN';end if;
 if p_offset is null or p_offset<0 or p_offset>50000 or p_days is null or p_days not in(7,30,90)then raise exception 'INVALID_RANGE';end if;
 cutoff:=now()-make_interval(days=>p_days);
 return jsonb_build_object('total',(select count(*)from attend_private.tour_visits where last_at>=cutoff),'networks',(select count(distinct ip)from attend_private.tour_visits where last_at>=cutoff),'attempts',(select coalesce(sum(attempts),0)from attend_private.tour_visits where last_at>=cutoff),'regions',(select coalesce(jsonb_agg(to_jsonb(x)),'[]')from(select coalesce(nullif(region,''),'غير متاح')name,count(*)visits from attend_private.tour_visits where last_at>=cutoff group by region order by count(*)desc limit 10)x),'rows',(select coalesce(jsonb_agg(to_jsonb(x)),'[]')from(select id,host(ip)ip,first_at as "firstAt",last_at as "lastAt",attempts,outcome,country,region,city,geo_source as "geoSource" from attend_private.tour_visits where last_at>=cutoff order by last_at desc,id limit 50 offset p_offset)x));
end$$;
revoke all on function attend_private.tour_visits_read(integer,integer)from public,anon;
grant execute on function attend_private.tour_visits_read(integer,integer)to authenticated;
create function public.hodoory_tour_visits(p_offset integer default 0,p_days integer default 30)returns jsonb language sql security invoker set search_path='' as $$select attend_private.tour_visits_read(p_offset,p_days)$$;
revoke all on function public.hodoory_tour_visits(integer,integer)from public,anon;
grant execute on function public.hodoory_tour_visits(integer,integer)to authenticated;
