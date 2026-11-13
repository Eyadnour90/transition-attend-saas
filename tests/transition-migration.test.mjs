import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';
import{currentDatabase}from'./helpers/current-database.mjs';
import{verifyTransitionPassword}from'../supabase/functions/_shared/transition-password.ts';
import{billingState}from'../lib/domain.ts';
test('Legacy PBKDF2 matches existing eight-character passwords and rejects changed passwords',async()=>{
 const salt='legacy-test-salt',password='eight888';const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:100000},key,256);const hash=Buffer.from(bits).toString('base64url');
 assert.equal(await verifyTransitionPassword(password,salt,hash),true);assert.equal(await verifyTransitionPassword(password+'x',salt,hash),false);
});
test('Exempt internal companies remain active with expired dates; paying tenants retain their lock',()=>{
 assert.equal(billingState({billingStatus:'exempt',expiresAt:'2000-01-01'}),'active');assert.equal(billingState({billingStatus:'trial',expiresAt:'2000-01-01'}),'blocked');
});
test('Migration schema enforces private credentials and separates internal identity without granting customer access',async()=>{
 const db=await currentDatabase();try{
 await db.exec('alter table auth.users add column encrypted_password text;');await db.exec(await readFile(new URL('../supabase/transition-migration.sql',import.meta.url),'utf8'));
 const owner='10000000-0000-4000-8000-000000000001',tenant='20000000-0000-4000-8000-000000000001';
 await db.exec(`insert into auth.users(id,email,email_confirmed_at)values('${owner}','owner@example.test',now());insert into attend_private.platform_staff values('${owner}','platform_owner',true);insert into attend_private.tenants(id,payload)values('${tenant}','{"name":"Transition","plan":"premium","expiresAt":"2000-01-01"}');insert into attend_private.internal_companies(tenant_id,owner_id)values('${tenant}','${owner}');`);
 assert.equal((await db.query(`select attend_private.is_live('${tenant}') as ok`)).rows[0].ok,true);
 await db.exec(`set request.jwt.claim.sub='${owner}';set role authenticated;`);
 const identity=(await db.query('select public.hodoory_identity() as value')).rows[0].value;assert.equal(identity.internalCompany.id,tenant);assert.deepEqual(identity.companies,[]);
 await assert.rejects(db.query('select *from attend_private.transition_users'),/permission denied/);
 await assert.rejects(db.query(`select public.hodoory_transition_service('pending','{}')`),/permission denied/);
 }finally{await db.close()}
});
