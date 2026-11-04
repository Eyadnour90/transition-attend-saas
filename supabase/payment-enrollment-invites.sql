-- Paid enrollment authenticates the purchaser, not ownership of unrelated invited email identities.
do $guard$
declare source text;needle text:='select lower(email)into mail from auth.users where id=uid and email_confirmed_at is not null;';begin
 source:=pg_get_functiondef('attend_private.employee_claim(uuid,text)'::regprocedure);
 if position('PAYMENT_ENROLLMENT_INVITE_GUARD' in source)>0 then return;end if;
 if position(needle in source)=0 then raise exception 'EMPLOYEE_CLAIM_GUARD_CHANGED';end if;
 source:=replace(source,needle,$body$
-- PAYMENT_ENROLLMENT_INVITE_GUARD
if exists(select from auth.users where id=uid and raw_app_meta_data->>'email_ownership_verified'='false')
and not exists(select from attend_private.members where tenant_id=t and user_id=uid)then
 raise exception 'VERIFY_EMAIL_FIRST';
end if;
$body$||needle);
 execute source;
end $guard$;

