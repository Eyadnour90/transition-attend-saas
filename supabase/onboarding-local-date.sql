-- Use the configured business timezone for the initial policy's day.
do $patch$ declare source text;begin
 source:=pg_get_functiondef('attend_private.onboard(text,text)'::regprocedure);
 if position('ONBOARD_LOCAL_DAY_V1' in source)>0 then return;end if;
 if position('jsonb_build_object(''effectiveFrom'',current_date)'in source)=0 or position('values(t,current_date,p)'in source)=0 then raise exception 'ONBOARD_DATE_GUARD_CHANGED';end if;
 source:=replace(source,'jsonb_build_object(''effectiveFrom'',current_date)','jsonb_build_object(''effectiveFrom'',(now()at time zone (p->>''timezone''))::date) /* ONBOARD_LOCAL_DAY_V1 */');
 source:=replace(source,'values(t,current_date,p)','values(t,(p->>''effectiveFrom'')::date,p)');
 execute source;
end $patch$;

