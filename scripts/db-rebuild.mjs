// Rebuilds the database from supabase/migrations/ (the exact SQL applied on production,
// exported from supabase_migrations.schema_migrations) inside a throwaway in-memory PGlite,
// with local stubs for Supabase services (auth, storage, realtime, vault, pg_cron, pg_net).
// Prints a JSON map {signature: sha256 of normalised function definition}.
// Usage: node scripts/db-rebuild.mjs [--defs out.json] [--snapshot]
// --snapshot rewrites supabase/production-functions.json from the rebuild: only after the same
// migration is applied on production and the production hashes were checked (see supabase/migrations/README.md).
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {BOOTSTRAP_SQL} from '../tests/helpers/schema-bootstrap.mjs';

export const STUBS = `
 create extension if not exists pgcrypto with schema extensions;
 do $$begin if not exists(select 1 from pg_roles where rolname='supabase_realtime_admin')then create role supabase_realtime_admin;end if;
 if not exists(select 1 from pg_roles where rolname='authenticator')then create role authenticator;end if;
 if not exists(select 1 from pg_roles where rolname='supabase_auth_admin')then create role supabase_auth_admin;end if;
 if not exists(select 1 from pg_roles where rolname='postgres')then create role postgres;end if;end$$;
 create table if not exists auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid,status text,factor_type text);
 create schema if not exists cron;create table if not exists cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text,active boolean default true);
 create table if not exists cron.job_run_details(runid bigserial,jobid bigint,status text,return_message text,start_time timestamptz,end_time timestamptz);
 create or replace function cron.schedule(n text,s text,c text)returns bigint language sql as $f$insert into cron.job(jobname,schedule,command)values(n,s,c)on conflict(jobname)do update set schedule=excluded.schedule,command=excluded.command returning jobid$f$;
 create or replace function cron.alter_job(job_id bigint,schedule text default null,command text default null,database text default null,username text default null,active boolean default null)returns void language sql as $f$update cron.job set active=coalesce(alter_job.active,cron.job.active) where jobid=job_id$f$;
 create or replace function cron.unschedule(n text)returns boolean language sql as $f$with d as(delete from cron.job where jobname=n returning 1)select exists(select 1 from d)$f$;
 create schema if not exists net;
 create or replace function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000)returns bigint language sql as $f$select 1::bigint$f$;
 create or replace function net.http_get(url text,params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000)returns bigint language sql as $f$select 1::bigint$f$;
 create table if not exists net._http_response(id bigint,status_code int,content text,created timestamptz default now());
 alter table vault.decrypted_secrets add column if not exists id uuid default gen_random_uuid();
 create table if not exists vault.secrets(id uuid default gen_random_uuid(),name text,secret text);
 create or replace function vault.create_secret(s text,n text default null,d text default null)returns uuid language sql as $f$insert into vault.decrypted_secrets(name,decrypted_secret)values(n,s) returning id$f$;
 create or replace function vault.update_secret(i uuid,s text default null,n text default null,d text default null)returns void language sql as $f$update vault.decrypted_secrets set decrypted_secret=coalesce(s,decrypted_secret) where id=i$f$;
 create table if not exists storage.buckets_stub(x int);
 do $$begin if not exists(select 1 from pg_publication where pubname='supabase_realtime')then create publication supabase_realtime;end if;end$$;
`;

const normalise = def => def.replace(/\s+/g, ' ').trim();
export async function rebuild({log = () => {}, keepOpen = false} = {}) {
  const db = new PGlite({extensions: {pgcrypto}});
  await db.exec(BOOTSTRAP_SQL);
  await db.exec(STUBS);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).filter(f => /^\d{14}_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    let sql = await readFile(new URL(file, dir), 'utf8');
    sql = sql.replace(/create extension if not exists (pg_cron|pg_net)[^;]*;/gi, '');
    try { await db.exec(sql); log('ok ' + file); }
    catch (e) { throw Error(`MIGRATION_FAILED ${file}: ${e.message}`); }
  }
  const {rows} = await db.query(`select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' sig, pg_get_functiondef(p.oid) def
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('attend_private','public') and p.prokind in ('f','p') order by 1`);
  const defs = Object.fromEntries(rows.map(r => [r.sig, r.def]));
  if (keepOpen) return {files: files.length, defs, db};
  await db.close();
  return {files: files.length, defs};
}
export const hashes = defs => Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, createHash('sha256').update(normalise(v)).digest('hex')]));

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv.indexOf('--defs');
  const result = await rebuild({log: m => console.error(m)});
  if (out > 0) await writeFile(process.argv[out + 1], JSON.stringify(result.defs));
  if (process.argv.includes('--snapshot')) {
    const sorted = Object.fromEntries(Object.entries(hashes(result.defs)).sort(([a], [b]) => a < b ? -1 : 1));
    await writeFile(new URL('../supabase/production-functions.json', import.meta.url), JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"') + '\n');
  }
  console.log(JSON.stringify({migrations: result.files, functions: Object.keys(result.defs).length}));
}
