-- Live checkout links were rejected by 'bind' (the URL check only allowed egy_pk_test_), so every live signup failed before opening Paymob.
do $do$
declare def text:=pg_get_functiondef('attend_private.billing_service(text,jsonb)'::regprocedure);
 old text:=$o$if coalesce(b->>'url','')!~'^https://accept[.]paymob[.]com/unifiedcheckout/[?]publicKey=egy_pk_test_'then raise exception 'INVALID_PROVIDER_RESPONSE';end if;$o$;
 new text:=$n$if coalesce(b->>'url','')!~('^https://accept[.]paymob[.]com/unifiedcheckout/[?]publicKey=egy_pk_'||attend_private.paymob_mode()||'_')then raise exception 'INVALID_PROVIDER_RESPONSE';end if;$n$;
begin
 if position(old in def)=0 then raise exception 'PATCH_MISMATCH';end if;
 execute replace(def,old,new);
end $do$;
