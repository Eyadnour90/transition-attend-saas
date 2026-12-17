import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {currentDatabase,harness} from './helpers/qa-fixture.mjs';
test('employee imports are isolated, atomic and cannot grant manager rights',async()=>{
 const db=await currentDatabase(),h=harness(db);
 try{
 await db.exec(await readFile('supabase/employee-import.sql','utf8'));
 const f=await h.fixture(),worker=await h.member(f);
 const row={name:'QA Test',title:'Editor',email:'test@example.invalid',branchId:f.branch,salary:1000.5,role:'owner',leaveBalance:21,permissionBalance:4};
 const run=(rows,user=f.owner)=>h.as(user,()=>h.rpc('hodoory_employee_import',[f.tenant,rows]));
 await assert.rejects(run([row],worker.user),/IMPORT_ROW_2/);
 await assert.rejects(run([row,{...row,email:row.email.toUpperCase()}]),/IMPORT_ROW_3/);
 assert.equal((await h.snapshot(f)).employees.some(e=>e.email===row.email),false);
 assert.equal(await run([row]),1);
 assert.equal((await h.snapshot(f)).employees.find(e=>e.email===row.email).role,'employee');
 }finally{await db.close()}
});
import {previewRows,columns} from '../lib/employee-import.ts';
import {reviewSeed} from '../lib/review.ts';
import {payrollCheck} from '../lib/payroll-check.ts';
import {meters} from '../lib/device-distance.ts';
test('preview checks branch, existing and repeated mail, salary precision, default balances and capacity',()=>{
 const s=reviewSeed(),row=['Test','A@company.invalid','Editor',s.branches[0].name,'١٢٣٫٤٥'];
 const check=rows=>previewRows([columns.ar,...rows],s);
 const [first,dup]=check([row,row]);
 assert.equal(first.error,'');assert.equal(first.body.salary,123.45);assert.equal(first.body.leaveBalance,s.company.policy.leaveDays);assert.equal(dup.error,'duplicate');
 for(const [col,val,err] of [[1,s.employees[0].email,'duplicate'],[3,'none','branch'],[4,'0.001','salary'],[4,'-100','salary'],[4,'','salary']])assert.equal(check([row.with(col,val)])[0].error,err);
 s.company.plan='standard';assert.equal(check(Array.from({length:27},(_,i)=>row.with(1,i+'@test.invalid'))).at(-1).error,'limit');
});
test('geofence distance and night shift review with flexible checkout across month end',()=>{
 const s=reviewSeed(),r=s.records[0];assert.equal(meters(30,31,{lat:30,lng:31}),0);assert.ok(meters(30.001,31,{lat:30,lng:31})>110);
 r.day='2026-11-30';r.inTime='22:20';r.policy={...r.policy,start:'22:00',end:'06:00',overnight:true,flexMinutes:30};s.company.policy.timezone='UTC';
 const check=time=>payrollCheck(s,'2026-11',new Date('2026-12-01T'+time+':00Z')).filter(x=>x.id===r.employeeId&&x.kind==='checkout');
 assert.equal(check('06:05').length,0);assert.equal(check('06:21').length,1);
 s.employees[1].salary=0;
 const flags=payrollCheck(s,'2026-11',new Date('2026-12-01T00:00Z'));
 assert.ok(flags.some(x=>x.kind==='salary'));assert.ok(flags.some(x=>x.kind==='request'));
});
