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
 if jsonb_typeof(p->'termsAccepted') is distinct from 'boolean' or p->>'termsAccepted' is distinct from 'true' or p->>'termsVersion' is distinct from '2026-12-10.1' or lang is null or lang not in('ar','en')then raise exception 'TERMS_REQUIRED';end if;
 t:=attend_private.%I(p);
 insert into attend_private.terms_acceptances(tenant_id,user_id,version,language,document_sha256)
 values(t,auth.uid(),'2026-12-10.1',lang,case when lang='ar'then 'b76b523f9fc99090bfece77bcb612b142993f263386f266c18a36b04d78f6a72'else 'dff4aa6cd8f3f658c6b83c7cc9ccd059d89720168ccd9c731cef535355d44ce7'end)
 on conflict(tenant_id,user_id,version,language)do nothing;
 return t;
 end $body$;
 $wrapper$,fn,renamed);
 execute format('revoke all on function attend_private.%I(jsonb) from public,anon,authenticated',fn);
end loop;
end $migration$;
grant execute on function attend_private.start(jsonb) to authenticated;
