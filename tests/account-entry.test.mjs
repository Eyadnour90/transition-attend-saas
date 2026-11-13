import test from'node:test';import assert from'node:assert/strict';import{currentDatabase}from'./helpers/current-database.mjs';
const owner='10000000-0000-4000-8000-000000000001',employee='10000000-0000-4000-8000-000000000002';
test('Subscriber entry follows server roles, rejects employee-only accounts and preserves company access',async()=>{
 const db=await currentDatabase();try{
 await db.exec(`insert into auth.users(id,email,email_confirmed_at)values('${owner}','owner@example.test',now()),('${employee}','employee@example.test',now());set request.jwt.claim.sub='${owner}';set role authenticated;`);
 const tenant=(await db.query("select public.attend_onboard('Company','premium') as id")).rows[0].id;
 await db.exec('reset role');const branch=(await db.query('select id from attend_private.branches where tenant_id=$1',[tenant])).rows[0].id;
 const eid='10000000-0000-4000-8000-000000000003';
 await db.query(`insert into attend_private.employees(id,tenant_id,payload)values($1,$2,jsonb_build_object('name','Worker','email','employee@example.test','role','employee','branchId',$3::text,'active',true,'salary',1000,'leaveBalance',21,'permissionBalance',4))`,[eid,tenant,branch]);
 await db.query("update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt','2099-01-01')where id=$1",[tenant]);
 await db.query("update auth.users set raw_user_meta_data=' {\"enrollment\":\"paymob_paid\",\"role\":\"owner\"}'::jsonb where id=$1",[employee]);
 const look=await db.query("select public.hodoory_subscriber_lookup('employee@example.test',repeat('a',64))as gate,public.hodoory_subscriber_lookup('owner@example.test',repeat('b',64))as ownergate");assert.equal(look.rows[0].gate.allowed,false);assert.equal(look.rows[0].ownergate.allowed,true);
 await db.exec(`set request.jwt.claim.sub='${employee}';set role authenticated;`);await db.query('select public.hodoory_employee_claim($1,null)',[tenant]);
 const identity=(await db.query('select public.hodoory_identity()as value')).rows[0].value;assert.equal(identity.entry,'employee');assert.deepEqual(identity.ownedCompanies,[]);
 await assert.rejects(db.query('select public.attend_workspace(null,null)'),/SUBSCRIBER_NOT_REGISTERED/);
 const ws=(await db.query('select public.attend_workspace($1,null)as value',[tenant])).rows[0].value;assert.equal(ws.me.role,'employee');assert.equal(ws.employees.length,1);
 await assert.rejects(db.query("select public.attend_onboard('Unauthorized company','premium')"),/SUBSCRIBER_NOT_REGISTERED/);
 await assert.rejects(db.query("select public.hodoory_subscriber_lookup('owner@example.test',repeat('b',64))"),/permission denied/);
 await db.exec(`reset role;set request.jwt.claim.sub='${owner}';set role authenticated;`);
 const actual=(await db.query('select public.hodoory_identity()as value')).rows[0].value;assert.equal(actual.entry,'subscriber');assert.equal(actual.ownedCompanies[0].id,tenant);
 }finally{await db.close()}
});
