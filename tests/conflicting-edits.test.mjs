import{before,after,test}from'node:test';import assert from'node:assert/strict';import{currentDatabase,harness,uid}from'./helpers/qa-fixture.mjs';
let db,h;before(async()=>{db=await currentDatabase() ;h=harness(db)});after(async()=>await db?.close());
test('round 4: an old employee form must not overwrite a later salary or balance change',async()=>{
 const f=await h.fixture(),worker=await h.member(f),before=(await h.snapshot(f)).employees.find(e=>e.id===worker.id);
 await h.command(f,{...worker.body,salary:15000,expectedEmployee:before});
 await assert.rejects(h.command(f,{...worker.body,title:'Older browser form',expectedEmployee:before}),/STALE_EMPLOYEE/);
 const after=(await h.snapshot(f)).employees.find(e=>e.id===worker.id);assert.equal(after.salary,15000);assert.notEqual(after.title,'Older browser form');
});
test('round 4: an acknowledgement retry still works after the employee version has changed',async()=>{
 const f=await h.fixture(),worker=await h.member(f),before=(await h.snapshot(f)).employees.find(e=>e.id===worker.id),key=uid(),body={...worker.body,salary:13000,expectedEmployee:before};
 await h.command(f,body,f.owner,key);await h.command(f,{...worker.body,salary:14000});await h.command(f,body,f.owner,key);assert.equal((await h.snapshot(f)).employees.find(e=>e.id===worker.id).salary,14000);
});
test('round 4: approving leave invalidates an earlier employee balance form',async()=>{
 const f=await h.fixture(),worker=await h.member(f),before=(await h.snapshot(f)).employees.find(e=>e.id===worker.id);
 await h.command(f,{type:'request.add',employeeId:worker.id,kind:'leave',start:f.today,end:f.today,minutes:0,days:1,weekdays:[],reason:'QA leave'});const request=(await h.snapshot(f)).requests[0];await h.command(f,{type:'request.decide',id:request.id,approve:true,reason:'QA approve'});
 await assert.rejects(h.command(f,{...worker.body,title:'Old form',expectedEmployee:before}),/STALE_EMPLOYEE/);assert.equal((await h.snapshot(f)).employees.find(e=>e.id===worker.id).leaveBalance,20);
});
