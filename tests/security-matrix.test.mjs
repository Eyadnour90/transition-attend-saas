import{before,after,test}from'node:test';import assert from'node:assert/strict';
import{currentDatabase,harness,uid}from'./helpers/qa-fixture.mjs';
let db,h,a,b,worker,manager;before(async()=>{db=await currentDatabase();h=harness(db);a=await h.fixture();b=await h.fixture('standard');worker=await h.member(a);manager=await h.member(a,'manager')});after(async()=>await db?.close());
test('round 1: private tables and privileged service wrappers deny direct client access',async()=>{
 const tables=(await db.query("select tablename from pg_tables where schemaname='attend_private'")).rows;
 for(const role of['anon','authenticated']){await h.as(worker.user,async()=>{for(const t of tables)await assert.rejects(db.query('select * from attend_private.'+t.tablename+' limit 1'),/permission denied/);for(const name of['attend_service','hodoory_worker'])await assert.rejects(h.rpc(name,['media.expired',{}]),/permission denied/)},role)}
 await assert.rejects(h.as(null,()=>h.rpc('hodoory_identity')),/UNAUTHENTICATED/);
});
test('round 1: forged object IDs cannot cross tenants for every object-changing command',async()=>{
 const foreign=await h.snapshot(b),eid=foreign.employees[0].id;
 const bodies=[{type:'employee.save',id:eid,name:'Attack',email:'attack@example.invalid',role:'owner',salary:1,leaveBalance:1,permissionBalance:1,active:true,branchId:a.branch},{type:'branch.save',id:b.branch,name:'Attack',lat:30,lng:31,radius:100},{type:'adjustment.add',employeeId:eid,month:a.month,kind:'bonus',mode:'cash',value:9,reason:'Attack'},{type:'attendance.manual',employeeId:eid,day:a.today,inTime:'09:00',outTime:'17:00',reason:'Attack'},{type:'request.add',employeeId:eid,kind:'leave',start:a.today,end:a.today,minutes:0,days:1,reason:'Attack',weekdays:[]},{type:'member.attach',employeeId:eid}];
 const before=await h.snapshot(b);for(const body of bodies)await assert.rejects(h.command(a,body),/FORBIDDEN|EMPLOYEE_NOT_FOUND/);assert.deepEqual(await h.snapshot(b),before);
});
test('round 1: another actor cannot reuse an owner receipt to replay a money command',async()=>{
 const key=uid(),body={type:'adjustment.add',employeeId:worker.id,month:a.month,kind:'bonus',mode:'cash',value:17,reason:'QA receipt actor'};
 await h.command(a,body,a.owner,key);await assert.rejects(h.command(a,body,worker.user,key),/IDEMPOTENCY_MISMATCH/);await assert.rejects(h.command(b,body,a.owner,key),/FORBIDDEN/);assert.equal((await h.snapshot(a)).adjustments.filter(x=>x.reason==='QA receipt actor').length,1);
});
test('round 1: manager cannot see other branches or peer payroll, even after a branch transfer',async()=>{
 const branch=uid();await h.command(a,{type:'branch.save',id:branch,name:'Other branch',lat:30,lng:31,radius:100});const other=await h.member(a,'employee',branch);
 const view=await h.snapshot(a,manager.user);assert(view.employees.every(e=>e.branchId===a.branch));assert(view.employees.filter(e=>e.id!==manager.id).every(e=>!Object.hasOwn(e,'salary')));assert(!view.employees.some(e=>e.id===other.id));
 await h.command(a,{...manager.body,branchId:branch});assert((await h.snapshot(a,manager.user)).employees.every(e=>e.branchId===branch));
 await h.command(a,{...manager.body,role:'employee'});assert.equal((await h.snapshot(a,manager.user)).employees.length,1);await assert.rejects(h.command(a,{type:'month.close',month:a.month,reason:'Attack'},manager.user),/FORBIDDEN/);
});
test('round 1: forged metadata never grants platform access and realtime tenant topics are isolated',async()=>{
 await db.query("update auth.users set raw_user_meta_data='{\"role\":\"platform_owner\",\"tenantId\":\"forged\"}'where id=$1",[worker.user]);const id=await h.as(worker.user,()=>h.rpc('hodoory_identity'));assert.equal(id.role,'customer');assert.deepEqual(id.companies,[]);
 for(const topic of['hodoory:platform','hodoory:'+b.tenant]){const r=await h.as(worker.user,()=>db.query('select attend_private.can_listen($1) allowed',[topic]));assert.notEqual(r.rows[0].allowed,true)}
});
