-- MAIL_DELIVERY_V1 (2026-12-21)
-- Emails queued in attend_private.mail_outbox are sent by the maintenance job through Resend.
-- Each row is claimed with a short lock, marked sent with the provider id, or retried with
-- growing delays (5, 10, 20 ... minutes, at most 8 tries). A welcome email goes once per company.
alter table attend_private.mail_outbox add column if not exists attempts integer not null default 0;
alter table attend_private.mail_outbox add column if not exists last_error text;
alter table attend_private.mail_outbox add column if not exists locked_until timestamptz;
alter table attend_private.mail_outbox add column if not exists provider_id text;
create unique index if not exists mail_outbox_welcome_once on attend_private.mail_outbox(tenant_id) where kind='welcome';

create or replace function attend_private.mail_service(action text, b jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare rows jsonb;n integer;t uuid;address text;
begin
 if action='claim'then
  with picked as(
   select id from attend_private.mail_outbox
   where sent_at is null and attempts<8 and(locked_until is null or locked_until<now())
   order by created_at limit least(greatest(coalesce((b->>'limit')::integer,20),1),50) for update skip locked),
  locked as(
   update attend_private.mail_outbox o set locked_until=now()+interval '3 minutes'from picked where o.id=picked.id
   returning o.id,o.to_email,o.kind,o.payload,o.attempts)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'to',to_email,'kind',kind,'payload',payload,'attempts',attempts)order by id),'[]')into rows from locked;
  return rows;
 end if;
 if action='sent'then
  update attend_private.mail_outbox set sent_at=now(),provider_id=left(b->>'providerId',100),last_error=null,locked_until=null
  where id=(b->>'id')::bigint and sent_at is null;
  get diagnostics n=row_count;return jsonb_build_object('ok',n=1);
 end if;
 if action='failed'then
  update attend_private.mail_outbox set attempts=attempts+1,last_error=left(coalesce(b->>'error','FAILED'),200),
   locked_until=case when coalesce((b->>'final')::boolean,false)then now()+interval '100 years'
    else now()+make_interval(mins=>5*power(2,least(attempts,7))::integer)end
  where id=(b->>'id')::bigint and sent_at is null;
  get diagnostics n=row_count;return jsonb_build_object('ok',n=1);
 end if;
 if action='welcome'then
  t:=(b->>'tenant')::uuid;
  select u.email into address from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=t and m.role='owner'order by u.created_at limit 1;
  if address is null then return jsonb_build_object('queued',false);end if;
  insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload)
  values(t,address,'welcome',jsonb_build_object('company',(select payload->>'name'from attend_private.tenants where id=t)))
  on conflict(tenant_id)where kind='welcome'do nothing;
  get diagnostics n=row_count;return jsonb_build_object('queued',n=1);
 end if;
 if action='test'then
  if coalesce(b->>'to','')!~'^[^@\s]+@[^@\s]+\.[^@\s]+$'then raise exception 'INVALID_EMAIL';end if;
  insert into attend_private.mail_outbox(to_email,kind,payload)values(lower(b->>'to'),'test','{}');
  return jsonb_build_object('queued',true);
 end if;
 if action='status'then
  return jsonb_build_object('waiting',(select count(*)from attend_private.mail_outbox where sent_at is null and attempts<8),
   'failing',(select count(*)from attend_private.mail_outbox where sent_at is null and attempts>0),
   'sent24h',(select count(*)from attend_private.mail_outbox where sent_at>now()-interval '24 hours'));
 end if;
 raise exception 'INVALID_MAIL_ACTION';
end$function$;

create or replace function public.hodoory_mail_service(p_action text, p_body jsonb default '{}'::jsonb)
 returns jsonb language sql set search_path to ''
as $function$select attend_private.mail_service(p_action,coalesce(p_body,'{}'::jsonb))$function$;

revoke all on function attend_private.mail_service(text,jsonb) from public;
grant execute on function attend_private.mail_service(text,jsonb) to service_role;
revoke all on function public.hodoory_mail_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.hodoory_mail_service(text,jsonb) to service_role;
