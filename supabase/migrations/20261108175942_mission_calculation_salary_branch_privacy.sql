-- Saved calculation salary is evidence for payroll recalculation, not branch
-- attendance data. Branch managers may read their own pay only.
do $patch$declare def text;anchor text:=$f$payload-'overtime'-'policy'$f$;begin
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);
 if position(anchor in def)=0 then raise exception 'MISSION_RECORD_PRIVACY_ANCHOR';end if;
 def:=replace(def,anchor,anchor||$n$-'calculationSalary'$n$);execute def;
end$patch$;
