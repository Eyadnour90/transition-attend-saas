-- LEAD_FOLLOWUP_MAIL_V1 (2027-01-02)
-- hodoory.com/admin: a follow-up email to someone who started the signup and did not pay.
-- Queued in mail_outbox (kind lead_followup) and sent by maintenance from support@hodoory.com.
-- Only to addresses that are unpaid leads; once per 10 minutes per address, 60 per day in all.
create or replace function public.hodoory_an_lead_mail(p_email text,p_subject text,p_body text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare e text:=lower(trim(coalesce(p_email,'')));s text:=trim(regexp_replace(coalesce(p_subject,''),'\s+',' ','g'));b text:=trim(coalesce(p_body,''));
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  if length(s) not between 3 and 150 or length(b) not between 10 and 4000 then raise exception 'INVALID_MAIL'; end if;
  if not exists(select from attend_private.an_leads where lower(email)=e) then raise exception 'NOT_FOUND'; end if;
  if exists(select from attend_private.an_leads where lower(email)=e and paid_at is not null) then raise exception 'ALREADY_PAID'; end if;
  if attend_private.rate_hit('leadmail:'||e,interval '10 minutes')>1 or attend_private.rate_hit('leadmail:all',interval '1 day')>60 then raise exception 'RATE_LIMITED'; end if;
  insert into attend_private.mail_outbox(to_email,kind,payload) values(e,'lead_followup',jsonb_build_object('subject',s,'body',b,'by',auth.uid()));
  insert into attend_private.lead_notes(email,contacted,note,updated_at,updated_by) values(e,true,'',now(),auth.uid())
  on conflict(email) do update set contacted=true,updated_at=now(),updated_by=auth.uid();
  return jsonb_build_object('ok',true);
end$f$;
revoke all on function public.hodoory_an_lead_mail(text,text,text) from public,anon;
grant execute on function public.hodoory_an_lead_mail(text,text,text) to authenticated;
