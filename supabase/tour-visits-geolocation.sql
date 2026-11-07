-- Explicitly authorized server-side approximate IP lookup. No GPS or browser permissions.
create or replace function attend_private.tour_visit(action text,b jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare v attend_private.tour_visits;country_code text:=coalesce(b->>'country','');do_lookup boolean;begin
if country_code!~'^[A-Z]{2}$'or country_code in('XX','T1')then country_code:='';end if;
if action='tour.geo'then
 update attend_private.tour_visits set country=case when country_code<>''then country_code else country end,region=left(coalesce(b->>'region',''),100),city=left(coalesce(b->>'city',''),100),geo_source=case when b->>'source'='ipwho.is'then 'ipwho.is'when country<>''or country_code<>''then 'cloudflare'else 'unavailable'end where id=(b->>'id')::uuid and ip=(b->>'ip')::inet and geo_source='pending';return '{"ok":true}';
end if;
if action<>'tour.visit'or b->>'outcome'not in('started','resumed','already_used','expired','unavailable')then raise exception 'INVALID_VISIT';end if;
perform pg_advisory_xact_lock(64318221);
delete from attend_private.tour_visits where day<current_date-90;
select *into v from attend_private.tour_visits where ip=(b->>'ip')::inet and day=current_date;
do_lookup:=(not coalesce(v.lookup_requested,false))and(select count(*)from attend_private.tour_visits where day=current_date and lookup_requested)<800;
if found then
 update attend_private.tour_visits set last_at=now(),attempts=least(attempts+1,1000000),outcome=b->>'outcome',country=case when country_code<>''and country=''then country_code else country end,lookup_requested=lookup_requested or do_lookup,geo_source=case when do_lookup then 'pending'else geo_source end where id=v.id;return jsonb_build_object('id',v.id,'lookup',do_lookup);
end if;
if(select count(*)from attend_private.tour_visits)>=50000 then return '{"lookup":false}';end if;
insert into attend_private.tour_visits(ip,outcome,country,lookup_requested,geo_source)values((b->>'ip')::inet,b->>'outcome',country_code,do_lookup,case when do_lookup then 'pending'when country_code<>''then 'cloudflare'else 'unavailable'end)returning *into v;
return jsonb_build_object('id',v.id,'lookup',do_lookup);
end$$;
