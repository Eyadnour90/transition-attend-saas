import{before,after,test}from'node:test';import assert from'node:assert/strict';import{currentDatabase,harness}from'./helpers/qa-fixture.mjs';
let db,h;before(async()=>{db=await currentDatabase();h=harness(db)});after(async()=>await db?.close());
test('round 5: changing the verified Auth email cannot retain a different invited employee identity',async()=>{
 const f=await h.fixture(),worker=await h.member(f);await db.query('update auth.users set email=$1 where id=$2',['changed@example.invalid',worker.user]);
 await assert.rejects(h.snapshot(f,worker.user),/FORBIDDEN/);await assert.rejects(h.command(f,{type:'support.send',subject:'Old identity',body:'QA'},worker.user),/FORBIDDEN/);assert.deepEqual(await h.as(worker.user,()=>h.rpc('hodoory_employee_routes')),[]);
});
test('round 5: a formerly verified employee must not retain data access when confirmation is removed',async()=>{
 const f=await h.fixture(),worker=await h.member(f);await db.query('update auth.users set email_confirmed_at=null where id=$1',[worker.user]);await assert.rejects(h.snapshot(f,worker.user),/FORBIDDEN/);
});
test('round 5: deactivation and role downgrade take effect against an already-open identity',async()=>{
 const f=await h.fixture(),worker=await h.member(f,'manager');await h.command(f,{...worker.body,role:'employee'});assert.equal((await h.snapshot(f,worker.user)).me.role,'employee');await h.command(f,{...worker.body,role:'employee',active:false});await assert.rejects(h.snapshot(f,worker.user),/FORBIDDEN/);await assert.rejects(h.as(worker.user,()=>h.rpc('hodoory_employee_claim',[f.tenant,null])),/EMPLOYEE_NOT_ALLOWED/);
});
test('round 5: revoked platform support cannot retain its old support permissions',async()=>{
 const f=await h.fixture(),support=await h.identity();await db.query("insert into attend_private.platform_staff values($1,'support',true)",[support]);await h.command(f,{type:'support.send',subject:'QA session ticket',body:'QA'});assert.equal((await h.snapshot(f,support)).me.role,'support');await db.query('update attend_private.platform_staff set active=false where user_id=$1',[support]);await assert.rejects(h.snapshot(f,support),/FORBIDDEN/);
});
