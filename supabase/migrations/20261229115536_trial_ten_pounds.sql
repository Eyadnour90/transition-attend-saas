-- Trial activation is now 10 EGP (1000 piasters) instead of 1 EGP. Trial stays 15 days,
-- renewal stays at the plan price. Upgrade minimum (1 EGP) is unchanged.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('attend_private.checkout_prepare(uuid,text,text)'::regprocedure);
  n := replace(d, 'else amount:=100;end if;', 'else amount:=1000;end if;');
  if n = d then raise exception 'PATCH_MISMATCH checkout_prepare'; end if;
  execute n;
  d := pg_get_functiondef('public.hodoory_enrollment_service(text,jsonb)'::regprocedure);
  if (length(d) - length(replace(d, '''setup'',100,', ''))) / length('''setup'',100,') <> 2 then raise exception 'PATCH_MISMATCH enrollment_service'; end if;
  execute replace(d, '''setup'',100,', '''setup'',1000,');
end $$;
