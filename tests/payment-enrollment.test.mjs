import{test,before,after}from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{pgcrypto}from'@electric-sql/pglite/contrib/pgcrypto';import{currentDatabase,harness,uid}from'./helpers/qa-fixture.mjs';
let db,h;let serial=9100000;
const profile={name:'Checkout QA',company:'Checkout-first QA',address:'Fictional QA address',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan:'premium',paymentMethod:'card',consent:true};

test('existing unconfirmed account requires its actual bcrypt password, while confirmed accounts are never claimed',async()=>{
 const user=uid(),email=user+'@example.invalid',password='Fictional-only-enrollment-QA-123';
 await db.query("insert into auth.users(id,email,encrypted_password)values($1,$2,extensions.crypt($3,extensions.gen_salt('bf')))",[user,email,password]);
 assert.equal((await call('admit',{email,password:'incorrect-password',ipHash:'a'.repeat(64)})).error,'ACCOUNT_EXISTS');
 assert.equal((await call('admit',{email,password,ipHash:'a'.repeat(64)})).userId,user);
 await db.query('update auth.users set email_confirmed_at=now()where id=$1',[user]);
 assert.equal((await call('admit',{email,password,ipHash:'a'.repeat(64)})).error,'ACCOUNT_EXISTS');
});
test('signup admission limits repeated email attempts and blocks invited employee emails',async()=>{
 const email=uid()+'@example.invalid',password='Fictional-only-enrollment-QA-123';
 for(let i=0;i<5;i++)assert.equal((await call('admit',{email,password,ipHash:String(i).repeat(64)})).newUser,true);
 assert.equal((await call('admit',{email,password,ipHash:'f'.repeat(64)})).error,'ENROLLMENT_RATE_LIMIT');
 const f=await pending();const ownEmail=f.owner+'@example.invalid';
 assert.equal((await call('admit',{email:ownEmail,password,ipHash:'b'.repeat(64)})).error,'ACCOUNT_EXISTS');
});
before(async()=>{db=await currentDatabase({extensions:{pgcrypto}});h=harness(db);await db.exec('create extension pgcrypto with schema extensions;alter table auth.users add column encrypted_password text;');await db.exec(await readFile(new URL('../supabase/payment-enrollment.sql',import.meta.url),'utf8'));await db.query('insert into vault.decrypted_secrets values($1,$2)',['hodoory_paymob_test_v1',JSON.stringify({mode:'test',integrationId:12345,publicKey:'egy_pk_test_fixture',secretKey:'egy_sk_test_fixture',hmac:'fixture-only-hmac-secret'})])});after(async()=>db?.close());
const call=(a,b)=>h.as(null,()=>h.rpc('hodoory_enrollment_service',[a,b]),'service_role');
test('payment-activated identity cannot claim an unrelated company invitation without email ownership verification',async()=>{
 await db.exec("alter table auth.users add column raw_app_meta_data jsonb default '{}';");
 await db.exec(await readFile(new URL('../supabase/payment-enrollment-invites.sql',import.meta.url),'utf8'));
 const f=await pending(),other=await h.fixture();
 await db.query("update auth.users set email_confirmed_at=now(),raw_app_meta_data='{\"email_ownership_verified\":false}'where id=$1",[f.owner]);
 await h.command(other,{type:'employee.save',id:uid(),name:'Invited QA',email:f.owner+'@example.invalid',title:'QA',role:'employee',branchId:other.branch,salary:1000,active:true,leaveBalance:0,permissionBalance:0});
 await assert.rejects(h.as(f.owner,()=>h.rpc('hodoory_employee_claim',[other.tenant,'Unverified purchaser'])),/VERIFY_EMAIL_FIRST/);
 const ownTenant=(await db.query('select tenant_id from attend_private.billing_attempts where id=$1',[f.a.id])).rows[0].tenant_id;
 assert.equal(await h.as(f.owner,()=>h.rpc('hodoory_employee_claim',[ownTenant,'QA owner'])),ownTenant);
});
const billing=(a,b)=>h.as(null,()=>h.rpc('hodoory_billing_service',[a,b]),'service_role');
async function pending(){const owner=uid(),tokenHash=uid().replaceAll('-','').repeat(2);await db.query('insert into auth.users(id,email)values($1,$2)',[owner,owner+'@example.invalid']);const a=await call('prepare',{userId:owner,profile,tokenHash});const orderId=String(serial++),transactionId=String(serial++);await billing('bind',{id:a.id,orderId,intentionId:'fixture',url:'https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_fixture&clientSecret=fixture'});return{owner,tokenHash,a,event:{mode:'test',transactionId,orderId,integrationId:'12345',amountMinor:99900,currency:'EGP',state:'confirmed'}}}
test('checkout-first pending owner stays unconfirmed and cannot enter workspace or consume handoff',async()=>{const f=await pending();assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId})).state,'pending');assert.equal((await db.query('select email_confirmed_at from auth.users where id=$1',[f.owner])).rows[0].email_confirmed_at,null);assert.equal((await db.query("select payload->>'billingStatus' state from attend_private.tenants t join attend_private.billing_attempts a on a.tenant_id=t.id where a.id=$1",[f.a.id])).rows[0].state,'pending_verification');await assert.rejects(h.as(f.owner,()=>h.rpc('hodoory_start',[profile])),/VERIFY_EMAIL_FIRST/);});
test('handoff requires signed-ledger final payment, exact transaction and secret browser token, and consumes once',async()=>{const f=await pending();await billing('callback',{...f.event,state:'pending'});assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId})).state,'pending');await billing('callback',f.event);assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:'999'})).state,'pending');assert.equal((await call('consume',{tokenHash:'0'.repeat(64),transactionId:f.event.transactionId})).state,'signin');const done=await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId});assert.equal(done.state,'confirmed');assert.equal(done.userId,f.owner);assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId})).state,'signin');});
test('refund, expired browser capability and public callers never get an account handoff',async()=>{const f=await pending();await billing('callback',f.event);await billing('callback',{...f.event,state:'reversed'});assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId})).state,'reversed');await db.query("update attend_private.enrollments set expires_at=now()-interval '1 second'where token_hash=$1",[f.tokenHash]);assert.equal((await call('consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId})).state,'signin');for(const role of['anon','authenticated'])await assert.rejects(h.as(f.owner,()=>h.rpc('hodoory_enrollment_service',['consume',{tokenHash:f.tokenHash,transactionId:f.event.transactionId}]),role),/permission denied/);});
test('failed gateway setup can retry without creating a second company or changing the saved price',async()=>{const f=await pending();await db.query("update attend_private.billing_attempts set state='failed'where id=$1",[f.a.id]);const next=await call('retry',{tokenHash:f.tokenHash});assert.notEqual(next.id,f.a.id);assert.equal(next.amountMinor,99900);assert.equal((await db.query('select count(*)::int n from attend_private.members where user_id=$1',[f.owner])).rows[0].n,1);});

