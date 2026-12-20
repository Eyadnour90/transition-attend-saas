-- BILLING_LIFECYCLE_V1 (2026-12-20). Paymob stays in TEST mode.
-- 1) No auth account or company before payment: signup data waits in attend_private.signups
--    (password only as a bcrypt hash) and the account is created after the 1 EGP activation.
-- 2) Unpaid signups are deleted after 24 hours.
-- 3) Receipts with a sequential number, upgrade by the remaining days, saved card + auto-renew,
--    cancel/resume, special companies (no payment, no expiry).

-- Exists on production (Transition import). Declared here only so older test stacks have it.
do $$begin if to_regclass('attend_private.internal_companies')is null then
 create table attend_private.internal_companies(tenant_id uuid primary key references attend_private.tenants(id),owner_id uuid not null references auth.users(id),created_at timestamptz not null default now());
 alter table attend_private.internal_companies enable row level security;
 revoke all on attend_private.internal_companies from public,anon,authenticated;
end if;end$$;

-- Pending signups ---------------------------------------------------------------------------
create table if not exists attend_private.signups(
 id uuid primary key default gen_random_uuid(),
 email text not null check(length(email) between 3 and 254),
 pw_hash text,
 profile jsonb not null,
 terms_language text not null check(terms_language in('ar','en')),
 token_hash text not null unique check(token_hash~'^[0-9a-f]{64}$'),
 ip_hash text,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours',
 paid_at timestamptz,
 provisioned_at timestamptz,
 conflict_at timestamptz,
 consumed_at timestamptz,
 user_id uuid references auth.users(id) on delete set null,
 tenant_id uuid references attend_private.tenants(id) on delete set null
);
create index if not exists signups_email_idx on attend_private.signups(lower(email));
create index if not exists signups_unpaid_idx on attend_private.signups(created_at) where paid_at is null;
alter table attend_private.signups enable row level security;
revoke all on attend_private.signups from public,anon,authenticated;

-- Attempts: a signup attempt has no company yet --------------------------------------------
alter table attend_private.billing_attempts alter column tenant_id drop not null;
alter table attend_private.billing_attempts alter column user_id drop not null;
alter table attend_private.billing_attempts add column if not exists signup_id uuid references attend_private.signups(id);
alter table attend_private.billing_attempts add column if not exists receipt_no bigint;
alter table attend_private.billing_attempts add column if not exists period_start timestamptz;
alter table attend_private.billing_attempts add column if not exists period_end timestamptz;
alter table attend_private.billing_attempts add column if not exists auto boolean not null default false;
alter table attend_private.billing_attempts add column if not exists card_mask text;
alter table attend_private.billing_attempts drop constraint if exists billing_attempts_amount_minor_check;
alter table attend_private.billing_attempts add constraint billing_attempts_amount_minor_check check(amount_minor between 100 and 99900);
alter table attend_private.billing_attempts drop constraint if exists billing_attempts_purpose_check;
alter table attend_private.billing_attempts add constraint billing_attempts_purpose_check check(purpose in('setup','renew','upgrade'));
alter table attend_private.billing_attempts drop constraint if exists billing_attempts_subject_check;
alter table attend_private.billing_attempts add constraint billing_attempts_subject_check check(tenant_id is not null or signup_id is not null);
create unique index if not exists billing_attempts_receipt_no_key on attend_private.billing_attempts(receipt_no) where receipt_no is not null;
create index if not exists billing_attempts_signup_idx on attend_private.billing_attempts(signup_id) where signup_id is not null;
create sequence if not exists attend_private.receipt_seq start with 1001;
revoke all on sequence attend_private.receipt_seq from public,anon,authenticated;

-- Saved cards (Paymob TOKEN callback) --------------------------------------------------------
create table if not exists attend_private.saved_cards(
 id uuid primary key default gen_random_uuid(),
 attempt_id uuid not null references attend_private.billing_attempts(id),
 tenant_id uuid references attend_private.tenants(id) on delete cascade,
 token text not null unique,
 masked_pan text not null,
 subtype text,
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create unique index if not exists saved_cards_one_active on attend_private.saved_cards(tenant_id) where active and tenant_id is not null;
create index if not exists saved_cards_attempt_idx on attend_private.saved_cards(attempt_id);
alter table attend_private.saved_cards enable row level security;
revoke all on attend_private.saved_cards from public,anon,authenticated;

-- Emails waiting for the mail provider (Resend is connected later) ---------------------------
create table if not exists attend_private.mail_outbox(
 id bigserial primary key,
 tenant_id uuid references attend_private.tenants(id) on delete cascade,
 to_email text not null,
 kind text not null,
 payload jsonb not null default '{}',
 created_at timestamptz not null default now(),
 sent_at timestamptz
);
create index if not exists mail_outbox_unsent_idx on attend_private.mail_outbox(created_at) where sent_at is null;
alter table attend_private.mail_outbox enable row level security;
revoke all on attend_private.mail_outbox from public,anon,authenticated;

-- Helpers ------------------------------------------------------------------------------------
create or replace function attend_private.plan_price(plan text)
 returns bigint language sql immutable set search_path to ''
as $function$select case when plan='premium' then 99900::bigint else 69900::bigint end$function$;

create or replace function attend_private.is_special(t uuid)
 returns boolean language plpgsql stable security definer set search_path to ''
as $function$begin
 return exists(select from attend_private.internal_companies where tenant_id=t)
  or exists(select from attend_private.tenants where id=t and(payload->>'billingStatus'='exempt'or coalesce(payload->>'special','')='true'));
end$function$;

create or replace function attend_private.queue_mail(t uuid, kind text, data jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare address text;begin
 select u.email into address from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=t and m.role='owner' order by u.created_at limit 1;
 if address is null then return;end if;
 insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload)
 values(t,address,kind,coalesce(data,'{}')||jsonb_build_object('company',(select payload->>'name' from attend_private.tenants where id=t)));
end$function$;

create or replace function attend_private.clean_billing_profile(p jsonb)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$begin
 perform attend_private.require_json(p,array['name','company','address','city','postalCode','phone','country','plan','paymentMethod','consent'],array['string','string','string','string','string','string','string','string','string','boolean'],'INVALID_PROFILE');
 if p->>'plan'not in('standard','premium')or p->>'paymentMethod'not in('card','apple_pay')or p->>'consent'<>'true'then raise exception 'INVALID_PROFILE';end if;
 if length(trim(p->>'name'))not between 2 and 100 or length(trim(p->>'company'))not between 1 and 80 or length(trim(p->>'address'))not between 3 and 300 or length(trim(p->>'city'))not between 2 and 100 or length(trim(p->>'postalCode'))not between 2 and 20 or length(trim(p->>'phone'))not between 7 and 30 or p->>'country'not in('EG','SA','AE')then raise exception 'INVALID_PROFILE';end if;
 return jsonb_build_object('name',trim(p->>'name'),'company',trim(p->>'company'),'address',trim(p->>'address'),'city',trim(p->>'city'),'postalCode',trim(p->>'postalCode'),'phone',trim(p->>'phone'),'country',p->>'country','plan',p->>'plan','paymentMethod',p->>'paymentMethod','consent',true);
end$function$;

revoke all on function attend_private.plan_price(text) from public;
revoke all on function attend_private.is_special(uuid) from public;
revoke all on function attend_private.queue_mail(uuid,text,jsonb) from public;
revoke all on function attend_private.clean_billing_profile(jsonb) from public;
