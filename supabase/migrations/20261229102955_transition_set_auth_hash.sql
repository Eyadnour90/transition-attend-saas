-- Old Transition password: Auth admin update ignored password_hash, so the
-- Hodoory password never changed while the old hash was cleared (16 staff
-- locked out). 'complete' now writes the bcrypt hash into auth.users itself
-- and refuses to clear the old hash without it. Then the 16 rows get their
-- old hash back from the last Transition import.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('attend_private.transition_service(text,jsonb)'::regprocedure);
  n := replace(d,
$o$elsif action='complete'then
 update attend_private.transition_users set migrated_at=now()$o$,
$o$elsif action='complete'then
 if coalesce(body->>'hash','')!~'^\$2[aby]\$1[0-2]\$[./A-Za-z0-9]{53}$'then raise exception 'INVALID_HASH';end if;
 update auth.users au set encrypted_password=body->>'hash',updated_at=now()from attend_private.transition_users m where m.employee_id=(body->>'employeeId')::uuid and m.lease=(body->>'lease')::uuid and au.id=m.target_user_id;
 if not found then raise exception 'LEASE_LOST';end if;
 update attend_private.transition_users set migrated_at=now()$o$);
  if n = d then raise exception 'PATCH_MISMATCH'; end if;
  execute n;
end $$;

update attend_private.transition_users m
set password_hash=r.payload->>'password_hash', salt=r.payload->>'salt', migrated_at=null, lease=null, leased_at=null
from attend_private.transition_import_rows r, auth.users u
where r.source_table='users' and r.tenant_id=m.tenant_id and lower(r.payload->>'email')=m.email
  and u.id=m.target_user_id and m.migrated_at is not null
  and coalesce(r.payload->>'password_hash','')<>''
  and (to_jsonb(u)->>'last_sign_in_at' is null or (to_jsonb(u)->>'last_sign_in_at')::timestamptz < m.migrated_at - interval '1 minute');
