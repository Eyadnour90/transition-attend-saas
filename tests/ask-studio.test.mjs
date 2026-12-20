import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewSeed} from '../lib/review.ts';
import {colloquial,frames,trails,unframe,splitQuestions} from '../lib/ask-dialog.ts';
import {groups,fluent} from '../lib/ask-fluent.ts';
import {normalizeArabic as n} from '../lib/ask-hodoory-language.ts';
import {operational,financial,options,route,rangeFor} from '../lib/ask-insights.ts';
const day='2026-12-20',now=day+'T11:00:00Z';
test('one million distinct compositional prompts recover their core, mapped cores match expected plans',()=>{
 const s=reviewSeed(),cores=new Set(),common=['النهارده','امبارح','اول امبارح','الشهر ده','الشهر اللي فات','الاسبوع ده','الاسبوع اللي فات','اخر 7 ايام','اخر 30 يوم'];
 for(const [index,g] of groups.slice(0,12).entries())for(const date of common){
 const base=fluent(g[0]+' '+date,s,now);assert.ok(base.ok,g[0]+date);
 for(const variant of g)for(const q of [variant+' '+date,date+' '+variant]){
 const core=n(q);if(cores.has(core))continue;
 const p=fluent(colloquial(core,s),s,now);assert.ok(p.ok,core);
 for(const k of ['kind','metric','branch','employee','status','from','to','group','top'])assert.equal(p.plan[k],base.plan[k],core);
 cores.add(core)
 }}
 const prefixes=frames.map(n),suffixes=trails.map(n);
 assert.equal(new Set(prefixes).size,prefixes.length);assert.equal(new Set(suffixes).size,suffixes.length);
 let count=0;
 for(const core of cores)for(const prefix of prefixes)for(const suffix of suffixes){
 const q=[prefix,core,suffix].join(' ').trim();assert.equal(unframe(q),core,q);count++;
 }
 console.log('Compositional bank',cores.size,'cores',count,'forms');assert.ok(count>=1000000)
});
test('mixed questions and Franco, date and role guards',()=>{
 const s=reviewSeed();
 for(const q of ['meen et2a5ar elnaharda','who was late today','ميناتاخرالنهارده','مين اتخر النهارده']){
 const p=fluent(colloquial(q,s),s,now);assert.equal(p.plan.kind,'late');assert.equal(p.plan.from,day)
 }
 assert.equal(splitQuestions('مين حضر؟ مين غاب؟').length,2);
 assert.equal(splitQuestions('مين حضر وغاب الشهر ده؟').length,1)
});
function fixture(){
 const s=reviewSeed();s.requests=[];s.adjustments=[];s.employees.forEach(e=>e.salary=15000);
 s.records=[1,2,3,4,5].map(i=>({id:'r'+i,employeeId:s.employees[0].id,day:'2026-12-0'+i,inTime:'10:00',outTime:'17:00',source:'manual',lateMinutes:60,deduction:50,overtime:0,overtimeApproved:false,waived:false,reason:'',policy:structuredClone(s.company.policy)}));
 const o={...options(s),months:1};return {s,o,b:{...rangeFor(o,day),generatedAt:now,snapshots:[{month:'2026-12',state:s}]}}
}
test('multiple conditions, exclusions, group, time and unchanged policy',()=>{
 const {s,o,b}=fixture();
 const q=route('هاتلي الموظفين اللي مرتباتهم فوق 10 آلاف، واتأخروا أكتر من 4 مرات، ومعندهمش إجازات الشهر ده، واستبعد موظفين فرع إسكندرية، ورتبهم حسب قيمة الخصومات',s);
 assert.equal(q.minSalary,10000);assert.equal(q.skip,'b2');
 const a=operational(s,b,{...q,skip:''},day);assert.equal(a.ids.length,1);assert.equal(a.report.rows[0][3],300);assert.equal(a.report.rows[0][8],250);
 const before=JSON.stringify(s);
 const sim=operational(s,b,{...o,mode:'schedule',start:'09:00',grace:0,rate:2},day);
 assert.equal(sim.report.sections[0].rows[0][3],600);assert.equal(JSON.stringify(s),before);
 assert.throws(()=>operational(s,{...b,snapshots:[]},o,day));
 assert.throws(()=>operational({...s,me:{...s.me,id:'wrong'}},b,o,day));
 s.me.role='hr';assert.throws(()=>operational(s,b,q,day));
 assert.ok(!operational(s,b,o,day).report.headers.includes('خصم التأخير المسجل'));
});
test('payroll scenario salary ceiling and no mutation',()=>{
 const {s}=fixture(),q=route('لو زودت كل الموظفين 15% ما عدا اللي مرتباتهم فوق 20 ألف، وعينت 5 موظفين بمتوسط 12 ألف، هحتاج كام زيادة في السنة؟',s);
 const rows=[10000,30000].map((base,i)=>({employee:'a'+i,name:'A',active:true,previous:base,items:{basic:base},line:{base,bonus:0,net:base,overtime:0,deduction:0,gross:base,employerCost:base}}));
 const d={s,month:'2026-12',today:day,run:{rows,locked:true},past:[],contracts:[],missing:[]};
 const before=JSON.stringify(d);assert.equal(financial(d,q).report.summary[2].value,738000);assert.equal(JSON.stringify(d),before);
 s.me.role='hr';assert.throws(()=>financial(d,q))
});
test('top-ten group supports a simulated penalty without changing payroll',()=>{
 const {s,o,b}=fixture();
 const p=fluent(colloquial('مين أكتر 10 موظفين بيتأخروا؟',s),s,now);
 assert.equal(p.plan.top,10);
 const a=operational(s,b,{...o,mode:'team',ids:[s.employees[0].id],reprice:true},day);
 assert.equal(a.report.sections[0].rows[0][1],5);
 assert.equal(a.report.sections[0].rows[0][3],250)
});
test('non-consecutive months and leave capacity exclude missing periods',()=>{
 const {s,o,b}=fixture();
 const three={...o,months:3,mode:'compare',periods:['2026-10','2026-12']};
 const bundle={...b,...rangeFor(three,day),snapshots:['2026-10','2026-11','2026-12'].map(month=>({month,state:s}))};
 const result=operational(s,bundle,three,day);
 assert.deepEqual(result.report.sections.find(x=>x.title==='اتجاهات الفترة').rows.map(x=>x[0]),three.periods);
 assert.throws(()=>operational(s,bundle,{...three,periods:['2024-01','2026-10']},day));
 assert.equal(operational(s,bundle,{...three,mode:'capacity',need:5},day).report.sections.find(x=>x.title==='تخطيط التغطية').rows[0][4],'—');
});
test('payroll trends reconcile with all monthly rows and deny HR',()=>{
 const {s,b}=fixture();
 const o=route('قارن المرتبات آخر ٣ شهور',s);
 const bundle={...b,from:'2026-10-01',to:'2026-12-31',snapshots:['2026-10','2026-11','2026-12'].map(month=>({month,state:s}))};
 const r=operational(s,bundle,o,day);
 assert.equal(r.report.rows.length,3);assert.equal(r.report.rows[0][1],s.employees.length*15000);
 s.me.role='hr';assert.throws(()=>operational(s,bundle,o,day))
});
test('organizational scope requires owner, unique units and real reviewed scores',()=>{
 const {s,b,o}=fixture(),e=s.employees[0];
 const people={owner:true,staff:[{id:e.id,title:e.title,org:{department:'d'}}],units:[{id:'d',kind:'department',name:'الدعم'}],cases:['10','11'].map((m,i)=>({employee:e.id,kind:'monthly',status:'done',starts:'2026-'+m+'-01',reviews:[{score:70+5*i}]}))};
 const scoped=route('حلل حضور قسم الدعم',s);
 const history={...b,from:'2026-10-01',snapshots:['2026-10','2026-11','2026-12'].map(month=>({month,state:s}))};
 const result=operational(s,history,scoped,day,people);
 assert.deepEqual(result.ids,[e.id]);
 assert.equal(result.report.sections.find(x=>x.title.includes('تقييمات')).rows[0][3],5);
 people.units.push({...people.units[0],id:'other'});assert.throws(()=>operational(s,history,scoped,day,people));
 assert.throws(()=>operational(s,history,scoped,day));
});
test('expanded register, protected identities and auditable bounded filters',async()=>{
 const {s,o,b}=fixture();
 const {repair,presets}=await import('../lib/ask-dialog.ts');
 for(const q of ['please tell me who arrived late today','law sama7t meen et25ar enaharda','ميناتاخرالبارح'.replace('البارح','امبارح'),'مين جا متأخر مبارح']){
 assert.equal(n(colloquial(q,s)),n('مين اتأخر النهارده').replace('النهارده',/مبارح/.test(q)?'امبارح':'النهارده'),q)}
 for(const q of presets)assert.ok(fluent(colloquial(q,s),s,now).ok,q);
 assert.equal(repair('اجمالي الخصوما الشهر ده',s).question,'اجمالي الخصومات الشهر ده');
 s.employees[0].name='الخصوما';assert.equal(repair('اجمالي الخصوما الشهر ده',s),undefined);
 const options=route('اعرض الموظفين بدون غياب وتاخير بحد اقصى ٥',s);
 assert.deepEqual(operational(s,b,options,day).ids,[s.employees[0].id]);
 assert.equal(operational(s,b,{...options,maxLate:4},day).ids.length,0);
 assert.equal(operational(s,b,{...options,window:{from:'2026-12-03',to:'2026-12-04'}},day).report.rows[0][2],2);
 assert.throws(()=>operational(s,b,{...o,external:-1},day));
});
test('overnight flex and split shifts remain eligible without mutating the underlying record',()=>{
 const {s,o,b}=fixture();
 for(const r of s.records){Object.assign(r.policy,{overnight:true,start:'22:00',end:'06:00',flexMinutes:15});r.inTime='23:00'}
 const before=JSON.stringify(s);
 const sim=operational(s,b,{...o,mode:'schedule',start:'22:00',grace:0,pricing:'fixed',fixed:30},day);
 assert.equal(sim.report.sections[0].rows[0][3],150);assert.equal(JSON.stringify(s),before);
});
