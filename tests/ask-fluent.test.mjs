import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fluent,groups,rewrite,starts} from '../lib/ask-fluent.ts';
import {topic,topicMap,peopleSummary} from '../lib/ask-topics.ts';
import {reviewSeed} from '../lib/review.ts';
import {answerAskQuestion} from '../lib/ask-hodoory-answer.ts';
const now='2026-12-19T11:00:00Z';
test('composed Egyptian and formal questions, reordered periods and topics',()=>{
 const set=new Set(),s=reviewSeed();
 for(const [i,g]of groups.entries()){
 const period=i<32?'الشهر ده':'';
 const base=fluent(g[0]+' '+period,s,now);
 assert.ok(base.ok,g[0]);
 for(const x of g){
 const p=fluent(x+' '+period,s,now);
 assert.ok(p.ok,x);
 for(const k of ['metric','kind','status','from','to','activity','group','top'])assert.equal(p.plan[k],base.plan[k],x);
 for(const pre of starts)for(const body of [x+' '+period,period+' '+x,x+' '+period+' لو سمحت']){
 const raw=(pre+' '+body.trim()).trim();
 assert.equal(rewrite(raw),rewrite(g[0]+' '+period),raw);
 set.add(raw);
 }}}
 for(const [phrase,key] of topicMap)for(const pre of starts)for(const tail of ['',' بالتفصيل']){
 const raw=(pre+' '+phrase+tail).trim();assert.equal(topic(raw),key,raw);set.add(raw);
 }
 console.log('Unique composed questions',set.size);assert.ok(set.size>25000)
});
test('late people, minutes, actual records, isolated context and ambiguity',()=>{
 const s=reviewSeed();s.requests=[];s.adjustments=[];
 const e=s.employees.find(e=>e.active);
 s.records=[{id:'r',employeeId:e.id,day:'2026-12-18',inTime:'10:30',outTime:'17:00',source:'manual',lateMinutes:47,deduction:100,overtime:0,overtimeApproved:false,waived:false,reason:'',policy:structuredClone(s.company.policy)}];
 const p=fluent('بص يا حضوري ممكن تقولي مين جه بعد معاده امبارح؟',s,now);
 assert.ok(p.ok);assert.equal(p.plan.from,'2026-12-18');
 const next=fluent('طب اتأخروا قد إيه؟',s,now,{},p.plan);
 assert.equal(next.plan.metric,'minutes');assert.equal(next.plan.from,p.plan.from);
 const answer=answerAskQuestion({from:p.plan.from,to:p.plan.to,generatedAt:now,snapshots:[{month:'2026-12',state:s}]},next.plan);
 assert.ok(answer.ok);assert.equal(answer.report.summary.at(-1).value,47);
 for(const q of ['مين ماتأخرش','مين مجاش','ايه حالة الطقس'])assert.equal(fluent(q,s,now).ok,false);
 assert.equal(fluent('كام دقيقة',s,now,{},{...p.plan,actorId:'else'}).ok,false);
 assert.equal(fluent('مين حضر',{...s,me:{...s.me,role:'employee'}},now).ok,false);
 assert.throws(()=>peopleSummary({owner:false},'jobs','2026-12-19'));
 assert.match(peopleSummary({owner:true,jobs:[{title:'محاسب',active:true},{active:false}]},'jobs','2026-12-19'),/1 من 2/);
});
test('explicit roster and historical filters persist without widening',()=>{
 const s=reviewSeed(),b=s.branches[0];
 const p=fluent('مين جه بعد معاده امبارح في فرع '+b.name,s,now);
 assert.equal(p.plan.branch,b.id);assert.equal(p.plan.from,'2026-12-18');
 const prior=fluent('والشهر اللي فات؟',s,now,{},p.plan);
 assert.equal(prior.plan.branch,b.id);assert.equal(prior.plan.from,'2026-11-01');
 const payroll=fluent('هندفع كام مرتبات الشهر الجاي',s,now);assert.equal(payroll.ok,false);
});
import {pair,pairAnswer} from '../lib/ask-pair.ts';
test('two scoped answers compare period, employee or branch, never guessed',()=>{
 const s=reviewSeed();s.records=[];s.requests=[];s.adjustments=[];
 const dates=pair('قارن التأخير بين امبارح والنهارده',s,now);
 assert.deepEqual(dates.map(x=>x.from),['2026-12-18','2026-12-19']);
 const result=pairAnswer(...dates.map(p=>answerAskQuestion({from:p.from,to:p.to,generatedAt:now,snapshots:[{month:'2026-12',state:s}]},p)));
 assert.deepEqual(result.report.rows[2].slice(1),[0,0,0]);
 assert.deepEqual(pair('قارن الحضور بين فرع القاهرة وفرع الإسكندرية الشهر ده',s,now).map(p=>p.branch),['b1','b2']);
 const [a,b]=s.employees;
 const question='قارن الغياب بين '+a.name+' و'+b.name+' النهارده';
 assert.deepEqual(pair(question,s,now).map(p=>p.employee),[a.id,b.id]);
 s.employees.push({...a,id:'duplicate'});assert.equal(typeof pair(question,s,now),'string');
});
test('long informal request keeps threshold, named payslip keeps its subject, and ambiguity never selects a namesake',()=>{
 const s=reviewSeed();
 const p=fluent('عندي ميتنج ومحتاج اعرف مين جه بعد معاده أكتر من ٣ مرات الشهر ده لو سمحت',s,now);
 assert.equal(p.plan.conditions[0].value,3);
 assert.equal(p.plan.conditions[0].operator,'gt');
 const a=s.employees[0];
 const salary=fluent('ليه مرتب '+a.name+' قل',s,now);
 assert.equal(salary.plan.employee,a.id);assert.equal(salary.plan.explainPayroll,true);
 s.employees.push({...a,id:'also',name:a.name.split(' ')[0]+' السابع'});
 const ambiguous=fluent('مرتب '+a.name.split(' ')[0]+' كام',s,now);
 assert.equal(ambiguous.ok,false);assert.ok(ambiguous.choices.length>=2);
});
