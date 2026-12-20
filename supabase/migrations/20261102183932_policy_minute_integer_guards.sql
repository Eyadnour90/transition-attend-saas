-- These values are converted from JSON text to PostgreSQL integer during attendance calculations.
-- Reject fractional/overflow settings before saving a policy that would block future check-ins.
do $patch$declare def text;anchor text;begin
select pg_get_functiondef('attend_private.valid_policy(jsonb)'::regprocedure)into def;
if position('POLICY_INTEGER_GUARDS_V1'in def)=0 then
 anchor:=$find$if attend_private.minute(p->>'start')$find$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_POLICY_VALIDATOR';end if;
 def:=replace(def,anchor,$new$-- POLICY_INTEGER_GUARDS_V1
if(p->>'grace')::numeric<>trunc((p->>'grace')::numeric)or(p->>'overtimeAfter')::numeric<>trunc((p->>'overtimeAfter')::numeric)or(p->>'overtimeAfter')::numeric>2147483647 then raise exception 'INVALID_POLICY';end if;
if attend_private.minute(p->>'start')$new$);
 anchor:=$find$perform attend_private.require_json(x,array['after','units'],array['number','number'],'INVALID_POLICY');$find$;
 if position(anchor in def)=0 then raise exception 'UNEXPECTED_POLICY_TIER_VALIDATOR';end if;
 def:=replace(def,anchor,anchor||$new$
if(x->>'after')::numeric<>trunc((x->>'after')::numeric)or(x->>'after')::numeric>2147483647 then raise exception 'INVALID_POLICY';end if;$new$);
 execute def;
end if;end$patch$;
