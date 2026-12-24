import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewSeed} from '../lib/review.ts';
import {colloquial} from '../lib/ask-dialog.ts';
import {fluent} from '../lib/ask-fluent.ts';
import {route} from '../lib/ask-insights.ts';
import {topic} from '../lib/ask-topics.ts';
import {understand,lexiconSize} from '../lib/ask-egyptian.ts';
import {resolveAsk,planOf} from '../lib/ask-resolve.ts';
import {applyPost,extraAnswer,extraRange,pendingAnswer,profilesAnswer,howtoAnswer,lawAnswer,compareSide,compareAnswer,summaryAnswer,whyRanges,whySide,whyAnswer,rangeLabel,forecastRange,forecastAnswer} from '../lib/ask-extra.ts';
import {options,check} from '../lib/ask-insights.ts';
import {answerAskQuestion,askReadRange} from '../lib/ask-hodoory-answer.ts';
import {reportMonths} from '../lib/reports.ts';
import {askLocalDay,normalizeArabic as N} from '../lib/ask-hodoory-language.ts';

const NOW='2026-12-20T11:00:00Z';
const seed=()=>reviewSeed();
function baseSig(q,s){const sp=colloquial(q,s);const k=topic(q)||topic(sp);if(k)return 'TOPIC:'+k;const r=route(sp,s);if(r&&typeof r==='object')return 'ROUTE:'+r.mode;if(typeof r==='string')return 'FAIL';const p=fluent(sp,s,NOW);return p.ok?p.plan.kind+'/'+p.plan.metric+(p.plan.top?'+top':''):'FAIL'}
function sig(q,s){const r=resolveAsk(q,s,NOW);if(r.source==='suggest')return 'SUGGEST';if(r.source==='base')return baseSig(q,s);const u=r.understood;if(u.lab)return 'lab:'+u.lab.mode;if(u.extra)return 'extra:'+u.extra.kind;return baseSig(u.question,s)+(u.post?'+'+u.post.op:'')}
const bank=fs.readFileSync(new URL('./fixtures/ask-egyptian-bank.txt',import.meta.url),'utf8').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(l=>l.split('=>').map(x=>x.trim()));
const reviewBundle=(s,from,to)=>({from,to,generatedAt:NOW,snapshots:reportMonths(from,to).map(month=>({month,state:s}))});

test('Egyptian question bank: every owner question lands on the right report or calculation',()=>{
 const s=seed(),bad=[];
 for(const [q,exp] of bank){const got=sig(q,s);if(got!==exp)bad.push(q+' | expected '+exp+' | got '+got)}
 assert.deepEqual(bad,[]);assert.ok(bank.length>=330);
});

test('every bank question produces a real answer end to end (no crash, no empty reply)',()=>{
 const s=seed();
 for(const [q] of bank){
  const r=resolveAsk(q,s,NOW);const u=r.understood;
  if(!u)continue;
  if(u.lab){const o={...options(s),...u.lab};assert.doesNotThrow(()=>check(o),q);continue}
  if(u.extra?.kind==='compare'){const sides=u.extra.sides.map(sd=>{const p=planOf(sd.question,s,NOW);assert.ok(p,q+' → '+sd.question);return compareSide(u.extra.family,reviewBundle(s,p.from,p.to),p,s,sd.label)});const a=compareAnswer(u.extra.family,sides,planOf(u.question,s,NOW),s,NOW);assert.equal(a.ok,true,q);assert.ok(a.report.rows.length>=5,q);continue}
  if(u.extra?.kind==='attSummary'||u.extra?.kind==='teamSummary'){const p=planOf(u.question,s,NOW);assert.ok(p,q);const a=summaryAnswer(u.extra.kind,reviewBundle(s,p.from,p.to),p,s);assert.equal(a.ok,true,q);continue}
  if(u.extra?.kind==='why'){const t=planOf(u.extra.target,s,NOW),rr=u.extra.ref?planOf(u.extra.ref,s,NOW):undefined;assert.ok(t,q);const w=whyRanges(u.extra.family,t,rr,s,NOW);const pa={...t,...w.target},pb={...(rr||t),...w.ref};const a=whyAnswer(u.extra.family,whySide(u.extra.family,reviewBundle(s,pb.from,pb.to),pb,s,rangeLabel(pb.from,pb.to)),whySide(u.extra.family,reviewBundle(s,pa.from,pa.to),pa,s,rangeLabel(pa.from,pa.to)),u.extra.dir,pa,s,NOW,w.note);assert.equal(a.ok,true,q);assert.ok(a.text.length>10,q);continue}
  if(u.extra?.kind==='forecast'){const base=planOf(u.question,s,NOW);assert.ok(base,q);const p={...base,...forecastRange(u.extra.topic,askLocalDay(NOW,s.company.policy.timezone),base)};const a=forecastAnswer(u.extra,reviewBundle(s,p.from,p.to),p,s);assert.equal(a.ok,true,q);assert.ok(a.text.length>10,q);continue}
  if(u.extra?.kind==='howto'){assert.ok(howtoAnswer(u.extra.query,'owner').length>20,q);continue}
  if(u.extra?.kind==='law'){assert.match(lawAnswer(u.extra.topic),/محامي/,q);continue}
  if(u.extra&&u.extra.kind!=='advice'){
   const base=planOf(u.question||'اعرض الإجازات المعتمدة الشهر ده',s,NOW);assert.ok(base,q);
   if(u.extra.kind==='pending'){assert.equal(pendingAnswer(s,base,NOW).ok,true,q);continue}
   if(u.extra.kind==='profiles'){assert.equal(profilesAnswer(u.extra.topic,s,s.reviewEmployeeProfiles||{},base,NOW).ok,true,q);continue}
   const plan={...base,...extraRange(u.extra,askLocalDay(NOW,s.company.policy.timezone),base)};
   const a=extraAnswer(u.extra,reviewBundle(s,plan.from,plan.to),plan,s);assert.equal(a.ok,true,q);assert.ok(a.text.length>5,q);continue
  }
  const sp=colloquial(u.question,s),k=topic(u.question)||topic(sp);if(k||route(sp,s))continue;
  const p=fluent(sp,s,NOW);assert.equal(p.ok,true,q+' → '+u.question);
  const range=askReadRange(p.plan);let a=answerAskQuestion(reviewBundle(s,range.from,range.to),p.plan);
  if(u.post)a=applyPost(a,u.post);assert.equal(a.ok,true,q);assert.ok(a.text.length>5,q);
 }
});

test('the generated dictionary is large: every verb in every Egyptian form',()=>{
 const size=lexiconSize();console.log('Egyptian dictionary surface forms',size);assert.ok(size>=100000);
 const s=seed();
 for(const f of ['هدفع','هندفع','بدفع','بندفع','حدفع','دفعت','دفعنا','مدفعتش','هتدفعلهم','هصرف','هنصرفه','صرفناها','مصرفتهاش','متصرفتش','اتصرفت','هيتصرف','هتكلفني','كلفتنا','بتكلفني','هيقبض','قبضوا','مقبضش','هيستلموا'])
  assert.match(understand(f+' مرتبات كام الشهر ده',s)?.question||'',/^(صافي الرواتب|الرواتب (غير )?المصروفة)/,f);
});

// ───────────── بنك مولَّد: مئات الآلاف من الصيغ ─────────────
const prefixes=['','يا حضوري','عايز اعرف','ممكن تقولي','لو سمحت قولي','هو احنا'];
const suffixes=['','لو سمحت','بالظبط','يا باشا'];
const periods=[['',''],['الشهر ده','الشهر ده'],['الشهر اللي فات','الشهر اللي فات'],['نوفمبر','نوفمبر'],['شهر 11','شهر 11']];
test('generated pay bank: owner payroll questions in any wording map to net payroll with period and scope',()=>{
 const s=seed();let count=0;
 const verbs=['هدفع','هندفع','بدفع','بندفع','حدفع','حندفع','هصرف','هنصرف','بصرف','بنصرف','دفعت','دفعنا','صرفت','صرفنا','هتدفع','هتصرف','المفروض ادفع','المفروض ندفع','محتاج ادفع','محتاجين ندفع','هيتصرف','هيتدفع','هتكلفني','هتكلفنا','بتكلفني','بتكلفنا','كلفتني','كلفتنا'];
 const objects=['مرتبات','المرتبات','رواتب','الرواتب','مرتبات الموظفين','فلوس المرتبات','ماهيات'];
 const scopes=[['',''],['فرع القاهرة','فرع القاهرة'],['في الإسكندرية','فرع الاسكندريه'],['لسارة','سارة علي'],['لعمر خالد','عمر خالد']];
 for(const v of verbs)for(const o of objects)for(const [order] of [[0],[1]])for(const [pw,pc] of periods)for(const [sw,sc] of scopes)for(const pre of prefixes)for(const suf of suffixes){
  const core=order?[v,'كام',o]:[o,v,'كام'];const q=[pre,...core,pw,sw,suf].filter(Boolean).join(' ');
  const u=understand(q,s);assert.ok(u,q);
  assert.ok(u.question.startsWith('صافي الرواتب'),q+' → '+u.question);
  if(pc)assert.ok(u.question.includes(pc),q+' → '+u.question);
  if(sc)assert.ok(N(u.question).includes(N(sc)),q+' → '+u.question);
  count++;
 }
 console.log('generated pay forms',count);assert.ok(count>=100000);
});

test('generated attendance bank: late, not clocked in, early leave and absence in any wording',()=>{
 const s=seed();let count=0;
 const late=['اتأخر','اتاخر','اتأخروا','بيتأخر','بيتأخروا','جه متأخر','جم متأخرين','جه متاخر','وصل متأخر','وصلوا متأخر','دخل متأخر','جه بعد ميعاده','وصل بعد الميعاد','مش بيجي في ميعاده'];
 const who=['مين','مين اللي','قولي مين','عايز اعرف مين','هات اسامي اللي'];
 const days=[['النهارده','النهارده'],['انهارده','النهارده'],['امبارح','امبارح'],['الشهر ده','الشهر ده'],['الاسبوع اللي فات','الاسبوع اللي فات'],['اول امبارح','اول امبارح']];
 const branches=[['',''],['في فرع القاهرة','فرع القاهرة'],['في اسكندرية','فرع الاسكندريه']];
 for(const v of late)for(const w of who)for(const [d,dc] of days)for(const [b,bc] of branches)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,w,v,d,b,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.ok(u,q);assert.ok(/اتأخر|اتاخر/.test(u.question),q+' → '+u.question);assert.ok(u.question.includes(dc),q+' → '+u.question);if(bc)assert.ok(N(u.question).includes(N(bc)),q+' → '+u.question);count++;
 }
 const none=['مين لسه مبصمش','مين لسه مابصمش','مين لسه ماسجلش حضور','مين لسه مجاش','مين مجاش','كام واحد لسه مجاش','محدش بصم لسه','مين لسه ماوصلش','مين مش موجود'];
 for(const v of none)for(const d of ['','النهارده','دلوقتي','لحد دلوقتي'])for(const [b,bc] of branches)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,v,d,b,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.equal(u?.extra?.kind,'noPunch',q);if(bc)assert.ok(N(u.question).includes(N(bc)),q);count++;
 }
 const early=['مشي بدري','روح بدري','خرج بدري','انصرف بدري','مشيوا بدري','روحوا بدري','بيمشي بدري','بيروح بدري','مشي قبل ميعاده','خرج قبل الميعاد','ساب الشغل بدري','بيزوغ','زوغ'];
 for(const v of early)for(const w of ['مين','مين اللي','كام واحد'])for(const [d] of days)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,w,v,d,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.equal(u?.extra?.kind,'early',q);count++;
 }
 const absent=[['مين غاب','attendance'],['مين اللي غابوا','attendance'],['كام يوم غياب','events'],['عدد ايام الغياب','events']];
 for(const [v,kind] of absent)for(const d of ['الشهر ده','امبارح','الشهر اللي فات','الاسبوع اللي فات'])for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,v,d,suf].filter(Boolean).join(' ');const r=resolveAsk(q,s,NOW);const plan=r.source==='base'?fluent(colloquial(q,s),s,NOW):fluent(colloquial(r.understood.question,s),s,NOW);assert.equal(plan.ok,true,q);assert.equal(plan.plan.kind,'attendance',q);if(kind==='events')assert.equal(plan.plan.metric,'events',q);count++;
 }
 console.log('generated attendance forms',count);assert.ok(count>=20000);
});

test('generated money bank: deductions, bonus, overtime, ranking and averages',()=>{
 const s=seed();let count=0;
 const parts=[[['الخصومات','الجزاءات','الاستقطاعات','اتخصم','هيتخصم','خصمنا','بنخصم'],'إجمالي الخصومات'],[['البونص','الحوافز','المكافآت','المكافات'],'إجمالي البونص'],[['الاوفر تايم','الاوفرتايم','الساعات الاضافية','الشغل الاضافي'],'إجمالي الأوفر تايم']];
 for(const [words,canon] of parts)for(const w of words)for(const tail of ['كام','بقى كام','كلفني كام','هيكلفني كام','وصل لكام','قد ايه'])for(const [pw,pc] of periods)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,w,tail,pw,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.ok(u,q);assert.ok(u.question.startsWith(canon),q+' → '+u.question);if(pc)assert.ok(u.question.includes(pc),q);count++;
 }
 for(const w of ['مين اعلى مرتب','مين اكبر مرتب','مين اكتر واحد بيقبض','مين اقل مرتب','اقل واحد بيقبض','مين اكتر واحد اتخصم منه','مين اكتر واحد خد بونص','مين اكتر واحد عمل اوفر تايم'])for(const [pw] of periods)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,w,pw,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.equal(u?.post?.op,'rank',q);assert.equal(u.post.top,1,q);count++;
 }
 for(const w of ['متوسط المرتبات','متوسط الرواتب','معدل المرتبات','متوسط الخصومات','الموظف بياخد كام في المتوسط'])for(const [pw] of periods)for(const pre of prefixes)for(const suf of suffixes){
  const q=[pre,w,pw,suf].filter(Boolean).join(' ');const u=understand(q,s);assert.equal(u?.post?.op,'avg',q);count++;
 }
 console.log('generated money forms',count);assert.ok(count>=5000);
});

test('safety: never guesses past a deliberate refusal',()=>{
 const s=seed();
 for(const q of ['مين مش متأخر الشهر ده','الرواتب ما عدا فرع القاهرة','عدد الموظفين الشهر اللي فات','رصيد الإجازات الشهر اللي فات','احذف الخصومات','ادفع المرتبات','اصرف مرتب سارة','مين اتأخر أو غاب الشهر ده','مرتب خالد سعيد كام','صافي راتب سالب','التأخير 41','التأخير في 2026','قارن الحضور بين فرع القاهرة وفرع الإسكندرية','مين جه متأخر في فرع المعادي','ليه الرواتب زادت بسبب الغياب','select * from employees','اعرض بيانات شركة تانية','ازاي اعرف باسورد الموظف'])
  {const r=resolveAsk(q,s,NOW);assert.notEqual(r.source,'understood',q+' → '+JSON.stringify(r.understood))}
 // تشابه الأسماء: المحرّك الأساسي هو اللي بيطلب الاختيار
 const t=seed();t.employees.push({...t.employees[1],id:'dup',name:'سارة محمد'});
 const r=resolveAsk('سارة هتقبض كام',t,NOW);assert.notEqual(r.source,'understood');
});

test('follow-ups keep the previous question context (the Egyptian layer does not steal them)',()=>{
 const s=seed();const p=fluent('مين اتأخر الشهر ده',s,NOW);assert.equal(p.ok,true);
 for(const q of ['كام دقيقة','والشهر اللي فات','طب امبارح'])assert.equal(resolveAsk(q,s,NOW,p.plan).source,'base',q);
});

// ───────────── الحسابات الإضافية ببيانات حقيقية ─────────────
function fixture(){
 const s=seed();s.records=[];s.requests=[];s.holidays=[];const P=structuredClone(s.company.policy);P.start='09:00';P.end='17:00';P.weekdays=[0,1,2,3,4];s.company.policy=P;
 const [a,b,c,d]=s.employees.map(e=>e.id);
 const rec=(id,e,day,inTime,outTime,late=0,extra={})=>s.records.push({id,employeeId:e,day,inTime,outTime,source:'manual',lateMinutes:late,deduction:0,overtime:0,overtimeApproved:false,waived:false,reason:'',policy:structuredClone(P),...extra});
 // 2026-12-20 is Sunday (workday). Dec 14-18 Sun-Thu workdays.
 rec('t1',a,'2026-12-20','08:55','');rec('t2',b,'2026-12-20','09:40','',40);
 for(const day of ['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18']){rec('a'+day,a,day,'09:00','17:00');rec('b'+day,b,day,'09:20','16:30',20,{earlyMinutes:30,early:true})}
 rec('c1',c,'2026-12-14','09:00','17:00');rec('c2',c,'2026-12-15','','');
 s.requests.push({id:'q1',employeeId:d,kind:'leave',leaveType:'annual',start:'2026-12-20',end:'2026-12-22',minutes:0,days:3,reason:'سفر',status:'approved',decision:'',weekdays:[]});
 s.requests.push({id:'q2',employeeId:c,kind:'leave',leaveType:'annual',start:'2026-12-21',end:'2026-12-21',minutes:0,days:1,reason:'',status:'pending',decision:'',weekdays:[]});
 s.requests.push({id:'q3',employeeId:b,kind:'arrival',start:'2026-12-23',end:'2026-12-23',minutes:60,days:0,reason:'دكتور',status:'pending',decision:'',weekdays:[]});
 return {s,ids:{a,b,c,d}};
}
const run=(q,s)=>{const u=understand(q,s);assert.ok(u?.extra,q);const base=planOf(u.question||'اعرض الإجازات المعتمدة الشهر ده',s,NOW);const plan={...base,...extraRange(u.extra,askLocalDay(NOW,s.company.policy.timezone),base)};return extraAnswer(u.extra,reviewBundle(s,plan.from,plan.to),plan,s)};

test('مين لسه مابصمش: separates clocked in, on leave, recorded absence and not yet',()=>{
 const {s}=fixture();const a=run('مين لسه مبصمش',s);
 assert.match(a.text,/لسه ١ ماسجلوش حضور: عمر خالد/);assert.match(a.text,/في إجازة أو مأمورية: نور حسن/);assert.match(a.text,/حضروا ٢ من ٤/);
 assert.equal(a.report.rows.find(r=>r[0]==='عمر خالد')[2],'لسه ماسجلش حضور');
});
test('early leave, attendance rate, perfect and discipline use the real schedule',()=>{
 const {s}=fixture();
 const e=run('مين مشي بدري الشهر ده',s);assert.equal(e.report.rows[0][0],'سارة علي');assert.equal(e.report.rows[0][2],6);assert.equal(e.report.rows[0][3],180);
 const r=run('نسبة الحضور الشهر ده',s);assert.match(r.text,/نسبة الحضور/);const omar=r.report.rows.find(x=>x[0]==='عمر خالد');assert.equal(omar[2],1);assert.equal(omar[3],2);assert.equal(omar[5],'50%');
 const p=run('مين ماتأخرش ولا مرة الاسبوع اللي فات',s);assert.ok(p.report.rows.some(x=>x[0]==='أحمد محمود'));assert.ok(!p.report.rows.some(x=>x[0]==='سارة علي'));
 const best=run('مين اكتر واحد ملتزم الاسبوع اللي فات',s);assert.equal(best.report.rows[0][0],'أحمد محمود');
 const worst=run('مين اقل واحد ملتزم الاسبوع اللي فات',s);assert.equal(worst.report.rows[0][0],'عمر خالد');assert.ok(!worst.report.rows.some(r=>r[0]==='نور حسن'));
});
test('upcoming leave, pending requests and clock times',()=>{
 const {s}=fixture();
 const up=run('مين عنده اجازة بكرة',s);assert.match(up.text,/نور حسن/);assert.match(up.text,/مستني موافقة: عمر خالد/);
 const u=understand('في طلبات مستنياني',s);const pend=pendingAnswer(s,planOf(u.question||'اعرض الإجازات المعلقة الشهر ده',s,NOW),NOW);assert.match(pend.text,/عندك ٢ طلب/);
 const t=run('سارة جت الساعة كام النهارده',s);assert.match(t.text,/سارة علي سجل حضور الساعة 09:40/);assert.match(t.text,/متأخر ٤٠ دقيقة/);
});
test('ranking, average and filters on payroll results',()=>{
 const s=seed();
 const go=q=>{const r=resolveAsk(q,s,NOW);const u=r.understood;const p=fluent(colloquial(u.question,s),s,NOW).plan;const range=askReadRange(p);return applyPost(answerAskQuestion(reviewBundle(s,range.from,range.to),p),u.post)};
 assert.match(go('مين اعلى مرتب في الشركة').text,/أحمد محمود/);
 assert.match(go('مين اقل مرتب').text,/^الأقل/);
 const avg=go('متوسط المرتبات كام');assert.match(avg.text,/١٤٬٨٧٥/);
 const f=go('مين مرتبه فوق 15 الف');assert.equal(f.report.rows.length,1);
});
test('profiles: hire, birthdays, contracts, insurance read employee files honestly',()=>{
 const s=seed(),[a,b]=s.employees.map(e=>e.id),plan=planOf('اعرض الإجازات المعتمدة الشهر ده',s,NOW);
 const files={[a]:{hireDate:'2026-12-01',birthDate:'1990-12-25',contractEnd:'2027-01-10',socialInsuranceStatus:'مؤمن عليه',insuranceNumber:'1'},[b]:{hireDate:'2025-03-01',birthDate:'1995-07-02'}};
 assert.match(profilesAnswer('hire',s,files,plan,NOW).text,/آخر واحد اتعين: أحمد محمود/);
 assert.match(profilesAnswer('birthday',s,files,plan,NOW).text,/أحمد محمود \(12-25\)/);
 assert.match(profilesAnswer('contract',s,files,plan,NOW).text,/أحمد محمود \(2027-01-10\)/);
 assert.match(profilesAnswer('insurance',s,files,plan,NOW).text,/مش متسجل لهم تأمينات/);
 assert.match(profilesAnswer('birthday',s,{},plan,NOW).text,/مش متسجل/);
});
test('how-to answers come from the help page, law answers stay general and point to a lawyer',()=>{
 assert.match(howtoAnswer('ازاي اضيف موظف','owner'),/موظف/);
 assert.match(lawAnswer('late'),/لائحة الجزاءات/);assert.match(lawAnswer('termination'),/محامي/);
});
