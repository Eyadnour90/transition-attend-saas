import{PGlite}from'@electric-sql/pglite';
import{readFile}from'node:fs/promises';
export async function currentDatabase({skip=[]}={}){
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
 create function auth.uid()returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create schema storage;grant usage on schema storage to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;grant select on storage.objects to authenticated;
 create schema realtime;grant usage on schema realtime to authenticated;
 create table realtime.messages(extension text);alter table realtime.messages enable row level security;
 create function realtime.topic()returns text language sql as $$select current_setting('realtime.topic',true)$$;
 create function realtime.send(jsonb,text,text,boolean)returns void language plpgsql as $$begin return;end$$;
 create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
 create schema extensions;`);
 for(const file of['schema.sql','storage.sql','hodoory.sql','media-variable-fix.sql','company-portal.sql','quality-fixes.sql','input-integrity.sql','policy-integer-guards.sql','performance.sql','queue-performance.sql']){
   if(skip.includes(file))continue;
   try{await db.exec(await readFile(new URL('../../supabase/'+file,import.meta.url),'utf8'))}catch(error){throw Error('SCHEMA_BOOTSTRAP '+file+': '+error.message)}
 }
 return db;
 }catch(error){await db.close();throw error}
}
