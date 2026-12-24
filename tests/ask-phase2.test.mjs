import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewSeed} from '../lib/review.ts';
import {colloquial} from '../lib/ask-dialog.ts';
import {fluent} from '../lib/ask-fluent.ts';
import {understand,whatIf,meaningText} from '../lib/ask-egyptian.ts';
import {resolveAsk,planOf} from '../lib/ask-resolve.ts';
import {applyPost,compareSide,compareAnswer,summaryAnswer} from '../lib/ask-extra.ts';
import {answerAskQuestion,askReadRange} from '../lib/ask-hodoory-answer.ts';
import {reportMonths} from '../lib/reports.ts';
import {options,check} from '../lib/ask-insights.ts';
import {buildModel,rank,meaning,INTENTS} from '../lib/ask-meaning.ts';
import {EXAMPLES} from '../lib/ask-meaning-data.ts';
import {intentKey} from '../lib/ask-meaning-key.ts';
import {normalizeArabic as N} from '../lib/ask-hodoory-language.ts';

const NOW='2026-12-20T11:00:00Z';
const bundle=(s,from,to)=>({from,to,generatedAt:NOW,snapshots:reportMonths(from,to).map(month=>({month,state:s}))});
function fixture(){
 const s=reviewSeed();s.records=[];s.requests=[];s.holidays=[];const P=structuredClone(s.company.policy);P.start='09:00';P.end='17:00';P.weekdays=[0,1,2,3,4];s.company.policy=P;
 const [a,b,c,d]=s.employees.map(e=>e.id);
 const rec=(id,e,day,inTime,outTime,late=0,extra={})=>s.records.push({id,employeeId:e,day,inTime,outTime,source:'manual',lateMinutes:late,deduction:0,overtime:0,overtimeApproved:false,waived:false,reason:'',policy:structuredClone(P),...extra});
 // القاهرة: أحمد (a) وسارة (b) ونور (d). الإسكندرية: عمر (c)
 for(const day of ['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17']){rec('a'+day,a,day,'09:00','17:00');rec('b'+day,b,day,'09:20','16:30',20,{earlyMinutes:30,early:true})}
 rec('c1',c,'2026-12-14','09:00','17:00');rec('c2',c,'2026-12-15','','');rec('c3',c,'2026-12-16','09:45','17:00',45);
 rec('n1',a,'2026-11-10','09:30','17:00',30);rec('n2',c,'2026-11-11','','');rec('n3',c,'2026-11-12','','');
 return {s,ids:{a,b,c,d}};
}
const side=(s,u,i)=>{const sd=u.extra.sides[i];const p=planOf(sd.question,s,NOW);return compareSide(u.extra.family,bundle(s,p.from,p.to),p,s,sd.label)};
const cmp=(s,q)=>{const u=understand(q,s,NOW);assert.equal(u?.extra?.kind,'compare',q);const sides=[side(s,u,0),side(s,u,1)];return {u,a:compareAnswer(u.extra.family,sides,planOf(u.question,s,NOW),s,NOW)}};
const row=(a,label)=>a.report.rows.find(r=>r[0]===label);

test('comparing two branches: attendance numbers per branch from the real records',()=>{
 const {s}=fixture();const {a}=cmp(s,'قارن فرع القاهرة بفرع الإسكندرية الاسبوع اللي فات');
 assert.deepEqual(a.report.headers.slice(1,3),['فرع القاهرة','فرع الإسكندرية']);
 assert.deepEqual(row(a,'أيام الحضور').slice(1,3),[10,2]);assert.deepEqual(row(a,'أيام الغياب المسجلة').slice(1,3),[0,1]);
 assert.deepEqual(row(a,'مرات التأخير').slice(1,3),[5,1]);assert.deepEqual(row(a,'دقايق التأخير').slice(1,3),[100,45]);
 assert.deepEqual(row(a,'مرات الانصراف بدري').slice(1,3),[5,0]);assert.match(a.text,/فرع القاهرة/);
});
test('comparing two employees and two periods (this month vs last, same month last year)',()=>{
 const {s}=fixture();
 const e=cmp(s,'قارن سارة بعمر الشهر ده').a;assert.deepEqual(row(e,'مرات التأخير').slice(1,3),[5,1]);assert.deepEqual(row(e,'أيام الغياب المسجلة').slice(1,3),[0,1]);
 const p=cmp(s,'الغياب الشهر ده قصاد الشهر اللي فات');assert.deepEqual(p.a.report.headers.slice(1,3),['الشهر ده','الشهر اللي فات']);assert.deepEqual(row(p.a,'أيام الغياب المسجلة').slice(1,3),[1,2]);
 const y=understand('قارن الحضور الشهر ده بنفس الشهر السنة اللي فاتت',s,NOW);assert.deepEqual(y.extra.sides.map(x=>x.label),['ديسمبر 2026','ديسمبر 2025']);
 const m=cmp(s,'قارن مرتبات سارة وعمر الشهر ده').a;assert.deepEqual(m.report.headers.slice(1,3),['سارة علي','عمر خالد']);assert.ok(Number(row(m,'صافي المرتبات')[1])>0);
});
test('two topics together: attendance summary and team summary with payroll',()=>{
 const {s}=fixture();
 const u=understand('الغياب والتأخير الاسبوع اللي فات',s,NOW);assert.equal(u.extra.kind,'attSummary');
 const p=planOf(u.question,s,NOW),a=summaryAnswer('attSummary',bundle(s,p.from,p.to),p,s);
 assert.equal(a.report.rows[0][0],'عمر خالد');assert.match(a.text,/١ يوم غياب/);assert.match(a.text,/٦ مرة تأخير/);
 const t=understand('الخصومات والتأخير الشهر ده',s,NOW);assert.equal(t.extra.kind,'teamSummary');
 const tp=planOf(t.question,s,NOW),ta=summaryAnswer('teamSummary',bundle(s,tp.from,tp.to),tp,s);
 assert.deepEqual(ta.report.headers.slice(-2),['الخصومات والأقساط','صافي المرتب']);assert.match(ta.text,/صافي المرتبات/);
});
test('more than one name: same question answered for each person',()=>{
 const s=reviewSeed();
 const go=q=>{const r=resolveAsk(q,s,NOW);const u=r.understood;assert.equal(u?.post?.op,'names',q);const p=fluent(colloquial(u.question,s),s,NOW).plan;const range=askReadRange(p);return applyPost(answerAskQuestion(bundle(s,range.from,range.to),p),u.post)};
 const pay=go('هندفع لسارة وعمر كام');assert.equal(pay.report.rows.length,2);assert.match(pay.text,/الإجمالي لـسارة علي وعمر خالد: ٢٧٬٥٠٠ جنيه/);assert.match(pay.text,/سارة علي ١٢٬٥٠٠/);
 const three=go('مرتبات سارة وعمر ونور');assert.equal(three.report.rows.length,3);
 const bal=go('رصيد اجازات سارة وعمر');assert.match(bal.text,/سارة علي/);
});
test('what-if: raises, hires, ceilings, budgets, overtime and schedule simulations parse into valid lab options',()=>{
 const s=reviewSeed(),ok=(q,want)=>{const u=whatIf(N(q),s);assert.ok(u?.lab,q);for(const [k,v] of Object.entries(want))assert.equal(u.lab[k],v,q+' '+k);assert.doesNotThrow(()=>check({...options(s),...u.lab}),q);return u};
 ok('لو زودت المرتبات 10% هدفع كام',{mode:'money',raise:10});
 ok('لو زودنا الرواتب 15 في المية',{raise:15});
 ok('لو زودت مرتبات الموظفين ب 5% ماعدا اللي فوق 15 الف',{raise:5,ceiling:15000});
 ok('لو عينت 3 موظفين جداد بمرتب 8000',{hires:3,salary:8000});
 ok('لو عيّنا خمسة بمرتب 7 الف وزودنا الباقي 10%',{hires:5,salary:7000,raise:10});
 const avg=ok('لو جبنا 2 موظفين كمان',{hires:2});assert.ok(avg.lab.salary>0);assert.match(avg.label,/متوسط/);
 ok('افرض الاوفر تايم زاد 20%',{ot:20});ok('لو الاضافي قل 10%',{ot:-10});
 ok('لو زودت المرتبات 8% والميزانية 70 الف',{raise:8,budget:70000});
 ok('لو الشغل بقى يبدأ الساعة 8',{mode:'schedule',start:'08:00'});
 ok('لو الدوام بقى من 9 ونص والسماح 10 دقايق',{start:'09:30',grace:10});
 ok('لو فترة السماح بقت 15 دقيقة',{grace:15});ok('لو خصمت 2 جنيه على الدقيقة',{rate:2});
 for(const q of ['هدفع مرتبات كام الشهر ده','زودت المرتبات','لو سمحت قولي مين اتأخر'])assert.equal(whatIf(N(q),s),undefined,q);
 // «ماذا لو» بتعدّي الرفض بتاع «ماعدا» لأنها محاكاة بس
 assert.equal(resolveAsk('لو زودت مرتبات الموظفين ب 5% ماعدا اللي فوق 15 الف',s,NOW).understood?.lab?.ceiling,15000);
});

// ───────────── بنك مولَّد للمرحلة 2 ─────────────
test('generated phase-2 bank: comparisons, names, combined topics and what-if in many wordings',()=>{
 const s=reviewSeed();let count=0;
 const pre=['','يا حضوري','عايز اعرف','ممكن','لو سمحت'],suf=['','لو سمحت','بالظبط'];
 for(const v of ['قارن','قارنلي','مقارنة','ايه الفرق بين','مين احسن'])for(const [a,b] of [['فرع القاهرة','فرع الإسكندرية'],['القاهرة','اسكندرية'],['القاهرة','الإسكندرية']])for(const j of [' و',' ب',' قصاد ',' ولا '])for(const topic of ['','في الحضور','في التأخير','في الغياب','في المرتبات','في الخصومات'])for(const p of ['','الشهر ده','الشهر اللي فات'])for(const x of pre)for(const y of suf){
  const q=[x,v,a+j.trimEnd()+(j.endsWith(' ')?' ':'')+b,topic,p,y].filter(Boolean).join(' ').replace(/\s+/g,' ');const u=understand(q,s,NOW);assert.equal(u?.extra?.kind,'compare',q);assert.equal(u.extra.sides.length,2,q);assert.equal(u.extra.family,/المرتبات|الخصومات/.test(topic)?'payroll':'attendance',q);count++}
 for(const v of ['قارن','قارنلي','مين احسن','ايه الفرق بين'])for(const [a,b] of [['سارة','عمر'],['سارة علي','عمر خالد'],['أحمد','نور']])for(const j of [' و',' ب',' ولا '])for(const topic of ['','في الحضور','في التأخير','في المرتب'])for(const x of pre)for(const y of suf){
  const q=[x,v,a+j+b,topic,y].filter(Boolean).join(' ').replace(/\s+/g,' ');const u=understand(q,s,NOW);assert.equal(u?.extra?.kind,'compare',q);count++}
 for(const [a,b] of [['الشهر ده','الشهر اللي فات'],['نوفمبر','ديسمبر'],['الاسبوع ده','الاسبوع اللي فات']])for(const topic of ['التأخير','الغياب','الحضور','المرتبات','الخصومات'])for(const j of [' قصاد ',' مقارنة ب',' وقارنه ب'])for(const x of pre)for(const y of suf){
  const q=[x,'قارن',topic,a+j+b,y].filter(Boolean).join(' ').replace(/\s+/g,' ');const r=resolveAsk(q,s,NOW);assert.ok(r.source==='understood'&&r.understood.extra?.kind==='compare'||r.source==='base'&&fluent(colloquial(q,s),s,NOW).ok,q);count++}
 for(const [names,n] of [['سارة وعمر',2],['سارة وعمر ونور',3],['أحمد وسارة',2],['لسارة وعمر',2],['سارة علي وعمر خالد',2]])for(const topic of ['هندفع كام','مرتبهم كام','اتخصم منهم كام','اتأخروا كام مرة','رصيد اجازاتهم','غابوا كام يوم'])for(const x of pre)for(const y of suf){
  const q=[x,names,topic,y].filter(Boolean).join(' ');const u=understand(q,s,NOW);assert.equal(u?.post?.op,'names',q);assert.equal(u.post.names.length,n,q);count++}
 for(const [a,b] of [['الغياب','والتأخير'],['التأخير','والغياب'],['الحضور','والغياب'],['الحضور','والتأخير'],['التأخير','والانصراف بدري'],['الغياب','والانصراف بدري'],['الحضور والغياب','والتأخير']])for(const p of ['','الشهر ده','امبارح','الاسبوع اللي فات'])for(const lead of ['','عايز','تقرير','ملخص'])for(const x of pre)for(const y of suf){
  const q=[x,lead,a,b,p,y].filter(Boolean).join(' ');const u=understand(q,s,NOW);assert.equal(u?.extra?.kind,'attSummary',q+' → '+JSON.stringify(u));count++}
 for(const verb of ['زودت','زودنا','رفعنا','عليت'])for(const pct of ['5%','10 في المية','12%','20 ٪'])for(const obj of ['المرتبات','الرواتب','مرتبات الموظفين',''])for(const lead of ['لو','افرض','احسب لو'])for(const y of ['','هدفع كام','هيكلفني كام في السنة']){
  const q=[lead,verb,obj,pct,y].filter(Boolean).join(' ');const u=understand(q,s,NOW);assert.equal(u?.lab?.mode,'money',q);assert.equal(u.lab.raise,Number(pct.match(/\d+/)[0]),q);count++}
 console.log('generated phase-2 forms',count);assert.ok(count>=8000);
});

// ───────────── المرحلة 4: الفهم بالمعنى ─────────────
const blind=fs.readFileSync(new URL('./fixtures/ask-meaning-blind.txt',import.meta.url),'utf8').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(l=>l.split('=>').map(x=>x.trim()));
test('meaning model: every example intent exists and it recognizes its own examples',()=>{
 const m=buildModel(EXAMPLES);let ok=0;
 for(const [k,t] of EXAMPLES){assert.ok(INTENTS[k],k);if(rank(m,t)[0]?.key===k)ok++}
 const rate=ok/EXAMPLES.length;console.log('meaning model examples',EXAMPLES.length,'intents',new Set(EXAMPLES.map(x=>x[0])).size,'self accuracy',(rate*100).toFixed(1)+'%');assert.ok(EXAMPLES.length>=900);assert.ok(rate>=.95);
});
test('meaning model on held-out paraphrases it never saw: top-3 almost always right',()=>{
 const s=reviewSeed();let top1=0,top3=0;
 for(const [q,k] of blind){const mt=meaningText(q,s,NOW);const r=rank(buildModel(EXAMPLES),mt.text+' [p:'+mt.pk+']');if(r[0]?.key===k)top1++;if(r.slice(0,3).some(g=>g.key===k))top3++}
 console.log('held-out top1',top1,'top3',top3,'of',blind.length);assert.ok(top1/blind.length>=.8);assert.ok(top3/blind.length>=.95);
});
test('end to end on held-out paraphrases: right answer or the right suggestion, never a dead end',()=>{
 const s=reviewSeed();let right=0,suggested=0;const bad=[];
 for(const [q,k] of blind){const r=resolveAsk(q,s,NOW);
  if(r.source==='suggest'){const keys=r.choices.map(c=>intentKey(c.question,s,NOW));if(keys.includes(k))suggested++;else bad.push(q+' suggest '+keys.join(','));continue}
  const got=intentKey(q,s,NOW);if(got===k)right++;else bad.push(q+' → '+got+' (want '+k+')')}
 console.log('held-out end to end: right',right,'right suggestion',suggested,'of',blind.length);
 assert.ok((right+suggested)/blind.length>=.96,bad.join('\n'));
});
test('meaning: suggestions carry the period and the person, and auto-answers stay away from refusals',()=>{
 const s=reviewSeed();
 const m=meaning('مين لسه مظهرش لحد دلوقتي من فرع القاهرة',s,NOW);assert.ok(m.choices.length||m.auto);
 const r=resolveAsk('الناس بتيجي على مزاجها الشهر اللي فات',s,NOW);assert.equal(r.source,'understood');assert.match(r.understood.question,/الشهر اللي فات/);
 for(const q of ['مين مش ملتزم ومش بيبصم','احذف التأخير بتاع سارة','ليه الرواتب المدفوعة زادت الشهر ده'])assert.notEqual(resolveAsk(q,s,NOW).understood?.label?.startsWith('أقرب معنى'),true,q);
});
