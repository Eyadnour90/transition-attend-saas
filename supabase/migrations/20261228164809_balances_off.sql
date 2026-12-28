-- Company setting: no leave/permission balances (decided by Eyad for Transition, 2026-12-28).
-- With tenants.payload.balancesOff=true, requests are never refused for balance; the UI hides balances.
create or replace function attend_private.balances_off(t uuid) returns boolean language sql stable security definer set search_path to '' as $$
 select coalesce((select (payload->>'balancesOff')::boolean from attend_private.tenants where id=t),false)$$;
revoke all on function attend_private.balances_off(uuid) from public,anon,authenticated;
do $do$
declare d text; f text; pairs text[][] := array[
 array['attend_private.command(uuid,uuid,jsonb)', $a$if n<1 or(emp->>'leaveBalance')::numeric<n then raise exception 'BALANCE_INSUFFICIENT';$a$, $b$if n<1 or((emp->>'leaveBalance')::numeric<n and not attend_private.balances_off(t))then raise exception 'BALANCE_INSUFFICIENT';$b$],
 array['attend_private.command(uuid,uuid,jsonb)', $a$if(emp->>'permissionBalance')::numeric<hours then raise exception 'BALANCE_INSUFFICIENT';$a$, $b$if(emp->>'permissionBalance')::numeric<hours and not attend_private.balances_off(t) then raise exception 'BALANCE_INSUFFICIENT';$b$],
 array['attend_private.validate_typed_leave(uuid,uuid,jsonb,uuid)', $a$if available<row.needed then raise exception 'REQUEST_BALANCE_RESERVED';$a$, $b$if available<row.needed and not attend_private.balances_off(t) then raise exception 'REQUEST_BALANCE_RESERVED';$b$],
 array['attend_private.validate_entitlement_request(uuid,uuid,jsonb,uuid,boolean)', $a$(emp->>'permissionBalance')::numeric end))then raise exception 'REQUEST_BALANCE_RESERVED';$a$, $b$(emp->>'permissionBalance')::numeric end))and not attend_private.balances_off(t) then raise exception 'REQUEST_BALANCE_RESERVED';$b$]];
 i int;
begin
 for i in 1..array_length(pairs,1) loop
  d := pg_get_functiondef(pairs[i][1]::regprocedure);
  if (length(d)-length(replace(d,pairs[i][2],'')))/length(pairs[i][2]) <> 1 then raise exception 'PATCH_MISMATCH %', i; end if;
  execute replace(d,pairs[i][2],pairs[i][3]);
 end loop;
end $do$;
update attend_private.tenants set payload=payload||'{"balancesOff":true}'::jsonb
 where id=(select (payload->>'tenantId')::uuid from attend_private.worker_config where key='transition-migration');
notify pgrst,'reload schema';
