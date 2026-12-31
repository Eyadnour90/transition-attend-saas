-- The per-category ledger is validated before approval. Keep the legacy
-- balance check for annual leave and never skip workday/overlap checks.
do $migration$
declare
  def text := pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
  anchor text := $a$(emp->>'leaveBalance')::numeric<n$a$;
  guarded text := $g$(coalesce(old->>'leaveType','annual')='annual' and (emp->>'leaveBalance')::numeric<n)$g$;
begin
  if position(guarded in def)>0 then return; end if;
  if array_length(string_to_array(def,anchor),1)<>2 or
     position('validate_entitlement_request(t,req.employee_id,old,req.id,true)' in def)=0 or
     position('validate_typed_leave' in pg_get_functiondef('attend_private.validate_entitlement_request(uuid,uuid,jsonb,uuid,boolean)'::regprocedure))=0
  then raise exception 'Unexpected approval implementation'; end if;
  execute replace(def,anchor,guarded);
end $migration$;
