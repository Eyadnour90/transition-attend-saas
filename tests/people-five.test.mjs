import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {currentDatabase,harness} from './helpers/qa-fixture.mjs';
let db,h;
before(async()=>{db=await currentDatabase({extensions:{pgcrypto}});
await db.exec('create extension pgcrypto with schema extensions');
for(const file of ['device-policy','delegated-review','staff-controls'])await db.exec(await readFile('supabase/'+file+'.sql','utf8'));h=harness(db);await db.exec(await readFile('supabase/phase-three.sql','utf8'));await db.exec(await readFile('supabase/attendance-completion.sql','utf8'));await db.exec(await readFile('supabase/payroll-v4.sql','utf8'));await db.exec(await readFile('supabase/people-five.sql','utf8'))});
after(async()=>db?.close());
const api=(f,op='view',p={},u=f.owner)=>h.as(u,()=>h.rpc('hodoory_people',[f.tenant,op,p]));
test('organization isolates companies and blocks cycles',async()=>{
 const f=await h.fixture(),a=await h.member(f),b=await h.member(f),other=await h.fixture();
 await assert.rejects(api(f,'view',{},other.owner),/FORBIDDEN/);
 const {id}=await api(f,'unit',{kind:'department',title:'Finance'});
 await api(f,'assign',{employee:a.id,department:id,manager:b.id});
 await assert.rejects(api(f,'assign',{employee:b.id,manager:a.id}),/MANAGER_CYCLE/);
 assert.equal((await api(f)).units.length,1)
});
test('department rights revoke, contract notifications deduplicate and only addressee signs',async()=>{
 const f=await h.fixture(),a=await h.member(f),b=await h.member(f),c=await h.member(f);
 const {id}=await api(f,'unit',{kind:'department',title:'Finance'});
 await api(f,'assign',{employee:a.id,department:id});
 await api(f,'scope',{employee:b.id,department:id,kind:'people',status:'grant'});
 const data={employee:a.id,title:'Trial',kind:'probation',starts:f.today,until:f.today};
 await api(f,'create',data,b.user);await assert.rejects(api(f,'create',{...data,employee:c.id},b.user),/FORBIDDEN/);
 await api(f,'scope',{employee:b.id,department:id,kind:'people',status:'revoke'});
 await assert.rejects(api(f,'create',data,b.user),/FORBIDDEN/);
 const doc=await api(f,'create',{...data,kind:'contract',body:'Employment terms'});
 await db.exec('select attend_private.hr5_alert()');
 assert.equal((await db.query('select count(*)::int n from attend_private.hr5_alerts where case_id=$1',[doc.id])).rows[0].n,1);
 await assert.rejects(api(f,'sign',{id:doc.id,confirm:true},c.user),/FORBIDDEN/);
 await api(f,'sign',{id:doc.id,confirm:true},a.user);
 await assert.rejects(api(f,'sign',{id:doc.id,confirm:true},a.user));
 assert.equal((await api(f,'view',{},a.user)).cases.find(x=>x.id===doc.id).signature.sha256.length,64)
});
test('manager, self, nominated peer and performance award only once',async()=>{
 const f=await h.fixture(),a=await h.member(f),mgr=await h.member(f,'manager'),c=await h.member(f);
 await api(f,'assign',{employee:a.id,manager:mgr.id});
 const {id}=await api(f,'create',{employee:a.id,title:'Target',kind:'kpi',starts:f.today,until:f.today,target:25,amount:1000});
 const score=(u,v)=>api(f,'score',{id,score:v,body:'QA'},u);
 await score(a.user,95);await score(mgr.user,80);await assert.rejects(score(c.user,100),/FORBIDDEN/);
 await api(f,'invite',{id,manager:c.id},mgr.user);await score(c.user,90);
 assert.equal((await api(f,'view',{},c.user)).cases.find(x=>x.id===id).amount,null);
 await api(f,'assign',{employee:a.id,manager:c.id});
 await assert.rejects(api(f,'decide',{id,status:'done'},c.user),/MANAGER_REQUIRED/);
 await api(f,'assign',{employee:a.id,manager:mgr.id});
 await api(f,'decide',{id,status:'done'},mgr.user);
 await api(f,'award',{id,confirm:true});await assert.rejects(api(f,'award',{id,confirm:true}));
 assert.equal((await h.snapshot(f)).adjustments.filter(x=>x.amount===800).length,1)
});
test('transfer updates branch, signed clearance and authorized separation archive employee',async()=>{
 const f=await h.fixture(),a=await h.member(f);
 const branch=crypto.randomUUID();await h.command(f,{type:'branch.save',id:branch,name:'West',lat:30,lng:31,radius:120});
 const create=async kind=>(await api(f,'create',{employee:a.id,title:'New title',body:'QA',kind,...(kind==='transfer'?{branch}:{})},kind==='clearance'?f.owner:a.user)).id;
 for(const kind of ['transfer','change'])await api(f,'decide',{id:await create(kind),status:'done'});
 const row=(await h.snapshot(f)).employees.find(x=>x.id===a.id);assert.equal(row.title,'New title');assert.equal(row.branchId,branch);
 const id=await create('resign');await api(f,'decide',{id,status:'done'});
 await assert.rejects(api(f,'archive',{id,confirm:true}),/CLEARANCE_BLOCKED/);
 const clear=await create('clearance');await api(f,'sign',{id:clear,confirm:true},a.user);await api(f,'decide',{id:clear,status:'done'});
 await api(f,'archive',{id,confirm:true});await assert.rejects(api(f,'view',{},a.user))
});
test('public applications never expose resumes, staged hiring is atomic',async()=>{
 const f=await h.fixture(),a=await h.member(f);
 const job=(await api(f,'publish',{title:'Accountant',body:'Test',branch:f.branch})).id;
 const anon=p=>h.as(null,()=>h.rpc('hodoory_careers',[f.tenant,job,p]),'anon');
 const p={email:'qa-candidate@example.com',name:'Candidate',consent:true,resume:'Financial accounting'};
 await anon(p);await anon(p);
 assert.equal(JSON.stringify(await anon(null)).includes(p.email),false);
 const list=(await api(f)).candidates;assert.equal(list.length,1);
 const id=list[0].id;
 await assert.rejects(api(f,'candidate',{id},a.user),/FORBIDDEN/);
 await assert.rejects(api(f,'hire',{id,revision:1,confirm:true,amount:10000}),/FORBIDDEN/);
 let revision=1;
 for(const status of ['screened','interview','evaluated','offer','accepted'])await api(f,'stage',{id,revision:revision++,status,body:'Confirmed',score:80,interview:'2026-12-21T10:00:00Z',offer:'Offer terms'});
 const hire=()=>api(f,'hire',{id,revision,confirm:true,amount:10000});
 const rec=await hire();await assert.rejects(hire(),/STALE_APPLICATION/);
 assert.ok((await api(f)).cases.some(x=>x.employee===rec.employee&&x.kind==='onboard'));
 assert.equal((await h.snapshot(f)).employees.find(x=>x.id===rec.employee).email,p.email)
});
