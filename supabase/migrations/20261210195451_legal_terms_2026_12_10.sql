create or replace function attend_private.enrollment_start(p jsonb) returns uuid language plpgsql security definer set search_path='' as $body$
declare t uuid;lang text:=p->>'termsLanguage';
begin
if auth.uid() is null then raise exception 'UNAUTHENTICATED';end if;
if jsonb_typeof(p->'termsAccepted') is distinct from 'boolean' or p->>'termsAccepted' is distinct from 'true' or p->>'termsVersion' is distinct from '2026-12-10.1' or lang is null or lang not in('ar','en')then raise exception 'TERMS_REQUIRED';end if;
t:=attend_private.enrollment_start_before_terms_v1(p);
insert into attend_private.terms_acceptances(tenant_id,user_id,version,language,document_sha256)
values(t,auth.uid(),'2026-12-10.1',lang,case when lang='ar'then 'b76b523f9fc99090bfece77bcb612b142993f263386f266c18a36b04d78f6a72'else 'dff4aa6cd8f3f658c6b83c7cc9ccd059d89720168ccd9c731cef535355d44ce7'end)
on conflict(tenant_id,user_id,version,language)do nothing;
return t;
end $body$;
create or replace function attend_private.start(p jsonb) returns uuid language plpgsql security definer set search_path='' as $body$
declare t uuid;lang text:=p->>'termsLanguage';
begin
if auth.uid() is null then raise exception 'UNAUTHENTICATED';end if;
if jsonb_typeof(p->'termsAccepted') is distinct from 'boolean' or p->>'termsAccepted' is distinct from 'true' or p->>'termsVersion' is distinct from '2026-12-10.1' or lang is null or lang not in('ar','en')then raise exception 'TERMS_REQUIRED';end if;
t:=attend_private.start_before_terms_v1(p);
insert into attend_private.terms_acceptances(tenant_id,user_id,version,language,document_sha256)
values(t,auth.uid(),'2026-12-10.1',lang,case when lang='ar'then 'b76b523f9fc99090bfece77bcb612b142993f263386f266c18a36b04d78f6a72'else 'dff4aa6cd8f3f658c6b83c7cc9ccd059d89720168ccd9c731cef535355d44ce7'end)
on conflict(tenant_id,user_id,version,language)do nothing;
return t;
end $body$;
revoke all on function attend_private.enrollment_start(jsonb) from public,anon,authenticated;
revoke all on function attend_private.start(jsonb) from public,anon;
grant execute on function attend_private.start(jsonb) to authenticated;
