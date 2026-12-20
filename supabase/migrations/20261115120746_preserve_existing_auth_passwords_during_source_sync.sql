-- Preserve existing Auth passwords: legacy password setup belongs only to a
-- never-used identity created by this import, still attached to this employee.
do $identity$declare def text;begin
select pg_get_functiondef('attend_private.transition_service(text,jsonb)'::regprocedure)into def;
def:=replace(def,$a$set target_user_id=u.id,password_fingerprint=u.encrypted_password$a$,$b$set target_user_id=u.id,
 migrated_at=case when u.raw_app_meta_data->'transition_import'is distinct from'true'::jsonb or to_jsonb(u)->>'last_sign_in_at'is not null then coalesce(migrated_at,now())else migrated_at end,
 password_hash=case when u.raw_app_meta_data->'transition_import'is distinct from'true'::jsonb or to_jsonb(u)->>'last_sign_in_at'is not null then null else password_hash end,
 salt=case when u.raw_app_meta_data->'transition_import'is distinct from'true'::jsonb or to_jsonb(u)->>'last_sign_in_at'is not null then null else salt end,
 password_fingerprint=case when u.raw_app_meta_data->'transition_import'='true'::jsonb and to_jsonb(u)->>'last_sign_in_at'is null then u.encrypted_password else null end$b$);
def:=replace(def,$a$and au.encrypted_password is not distinct from m.password_fingerprint$a$,$b$and au.raw_app_meta_data->'transition_import'='true'::jsonb and to_jsonb(au)->>'last_sign_in_at'is null and lower(e.payload->>'email')=m.email and exists(select from attend_private.members member where member.tenant_id=m.tenant_id and member.employee_id=m.employee_id and member.user_id=au.id)and au.encrypted_password is not distinct from m.password_fingerprint$b$);execute def;
update attend_private.transition_users m set migrated_at=coalesce(m.migrated_at,now()),password_hash=null,salt=null,password_fingerprint=null,lease=null,leased_at=null from auth.users u where u.id=m.target_user_id and(u.raw_app_meta_data->'transition_import'is distinct from'true'::jsonb or to_jsonb(u)->>'last_sign_in_at'is not null);
end$identity$;
