-- Eyad 2026-12-29: Transition staff must be able to sign in with their old-system password even if they already
-- signed in or set a Hodoory password (13 did on 28/12 through reset links while the login bug was live).
-- One time per account: after a successful old-password sign-in the row is marked migrated and the old hash is cleared.
do $do$
declare d text:=pg_get_functiondef('attend_private.transition_service(text,jsonb)'::regprocedure);
 a1 text:=$a$to_jsonb(au)->>'last_sign_in_at'is null and lower(e.payload->>'email')=m.email$a$;
 b1 text:=$b$lower(e.payload->>'email')=m.email$b$;
 a2 text:=$a$member.user_id=au.id)and au.encrypted_password is not distinct from m.password_fingerprint;$a$;
 b2 text:=$b$member.user_id=au.id);$b$;
 a3 text:=$a$and(leased_at is null or leased_at<now()-interval '1 minute')and password_fingerprint is not distinct from(select encrypted_password from auth.users where id=m.target_user_id)returning$a$;
 b3 text:=$b$and(leased_at is null or leased_at<now()-interval '1 minute')returning$b$;
begin
 if (length(d)-length(replace(d,a1,'')))/length(a1)<>1 or (length(d)-length(replace(d,a2,'')))/length(a2)<>1 or (length(d)-length(replace(d,a3,'')))/length(a3)<>1 then raise exception 'PATCH_MISMATCH';end if;
 execute replace(replace(replace(d,a1,b1),a2,b2),a3,b3);
end $do$;
