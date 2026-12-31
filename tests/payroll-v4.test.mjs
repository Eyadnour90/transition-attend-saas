import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {currentDatabase,harness} from './helpers/qa-fixture.mjs';
let db,h;
before(async()=>{db=await currentDatabase({extensions:{pgcrypto}});
await db.exec('create extension pgcrypto with schema extensions');
for(const file of ['device-policy','delegated-review','staff-controls'])await db.exec(await readFile('supabase/'+file+'.sql','utf8'));h=harness(db);await db.exec(await readFile('supabase/phase-three.sql','utf8'));await db.exec(await readFile('supabase/attendance-completion.sql','utf8'));await db.exec(await readFile('supabase/payroll-v4.sql','utf8'))});
after(async()=>db?.close());
const call=(f,op='view',args={},user=f.owner)=>h.as(user,()=>h.rpc('payroll_four',[f.tenant,f.month,op,args]));
test('component totals and monthly close, isolation and lock',async()=>{
 const f=await h.fixture(),w=await h.member(f),other=await h.fixture();
 const items={basic:10000,variable:500,housing:700,raisePct:10,sales:10000,commissionPct:5,expenses:100,expenseRef:'test',fine:50,fineRef:'test',insured:10000};
 await assert.rejects(call(f,'view',{},other.owner),/FORBIDDEN/);
 await assert.rejects(call(f,'view',{},w.user),/FORBIDDEN/);
 await call(f,'save',{employee:w.id,revision:0,items});
 const row=(await call(f)).rows.find(x=>x.employee===w.id);
 assert.equal(row.line.net,11650);assert.equal(row.line.employerCost,14675);
 assert.equal((await h.snapshot(f)).pay4[w.id].net,11650);
 await h.command(f,{type:'month.close',month:f.month,reason:'test'});
 assert.equal((await h.snapshot(f)).frozenPayroll[w.id].net,11650);
 await assert.rejects(call(f,'save',{employee:w.id,revision:1,items}),/MONTH_CLOSED/)
});
test('review is independent, stale approvals block closing and changes require another review',async()=>{
 const f=await h.fixture(),w=await h.member(f),hr=await h.member(f,'hr');
 await h.command(f,{...hr.body,adminActions:['month.close']});
 const action=async(op,u=f.owner)=>call(f,op,{signature:(await call(f)).signature,reviewer:hr.user},u);
 await action('submit');await assert.rejects(action('approve'),/FORBIDDEN/);
 await action('review',hr.user);await action('approve');
 const close=()=>h.command(f,{type:'month.close',month:f.month,reason:'QA'});
 await h.command(f,{type:'adjustment.add',employeeId:w.id,month:f.month,kind:'bonus',mode:'cash',value:250,reason:'test'});
 await assert.rejects(close(),/APPROVAL_REQUIRED/);
 await action('submit');await action('review',hr.user);await action('approve');await close();
 assert.equal((await call(f)).stage,'closed');
});
test('daily pay, calendar proration and tax bracket boundaries',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 const save=(revision,items)=>call(f,'save',{employee:w.id,revision,items});
 await save(0,{basic:3100,joined:f.month+'-11',left:f.month+'-20',leavePay:123});
 const row=async()=> (await call(f)).rows.find(x=>x.employee===w.id).line;
 assert.equal((await row()).base,Math.round(3100000/new Date(Date.UTC(+f.month.slice(0,4),+f.month.slice(5),0)).getUTCDate())/100);
 await assert.rejects(save(0,{}),/STALE_PAY/);
 await save(1,{daily:500});await h.command(f,{type:'attendance.manual',employeeId:w.id,day:f.today,inTime:'09:00',outTime:'18:00',reason:'QA'});
 assert.equal((await row()).base,500);
 for(const [x,y] of [[40000,0],[55000,1500],[70000,3750],[200000,29750],[400000,74750],[600000,124750],[1200010,300002.75]]){
 assert.equal(Number((await db.query('select attend_private.eg_salary_tax($1) v',[x])).rows[0].v),y)}
});
import {csv,transferRows,journal} from '../lib/pay-run.ts';
import {payroll} from '../lib/domain.ts';
test('bank file requires closure and bank data, CSV protects text, journal balances',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 await call(f,'save',{employee:w.id,revision:0,items:{transport:500,account:'001234567',bank:'Bank',tax:true,insured:10000}});
 const cur=await call(f),line=cur.rows.find(x=>x.employee===w.id).line;
 assert.ok(line.tax>0);assert.equal(payroll(await h.snapshot(f),w.id,f.month).net,line.net);
 assert.throws(()=>transferRows(cur,'EGP'));
 await h.command(f,{type:'month.close',month:f.month,reason:'QA'});
 const closed=await call(f);closed.rows=closed.rows.filter(x=>x.employee===w.id);
 assert.equal(transferRows(closed,'EGP')[1][3],'001234567');
 assert.ok(csv([['=cmd']]).includes("'=cmd"));
 assert.equal(journal(closed,f.month,'EGP').slice(1).reduce((n,x)=>n+Math.round(x[3]*100)-Math.round(x[4]*100),0),0);
 closed.rows[0].items={};assert.throws(()=>transferRows(closed,'EGP'))
});
test('expense claims block unresolved closing, protect privacy and are paid once',async()=>{
 const f=await h.fixture(),w=await h.member(f),p=await h.member(f),id=crypto.randomUUID();
 const run=(u,op)=>h.as(u,()=>h.rpc('payroll_claim',[f.tenant,f.month,op,{id,note:'Receipt 201',amount:125}]));
 await run(w.user,'add');assert.equal((await run(p.user,'list')).length,0);
 await assert.rejects(run(w.user,'approve'),/FORBIDDEN/);
 const close=()=>h.command(f,{type:'month.close',month:f.month,reason:'QA'});
 await assert.rejects(close(),/PENDING_EXPENSES/);
 await run(f.owner,'approve');await assert.rejects(run(f.owner,'approve'),/STALE_CLAIM/);await close();
 assert.equal((await h.snapshot(f)).frozenPayroll[w.id].net,12125)
});
test('aggregate answers match previews without private item details',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 await call(f,'save',{employee:w.id,revision:0,items:{housing:150,account:'123456',bank:'Bank',title:'Promotion'}});
 const from=f.month+'-01',to=new Date(Date.UTC(+f.month.slice(0,4),+f.month.slice(5),0)).toISOString().slice(0,10);
 const report=await h.as(f.owner,()=>h.rpc('hodoory_ask_payroll',[f.tenant,from,to,null,w.id]));
 assert.equal(report.snapshots[0].state.reportPayroll[w.id].net,12150);
 assert.equal(JSON.stringify(report).includes('Promotion'),false);
});
test('hourly rate cannot invalidate a daily employee workspace',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 await call(f,'save',{employee:w.id,revision:0,items:{daily:250}});
 await assert.rejects(h.command(f,{type:'hourly.set',employeeId:w.id,month:f.month,rate:100}),/DAILY_HOURLY_CONFLICT/);
 assert.ok((await h.snapshot(f)).pay4[w.id])
});

test('tenant schedules carry forward, protect historical payroll and reject stale edits',async()=>{
 const f=await h.fixture(),w=await h.member(f),other=await h.fixture();
 const {version,starts,...settings}=(await call(f)).schedule;
 const future={...f,month:(Number(f.month.slice(0,4))+2)+'-01'};
 const next={...future,month:(Number(f.month.slice(0,4))+3)+'-02'};
 const custom={...settings,employee:12,employer:20,fund:1,exemption:0,cuts:[12000],rates:[0,10],skip:[]};
 const args={version,settings:custom};
 await assert.rejects(call(future,'schedule',args,w.user),/FORBIDDEN/);
 await assert.rejects(call(future,'schedule',{version,settings:{...custom,cuts:[0]}}),/INVALID_RULE/);
 await assert.rejects(call({...f,month:'2025-01'},'schedule',args),/PAST_RULE/);
 await call(future,'schedule',args);
 await assert.rejects(call(future,'schedule',args),/STALE_PAY/);
 assert.equal((await call(f)).schedule.version,0);
 assert.equal((await call({...other,month:future.month})).schedule.version,0);
 assert.equal((await call(next)).schedule.starts,future.month);
 const items={basic:10000,insured:10000,tax:true};
 await assert.rejects(call(next,'save',{employee:w.id,items,revision:0,scheduleVersion:0}),/STALE_PAY/);
 await call(next,'save',{employee:w.id,items,revision:0});
 const row=(await call(next)).rows.find(x=>x.employee===w.id).line;
 assert.equal(row.employeeInsurance,1200);assert.equal(row.employerInsurance,2000);
 assert.equal(row.tax,780);assert.equal(row.fund,100);
 await assert.rejects(call(next,'schedule',{version:(await call(next)).schedule.version,settings:{...custom,minimum:11000}}),/INSURANCE_CONFLICT/);
 await h.command(f,{type:'month.close',month:f.month,reason:'QA'});
 await assert.rejects(call(f,'schedule',args),/MONTH_CLOSED/);
});
test('inherited schedule matches existing Egyptian calculation at bracket and exclusion edges',async()=>{
 const f=await h.fixture();
 const r=await db.query(`select count(*)::int n from unnest(array[0,40000,55000,70000,200000,400000,600000,700000,800000,900000,1200000,2000000]) x cross join generate_series(-10,10) y
 where attend_private.eg_salary_tax(x+y)<>attend_private.pay4_tax(x+y,attend_private.pay4_schedule($1,'2040-01'))`,[f.tenant]);
 assert.equal(r.rows[0].n,0);
});
