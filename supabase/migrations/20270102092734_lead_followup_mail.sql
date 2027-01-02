-- LEAD_FOLLOWUP_MAIL_V1 (2027-01-02)
-- hodoory.com/admin: a follow-up email to someone who started the signup and did not pay.
-- Queued in mail_outbox (kind lead_followup) and sent at once by the lead-mail function from support@hodoory.com.
-- The row is kept away from the maintenance queue (locked): a person sees the result and sends again if it failed.
-- Only to addresses that are unpaid leads; once per 10 minutes per address, 60 per day in all.
create or replace function public.hodoory_an_lead_mail(p_email text,p_subject text,p_body text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare e text:=lower(trim(coalesce(p_email,'')));s text:=trim(regexp_replace(coalesce(p_subject,''),'\s+',' ','g'));b text:=trim(coalesce(p_body,''));i bigint;
begin
  if not attend_private.analytics_ok() then raise exception 'FORBIDDEN'; end if;
  if length(s) not between 3 and 150 or length(b) not between 10 and 4000 then raise exception 'INVALID_MAIL'; end if;
  if not exists(select from attend_private.an_leads where lower(email)=e) then raise exception 'NOT_FOUND'; end if;
  if exists(select from attend_private.an_leads where lower(email)=e and paid_at is not null) then raise exception 'ALREADY_PAID'; end if;
  perform pg_advisory_xact_lock(hashtext('leadmail'));
  if exists(select from attend_private.mail_outbox where kind='lead_followup' and to_email=e and created_at>now()-interval '10 minutes'
      and(sent_at is not null or created_at>now()-interval '1 minute'))
    or(select count(*) from attend_private.mail_outbox where kind='lead_followup' and created_at>now()-interval '1 day')>=60 then raise exception 'RATE_LIMITED'; end if;
  insert into attend_private.mail_outbox(to_email,kind,payload,locked_until) values(e,'lead_followup',jsonb_build_object('subject',s,'body',b,'by',auth.uid()),now()+interval '100 years') returning id into i;
  return jsonb_build_object('ok',true,'id',i,'to',e,'subject',s,'body',b);
end$f$;
revoke all on function public.hodoory_an_lead_mail(text,text,text) from public,anon;
grant execute on function public.hodoory_an_lead_mail(text,text,text) to authenticated;
-- The result, from the lead-mail function only. A failed one is removed: nothing was sent and the person was told.
create or replace function public.hodoory_an_lead_mail_done(p_id bigint,p_provider text)
returns void language plpgsql security definer set search_path to '' as $f$
begin
  if p_provider is null then delete from attend_private.mail_outbox where id=p_id and kind='lead_followup' and sent_at is null; return; end if;
  with m as(update attend_private.mail_outbox set sent_at=now(),provider_id=left(p_provider,100) where id=p_id and kind='lead_followup' and sent_at is null returning to_email,payload)
  insert into attend_private.lead_notes(email,contacted,note,updated_at,updated_by) select to_email,true,'',now(),(payload->>'by')::uuid from m
  on conflict(email) do update set contacted=true,updated_at=now(),updated_by=excluded.updated_by;
end$f$;
revoke all on function public.hodoory_an_lead_mail_done(bigint,text) from public,anon,authenticated;
grant execute on function public.hodoory_an_lead_mail_done(bigint,text) to service_role;
