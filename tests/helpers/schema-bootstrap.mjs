// Local-only stubs for Supabase identity/storage/Realtime. Never a deployed Auth service.
export const BOOTSTRAP_SQL=`set timezone='Africa/Cairo';create role anon;create role authenticated;create role service_role;
 create schema auth;grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}');
 create function auth.uid()returns uuid language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',nullif(current_setting('request.jwt.claim.sub',true),''))::uuid$$;
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
 create function auth.jwt()returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,jsonb_build_object('sub',auth.uid(),'session_id',auth.uid(),'role',current_user))$$;
 create function auth.qa_session()returns trigger language plpgsql as $$begin insert into auth.sessions(id,user_id)values(new.id,new.id);return new;end$$;
 create trigger qa_session after insert on auth.users for each row execute function auth.qa_session();
 create schema storage;grant usage on schema storage to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
 alter table storage.objects enable row level security;grant select on storage.objects to authenticated;
 create schema realtime;grant usage on schema realtime to authenticated;
 create table realtime.messages(extension text);alter table realtime.messages enable row level security;
 create function realtime.topic()returns text language sql as $$select current_setting('realtime.topic',true)$$;
 create function realtime.send(jsonb,text,text,boolean)returns void language plpgsql as $$begin return;end$$;
 create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
 create schema extensions;`;
export const SCHEMA_FILES=['schema.sql','storage.sql','hodoory.sql','media-variable-fix.sql','company-portal.sql','quality-fixes.sql','input-integrity.sql','policy-integer-guards.sql','performance.sql','queue-performance.sql','media-revocation.sql','session-and-edit-guards.sql','decimal-accounting.sql','staff-permissions.sql','payment-return.sql','paymob-test.sql','maintenance-reconciliation.sql','onboarding-local-date.sql','employee-files.sql','employee-schedules.sql','request-entitlements.sql','employee-loans.sql','advanced-leave.sql','employee-insurance.sql','tour-visits.sql','tour-visits-geolocation.sql','reports.sql','ask-hodoory-v2.sql','ask-hodoory-payroll.sql','ask-hodoory-policy.sql','employee-custody.sql','requests-and-missions.sql','mission-record-privacy.sql','hr-service-desk.sql','session-token-revocation.sql','employee-archive-and-upload-retries.sql','account-entry.sql','workspace-readiness.sql','flexible-permission-window.sql','hr-financial-delegation.sql','permissions-catalog.sql','import-entitlement-repair.sql','permission-changes.sql','transition-attendance-exempt.sql','employee-import.sql'];



