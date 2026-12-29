-- Eyad 2026-12-29: at most two 10-minute tours per IP address, ever.
alter table attend_private.tour_claims drop constraint tour_claims_pkey,drop constraint tour_claims_token_hash_key;
alter table attend_private.tour_claims add primary key(token_hash);
create index tour_claims_ip_idx on attend_private.tour_claims(ip_hash);
do $do$declare d text;n text;begin
 d:=pg_get_functiondef('attend_private.worker(text,jsonb)'::regprocedure);
 n:=replace(d,$q$insert into attend_private.tour_claims(ip_hash,token_hash,expires_at)values(hash,tok,now()+interval '10 minutes')on conflict do nothing;if not found then raise exception 'TOUR_ALREADY_USED';end if;$q$,
 $q$perform pg_advisory_xact_lock(hashtextextended('tour:'||hash,0));
if(select count(*)from attend_private.tour_claims where ip_hash=hash)>=2 then raise exception 'TOUR_ALREADY_USED';end if;
insert into attend_private.tour_claims(ip_hash,token_hash,expires_at)values(hash,tok,now()+interval '10 minutes');$q$);
 if n=d then raise exception 'PATCH_MISMATCH worker';end if;execute n;
end$do$;
