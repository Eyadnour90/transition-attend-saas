-- Apply after payment-enrollment.sql and input-integrity.sql.
create table attend_private.terms_acceptances(
 id bigint generated always as identity primary key,
 tenant_id uuid not null references attend_private.tenants(id),
 user_id uuid not null references auth.users(id),
 version text not null, language text not null check(language in('ar','en')),
 document_sha256 text not null check(length(document_sha256)=64),
 accepted_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,user_id,version,language)
);
alter table attend_private.terms_acceptances enable row level security;
revoke all on attend_private.terms_acceptances from public,anon,authenticated;
-- Validate before either existing start function can create a tenant. Read
-- acceptance metadata before core normalization; never trust client timestamps.
do $migration$
declare fn text;def text;renamed text;
begin
foreach fn in array array['start','enrollment_start'] loop
 def:=pg_get_functiondef(('attend_private.'||fn||'(jsonb)')::regprocedure);
 renamed:=fn||'_before_terms_v1';
 execute format('alter function attend_private.%I(jsonb) rename to %I',fn,renamed);
 execute format('revoke all on function attend_private.%I(jsonb) from public,anon,authenticated',renamed);
 execute format($wrapper$
 create function attend_private.%I(p jsonb) returns uuid language plpgsql security definer set search_path='' as $body$
 declare t uuid;lang text:=p->>'termsLanguage';
 begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED';end if;
 if jsonb_typeof(p->'termsAccepted') is distinct from 'boolean' or p->>'termsAccepted' is distinct from 'true' or p->>'termsVersion' is distinct from '2026-11-04.1' or lang is null or lang not in('ar','en')then raise exception 'TERMS_REQUIRED';end if;
 t:=attend_private.%I(p);
 insert into attend_private.terms_acceptances(tenant_id,user_id,version,language,document_sha256)
 values(t,auth.uid(),'2026-11-04.1',lang,case when lang='ar'then '614fe0ab7465f0fc56a1c66c08154b1f22db2b2b50efc07994dcea0adcec4fa1'else 'b2d686731376f3692cc5fcafeb63ddb8e5ee5f26abf4441c43b95fd9f49ce8a4'end)
 on conflict(tenant_id,user_id,version,language)do nothing;
 return t;
 end $body$;
 $wrapper$,fn,renamed);
 execute format('revoke all on function attend_private.%I(jsonb) from public,anon,authenticated',fn);
end loop;
end $migration$;
grant execute on function attend_private.start(jsonb) to authenticated;
