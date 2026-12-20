-- Same-infrastructure country metadata only. No third-party IP transmission.
create or replace function attend_private.tour_visit(action text,b jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare v attend_private.tour_visits;country_code text:=coalesce(b->>'country','');begin
if action<>'tour.visit'or b->>'outcome'not in('started','resumed','already_used','expired','unavailable')then raise exception 'INVALID_VISIT';end if;
if country_code!~'^[A-Z]{2}$'or country_code in('XX','T1')then country_code:='';end if;
perform pg_advisory_xact_lock(64318221);
delete from attend_private.tour_visits where day<current_date-90;
select *into v from attend_private.tour_visits where ip=(b->>'ip')::inet and day=current_date;
if found then update attend_private.tour_visits set last_at=now(),attempts=least(attempts+1,1000000),outcome=b->>'outcome',country=case when country_code<>''then country_code else country end where id=v.id;return jsonb_build_object('id',v.id);end if;
if(select count(*)from attend_private.tour_visits)>=50000 then return '{"ok":false}';end if;
insert into attend_private.tour_visits(ip,outcome,country,geo_source)values((b->>'ip')::inet,b->>'outcome',country_code,case when country_code<>''then 'cloudflare'else 'unavailable'end)returning *into v;
return jsonb_build_object('id',v.id);
end$$;
