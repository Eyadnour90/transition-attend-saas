do $fix$
declare
 f text:=pg_get_functiondef('attend_private.transition_sync(text,jsonb)'::regprocedure);
 old_key text:=$old$sid:=coalesce(item->>'id',(item->>'user_id')||':'||(item->>'month'));$old$;
 new_key text:=$new$sid:=case entity when 'departure_reviews' then item->>'attendance_id' when 'sales_payroll_cache' then item->>'key' else coalesce(item->>'id',(item->>'user_id')||':'||(item->>'month')) end;$new$;
begin
 if strpos(f,new_key)>0 then return;end if;
 if array_length(string_to_array(f,old_key),1) is distinct from 2 then raise exception 'unexpected sync definition';end if;
 execute replace(f,old_key,new_key);
end $fix$;
