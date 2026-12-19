import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {currentDatabase,harness} from './helpers/qa-fixture.mjs';
let db,h;
before(async()=>{db=await currentDatabase({extensions:{pgcrypto}});
await db.exec('create extension pgcrypto with schema extensions');
for(const file of ['device-policy','delegated-review','staff-controls'])await db.exec(await readFile('supabase/'+file+'.sql','utf8'));h=harness(db);await db.exec(await readFile('supabase/phase-three.sql','utf8'));await db.exec(await readFile('supabase/attendance-completion.sql','utf8'));await db.exec(await readFile('supabase/payroll-v4.sql','utf8'));await db.exec(await readFile('supabase/people-five.sql','utf8'));await db.exec(await readFile('supabase/manager-report.sql','utf8'));await db.exec(await readFile('supabase/finance-access.sql','utf8'))});
after(async()=>db?.close());
test('owner-only, atomic reader grant, revocation, data limits and tenant boundaries',async()=>{
 const f=await h.fixture(),other=await h.fixture(),hr=await h.member(f,'hr'),e=await h.member(f);
 const call=(u,full=true)=>h.as(u,()=>h.rpc('hodoory_manager',[f.tenant,full]));
 for(const u of [e.user,hr.user,other.owner])await assert.rejects(call(u),/FORBIDDEN/);
 assert.equal((await call(hr.user,false)).allowed,false);
 const save=async managerAccess=>{
 const prev=(await h.snapshot(f)).employees.find(x=>x.id===hr.id);
 return h.command(f,{...prev,type:'employee.save',expectedEmployee:prev,managerAccess})
 };
 await save('confirm_read_only');
 assert.ok((await call(f.owner,false)).readers.includes(hr.id));
 const report=await call(hr.user);
 assert.equal(JSON.stringify(report).includes('salary'),false);
 assert.ok(report.summary.includes('تأخير'));
 await save('revoke');await assert.rejects(call(hr.user),/FORBIDDEN/);
 await save('confirm_read_only');
 await db.query("update attend_private.employees set payload=payload||'{\"active\":false}' where id=$1",[hr.id]);
 assert.equal((await call(f.owner,false)).readers.length,0)
});
import {insights} from '../lib/manager-report.ts';
test('daily report, 200 unique analyses, repeated lateness, holidays, history and deduplication',async()=>{
 const f=await h.fixture(),a=await h.member(f);
 await db.query(`insert into attend_private.records(tenant_id,employee_id,day,payload)
 select $1,$2,$3::date-i,'{"inTime":"10:00","outTime":"18:00","lateMinutes":60,"policy":{"grace":15,"start":"09:00","end":"18:00"}}'::jsonb from generate_series(1,3)i`,[f.tenant,a.id,f.today]);
 await db.query(`insert into attend_private.records(tenant_id,employee_id,day,payload)values($1,$2,$3::date-4,'{"inTime":"","policy":{"start":"09:00","end":"18:00"}}')`,[f.tenant,a.id,f.today]);
 await db.query(`insert into attend_private.requests(tenant_id,employee_id,payload)values($1,$2,jsonb_build_object('kind','leave','status','approved','start',$3::date-4,'end',$3::date-4))`,[f.tenant,a.id,f.today]);
 for(let i=0;i<2;i++)await db.query("select attend_private.manager_daily(($1::date+time '10:00')at time zone 'Africa/Cairo')",[f.today]);
 const digest=await h.as(f.owner,()=>h.rpc('hodoory_manager',[f.tenant,true]));
 const rows=insights(digest);
 assert.equal(rows.length,200);assert.equal(new Set(rows.map(x=>x.title)).size,200);
 assert.equal(rows[11].value,'1');assert.equal(rows[9].value,'+3');
 assert.equal(rows[17].value,'—');assert.equal(digest.days.length,1);
 assert.equal((await db.query("select count(*)::int n from attend_private.notices where tenant_id=$1 and title like 'المدير الذكي%' ",[f.tenant])).rows[0].n,1)
});
test('finance needs a distinct explicit owner grant, masks accounts and cannot approve or write',async()=>{
 const f=await h.fixture(),hr=await h.member(f,'hr'),e=await h.member(f),other=await h.fixture();
 const rpc=(u,m=f.month)=>h.as(u,()=>h.rpc('hodoory_finance_access',[f.tenant,m]));
 const save=async(person,changes,user=f.owner)=>{
 const prev=(await h.snapshot(f)).employees.find(x=>x.id===person.id);
 return h.command(f,{...prev,type:'employee.save',expectedEmployee:prev,...changes},user)
 };
 const grant={financeAccess:'confirm_financial_read_only'};
 await save(hr,{managerAccess:'confirm_read_only'});
 assert.equal((await rpc(hr.user,null)).allowed,false);
 await assert.rejects(rpc(hr.user),/FORBIDDEN/);
 await assert.rejects(save(hr,grant,hr.user));
 await assert.rejects(save(e,grant),/FORBIDDEN/);
 await assert.rejects(save(hr,{financeAccess:'on'}),/FORBIDDEN/);
 await db.query("insert into attend_private.pay4_inputs(tenant,employee,period,items,changed_by) values($1,$2,$3,$4,$5)",[f.tenant,e.id,f.month,{bank:'HiddenBank',account:'001122334455',reason:'PrivateNotes'},f.owner]);
 await save(hr,grant);
 assert.deepEqual((await rpc(f.owner,null)).readers,[hr.id]);
 const data=await rpc(hr.user);
 assert.ok(data.rows.some(x=>x.employee===e.id&&x.line.net>0));
 assert.doesNotMatch(JSON.stringify(data),/HiddenBank|001122334455|PrivateNotes/);
 assert.deepEqual((await rpc(hr.user,null)).readers,[]);
 for(const u of [e.user,other.owner])await assert.rejects(rpc(u),/FORBIDDEN/);
 await assert.rejects(h.as(hr.user,()=>h.rpc('payroll_four',[f.tenant,f.month,'view',{}])),/FORBIDDEN/);
 await assert.rejects(h.as(hr.user,()=>h.rpc('payroll_four',[f.tenant,f.month,'save',{}])),/FORBIDDEN/);
 await save(hr,{financeAccess:'revoke'});await assert.rejects(rpc(hr.user),/FORBIDDEN/);
 assert.equal((await h.as(hr.user,()=>h.rpc('hodoory_manager',[f.tenant,false]))).allowed,true);
 await save(hr,grant);await db.query("update attend_private.employees set payload=payload||'{\"active\":false}' where id=$1",[hr.id]);
 assert.deepEqual((await rpc(f.owner,null)).readers,[])
});
