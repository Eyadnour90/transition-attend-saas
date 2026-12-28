-- Employees see only themselves in the people view (Eyad, 2026-12-28); the tab is also hidden for them.
do $do$
declare d text:=pg_get_functiondef('public.hodoory_people(uuid,text,jsonb)'::regprocedure);
 a text:=$a$where a.tenant_id=t and (a.payload->>'active'='true' or admin)),'[]'),$a$;
 b text:=$b$where a.tenant_id=t and (a.payload->>'active'='true' or admin) and (r<>'employee' or a.id=me)),'[]'),$b$;
begin
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'PATCH_MISMATCH';end if;
 execute replace(d,a,b);
end $do$;
notify pgrst,'reload schema';
