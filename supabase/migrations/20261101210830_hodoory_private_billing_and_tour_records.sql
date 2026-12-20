-- Apply after schema.sql and storage.sql. No card numbers or CVC are stored here.
create table attend_private.billing_profiles(tenant_id uuid primary key references attend_private.tenants(id),user_id uuid not null references auth.users(id),payload jsonb not null,created_at timestamptz not null default now());
create table attend_private.trial_claims(user_id uuid primary key references auth.users(id),tenant_id uuid not null unique references attend_private.tenants(id),started_at timestamptz not null default now(),ends_at timestamptz not null,provider_reference text not null);
create table attend_private.worker_config(key text primary key,payload jsonb not null);
create table attend_private.tour_claims(ip_hash text primary key,token_hash text unique not null,started_at timestamptz not null default now(),expires_at timestamptz not null);
create table attend_private.worker_runs(id bigint generated always as identity primary key,job text not null,ok boolean not null,detail jsonb,at timestamptz not null default now());
create index hodoory_billing_user on attend_private.billing_profiles(user_id);
create index hodoory_worker_runs_at on attend_private.worker_runs(at);
alter table attend_private.media alter column employee_id drop not null;
alter table attend_private.messages add column attachment_id uuid references attend_private.media(id) on delete set null;
create index hodoory_message_attachment on attend_private.messages(attachment_id);
do $$declare tab text;begin foreach tab in array array['billing_profiles','trial_claims','worker_config','tour_claims','worker_runs']loop execute format('alter table attend_private.%I enable row level security',tab);execute format('revoke all on attend_private.%I from public,anon,authenticated',tab);end loop;end$$;
-- Platform owner assignment is a separate operator action after verified email ownership.
