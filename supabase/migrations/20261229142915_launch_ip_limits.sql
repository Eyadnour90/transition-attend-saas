-- Social-media visitors on mobile networks share one public IP (CGNAT). Raise the per-IP limits so real people are not
-- blocked: signup 10 -> 60/hour (still 5/hour per email), visitor chat 5 -> 20/hour, visit tracking 60 -> 1000/hour.
-- Also show whole pounds in the payment alert (999 instead of 999.0000000000000000).
do $do$
declare r record;d text;f regprocedure;
begin
 for r in select * from (values
  ('public.hodoory_enrollment_service(text,jsonb)',$o$where ip_hash=ip and created_at>now()-interval '1 hour')>=10$o$,$n$where ip_hash=ip and created_at>now()-interval '1 hour')>=60$n$),
  ('public.hodoory_chat_start(jsonb)',$o$interval '1 hour')>5 then$o$,$n$interval '1 hour')>20 then$n$),
  ('public.hodoory_track_service(jsonb)',$o$if n>=60 then$o$,$n$if n>=1000 then$n$)
 )v(fn,old,new)loop
  f:=r.fn::regprocedure;d:=pg_get_functiondef(f);
  if (length(d)-length(replace(d,r.old,'')))/length(r.old)<>1 then raise exception 'PATCH_MISMATCH %',r.fn;end if;
  execute replace(d,r.old,r.new);
 end loop;
 select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='attend_private'and p.prosrc like'%دفعة اترجعت / Payment reversed%';
 d:=pg_get_functiondef(f);
 if position('(new.amount_minor/100.0)::text'in d)=0 then raise exception 'PATCH_MISMATCH alert';end if;
 execute replace(d,'(new.amount_minor/100.0)::text',$n$trim(to_char(new.amount_minor/100.0,'FM999999990.##'),'.')$n$);
end $do$;
