import test from 'node:test';
import assert from 'node:assert/strict';
import {endOfService} from '../lib/end-service.ts';
import {payroll,inPayroll} from '../lib/domain.ts';
import {reviewSeed} from '../lib/review.ts';
import {parseAskQuestion} from '../lib/ask-hodoory-language.ts';
import {answerAskQuestion} from '../lib/ask-hodoory-answer.ts';
import {route,operational} from '../lib/ask-insights.ts';

const month='2026-11',day=month+'-07',now=day+'T10:00:00Z';
function fixture(){
 const s=reviewSeed();
 s.employees=s.employees.slice(0,2).map((e,i)=>({...e,name:'Same Name',salary:i?7000:5000}));
 s.records=[];s.requests=[];s.adjustments=[];s.salaryDisbursements=[];
 return s;
}
const bundle=s=>({from:month+'-01',to:month+'-30',generatedAt:now,snapshots:[{month,state:s}]});
function ask(s,q){
 const p=parseAskQuestion(q,s,now);
 assert.ok(p.ok,JSON.stringify(p));
 const a=answerAskQuestion(bundle(s),p.plan);
 assert.ok(a.ok,JSON.stringify(a));return a;
}
test('missing closed rows cannot use current salaries',()=>{
 const s=fixture(),id=s.employees[0].id;
 assert.equal(payroll(s,id,month).net,5000);
 s.closedMonths=[month];s.frozenPayroll={};
 assert.equal(inPayroll(s,id,month),false);
 assert.equal(payroll(s,id,month).net,0);
 s.frozenPayroll[id]={base:4300,net:4300,deduction:0,bonus:0,overtime:0};
 assert.equal(inPayroll(s,id,month),true);
 assert.equal(payroll(s,id,month).net,4300);
});
test('inclusive service uses real calendar anniversaries',()=>{
 for(const [start,end,expected] of [['2025-01-31','2025-02-28',[0,1,1]],['2024-01-31','2024-02-29',[0,1,1]],['2025-01-31','2025-01-31',[0,0,1]],['2025-01-01','2025-12-31',[1,0,0]]]){
 const r=endOfService({start,end,wage:9000,reason:'retirement',noticeDays:0,leaveDays:0,unpaidDays:0,extras:0,deductions:0});
 assert.deepEqual([r.years,r.months,r.days],expected);
 }
});
test('payroll answers count identities and separate unpaid rows',()=>{
 const s=fixture();s.salaryDisbursements=[{employeeId:s.employees[0].id,month,net:5000,confirmedAt:now}];
 const a=ask(s,'إحنا هندفع كام مرتبات الشهر ده');
 assert.equal(a.report.summary[0].value,12000);
 assert.match(a.text,/٢ موظف|2 موظف/);assert.match(a.text,/7,?000|٧٬?٠٠٠/);
});
test('requested leave status is reflected in text and summary',()=>{
 const s=fixture();s.requests=['rejected','approved','pending'].map((status,i)=>({id:'q'+i,employeeId:s.employees[0].id,kind:'leave',leaveType:'annual',start:day,end:day,days:3-i,status,weekdays:[],reason:'QA'}));
 for(const [label,days] of [['المرفوضة',3],['المعلقة',1],['المعتمدة',2]]){
 const a=ask(s,'عدد أيام الإجازات '+label+' هذا الشهر');
 assert.ok(a.text.includes(label),a.text);
 assert.equal(a.report.summary.find(r=>r.label.includes(label))?.value,days);
 }
});
test('an explicit zero late threshold still filters employees',()=>{
 const s=fixture();const id=s.employees[1].id;
 s.records=[{employeeId:id,day,inTime:'10:25',lateMinutes:25,policy:{...s.company.policy,grace:5},deduction:0}];
 const o=route('الموظفين اللي مرتباتهم فوق 4000 واتأخروا أكتر من 0 مرات',s);
 assert.equal(o?.mode,'team');assert.deepEqual(operational(s,bundle(s),o,day).ids,[id]);
});

test('saved card replies match gateway mode without making a payment',async t=>{
 const {chargeSaved}=await import('../supabase/functions/_shared/renew.ts');
 const gateway=t.mock.method(globalThis,'fetch',async url=>Response.json(url.endsWith('/intention/')?
 {intention_order_id:1,id:'synthetic',payment_keys:[{key:'test'}]}:{success:true}));
 for(const mode of ['test','live']){
  const db={rpc:async(_,{p_action})=>({data:p_action==='config'?{mode,secretKey:'egy_sk_'+mode+'_example'}:
   {id:'example',integrationId:1,amountMinor:1,profile:{name:'Example'},email:'test@example.invalid',plan:'standard'}})};
  assert.deepEqual(await chargeSaved(db,'test','owner'),{mode,status:'submitted'});
 }
 assert.equal(gateway.mock.callCount(),4);
});
