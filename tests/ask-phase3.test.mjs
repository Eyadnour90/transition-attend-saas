import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewSeed} from '../lib/review.ts';
import {fluent} from '../lib/ask-fluent.ts';
import {understand} from '../lib/ask-egyptian.ts';
import {resolveAsk,planOf} from '../lib/ask-resolve.ts';
import {whyRanges,whySide,whyAnswer,rangeLabel,forecastRange,forecastAnswer} from '../lib/ask-extra.ts';
import {reportMonths} from '../lib/reports.ts';
import {askLocalDay} from '../lib/ask-hodoory-language.ts';

// «اسأل حضوري»: «ليه» بالأرقام والتوقعات، ببيانات حقيقية معروفة
const NOW='2026-12-20T11:00:00Z'; // الأحد
const bundle=(s,from,to)=>({from,to,generatedAt:NOW,snapshots:reportMonths(from,to).map(month=>({month,state:s}))});
function fixture(){
 const s=reviewSeed();s.records=[];s.requests=[];s.holidays=[];const P=structuredClone(s.company.policy);P.start='09:00';P.end='17:00';P.weekdays=[0,1,2,3,4];P.grace=10;s.company.policy=P;
 const [a,b,c,d]=s.employees.map(e=>e.id);
 const rec=(id,e,day,inTime,outTime,late=0,extra={})=>s.records.push({id,employeeId:e,day,inTime,outTime,source:'manual',lateMinutes:late,deduction:0,overtime:0,overtimeApproved:false,waived:false,reason:'',policy:structuredClone(P),...extra});
 // ديسمبر: سارة (b) اتأخرت 5 أيام 20 دقيقة واتخصم 50 كل يوم، وعمر (c) غاب يوم واتخصم 500 واتأخر مرة
 for(const day of ['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17']){rec('a'+day,a,day,'09:00','17:00');rec('b'+day,b,day,'09:20','16:30',20,{earlyMinutes:30,early:true,deduction:50})}
 rec('c1',c,'2026-12-14','09:00','17:00');rec('c2',c,'2026-12-15','','',0,{deduction:500});rec('c3',c,'2026-12-16','09:45','17:00',45);
 // نوفمبر: أحمد اتأخر مرة 30 دقيقة، وعمر غاب يومين
 rec('n1',a,'2026-11-10','09:30','17:00',30);rec('n2',c,'2026-11-11','','');rec('n3',c,'2026-11-12','','');
 // سارة بتتأخر كل أحد (آخر 8 أسابيع)
 for(const day of ['2026-11-01','2026-11-08','2026-11-15','2026-11-22','2026-11-29','2026-12-06'])rec('w'+day,b,day,'09:30','17:00',30);
 return {s,ids:{a,b,c,d}};
}
function why(s,q,prev){
 const r=resolveAsk(q,s,NOW,prev);const u=r.understood;assert.equal(u?.extra?.kind,'why',q+' → '+r.source);const e=u.extra;
 const t=planOf(e.target,s,NOW),rr=e.ref?planOf(e.ref,s,NOW):undefined;const w=whyRanges(e.family,t,rr,s,NOW);const pa={...t,...w.target},pb={...(rr||t),...w.ref};
 return {e,w,a:whyAnswer(e.family,whySide(e.family,bundle(s,pb.from,pb.to),pb,s,rangeLabel(pb.from,pb.to)),whySide(e.family,bundle(s,pa.from,pa.to),pa,s,rangeLabel(pa.from,pa.to)),e.dir,pa,s,NOW,w.note)};
}
function fore(s,q){
 const r=resolveAsk(q,s,NOW);const u=r.understood;assert.equal(u?.extra?.kind,'forecast',q+' → '+r.source);const base=planOf(u.question,s,NOW);
 const p={...base,...forecastRange(u.extra.topic,askLocalDay(NOW,s.company.policy.timezone),base)};return {e:u.extra,a:forecastAnswer(u.extra,bundle(s,p.from,p.to),p,s)};
}
const row=(a,name,i=0)=>a.report.rows.find(r=>r[i]===name);

test('why payroll: the net difference is split by item and by employee, and it says so when the user guessed the wrong direction',()=>{
 const {s}=fixture();const {a,w}=why(s,'ليه المرتبات زادت الشهر ده');
 assert.deepEqual([w.target.from,w.target.to,w.ref.from,w.ref.to],['2026-12-01','2026-12-31','2026-11-01','2026-11-30']);
 assert.match(a.text,/^بالعكس، صافي المرتبات قلّ ٧٥٠/);assert.match(a.text,/الخصومات اتغيّرت \(−٧٥٠ جنيه على الصافي: عمر خالد −٥٠٠ جنيه، سارة علي −٢٥٠ جنيه\)/);
 assert.deepEqual(row(a,'عمر خالد').slice(1,4),[15000,14500,-500]);assert.deepEqual(row(a,'سارة علي').slice(1,4),[12500,12250,-250]);
 assert.equal(a.report.rows.length,2);assert.equal(a.report.summary.find(x=>x.label==='الفرق').value,-750);
});
test('why payroll: new people on the payroll are named as a reason',()=>{
 const {s}=fixture();const nov=structuredClone(s);nov.employees=nov.employees.filter(e=>e.name!=='نور حسن');
 const t=planOf('صافي الرواتب الشهر ده',s,NOW),w=whyRanges('payroll',t,undefined,s,NOW);
 const A=whySide('payroll',bundle(nov,w.ref.from,w.ref.to),{...t,...w.ref},nov,'نوفمبر'),B=whySide('payroll',bundle(s,w.target.from,w.target.to),{...t,...w.target},s,'ديسمبر');
 const a=whyAnswer('payroll',A,B,'up',{...t,...w.target},s,NOW);
 assert.match(a.text,/صافي المرتبات زاد/);assert.match(a.text,/اتضاف للكشف موظف واحد \(جداد غالبًا\) \(\+١٤٬٠٠٠ جنيه على الصافي: نور حسن\)/);
 assert.equal(row(a,'نور حسن')[4],'جديد في الكشف');
});
test('why late: same number of days in a month that is not over, who added the most, by branch, and a schedule change',()=>{
 const {s}=fixture();const {a,w}=why(s,'ليه التأخير زاد');
 assert.deepEqual([w.target.from,w.target.to,w.ref.from,w.ref.to],['2026-12-01','2026-12-20','2026-11-01','2026-11-20']);assert.match(w.note,/بنفس عدد الأيام/);
 // نوفمبر (1–20): أحمد مرة + سارة 3 أحد = 4. ديسمبر (1–20): سارة 6 + عمر 1 = 7
 assert.match(a.text,/^التأخير زاد من ٤ مرات لـ٧ مرات \(\+٣\)/);assert.match(a.text,/أغلب الفرق من: سارة علي \+٣، عمر خالد \+١/);assert.match(a.text,/حسب الفرع: القاهرة \+٢، الإسكندرية \+١/);
 assert.deepEqual(row(a,'سارة علي').slice(3,6),[3,6,3]);
 // ميعاد الحضور اتغيّر
 const t=structuredClone(s);for(const r of t.records)if(r.day>='2026-12-01')r.policy.start='08:30';
 assert.match(why(t,'ليه التأخير زاد').a.text,/ميعاد الحضور اتغيّر من 09:00 لـ08:30/);
});
test('why absence, branch scope, a single day, and an explicit reference period',()=>{
 const {s}=fixture();
 assert.match(why(s,'ليه الغياب زاد الشهر ده').a.text,/^بالعكس، الغياب قلّ من يومين لـيوم واحد/);
 const br=why(s,'ليه فرع القاهرة متأخر كتير').a;assert.ok(br.report.rows.every(r=>r[1]==='القاهرة'));
 const d=why(s,'ليه التأخير زاد امبارح');assert.equal(d.w.target.from,'2026-12-19');assert.equal(d.w.ref.from,'2026-12-17'); // السبت 19، وآخر يوم شغل قبله الخميس 17
 const x=why(s,'ليه المرتبات زادت في ديسمبر عن نوفمبر');assert.deepEqual([x.w.target.from,x.w.ref.from],['2026-12-01','2026-11-01']);
 const y=why(s,'ليه الخصومات زادت عن الشهر اللي فات');assert.deepEqual([y.w.target.from,y.w.ref.from],['2026-12-01','2026-11-01']);
});
test('why was this employee deducted: the amount, the record behind it day by day, and any manual part',()=>{
 const {s}=fixture();const {a}=why(s,'ليه سارة اتخصم منها');
 assert.match(a.text,/^اتخصم من سارة علي ٢٥٠ جنيه في ديسمبر \(قبلها ٠ جنيه في نوفمبر\)/);assert.match(a.text,/تأخير ٦ مرات/);
 assert.equal(a.report.rows.length,5);assert.deepEqual(a.report.rows[0].slice(1,4),['تأخير',20,50]);
 const o=why(s,'ليه عمر اتخصم منه').a;assert.match(o.text,/غياب مسجل يوم واحد/);assert.deepEqual(o.report.rows[0].slice(1,4),['غياب',0,500]);
 const t=structuredClone(s);t.adjustments=[...(t.adjustments||[])];
 assert.ok(!/مش مربوط بيوم حضور/.test(a.text));
});
test('«ليه؟» right after a question explains that same question',()=>{
 const {s}=fixture();const p=fluent('مين اتأخر الشهر ده',s,NOW).plan;const {a,e}=why(s,'ليه؟',p);
 assert.equal(e.family,'late');assert.match(a.text,/التأخير زاد/);
 const q=fluent('إجمالي الخصومات الشهر ده',s,NOW).plan;assert.equal(why(s,'طب ليه',q).e.family,'deduction');
 assert.equal(resolveAsk('كام دقيقة',s,NOW,p).source,'base');
});

test('forecast payroll: deductions and overtime scaled by workdays left, base fixed',()=>{
 const {s}=fixture();const {a}=fore(s,'هندفع كام اخر الشهر لو فضلنا كده');
 // ديسمبر: أحد–خميس. عدّى 13 يوم شغل (1–19) وفاضل 10 (20–31)
 assert.match(a.text,/عدّى ١٣ يوم شغل وفاضل ١٠ أيام/);
 const ded=row(a,'الخصومات');assert.equal(ded[1],750);assert.equal(ded[2],Math.round(750*23/13));
 assert.equal(row(a,'الأساسي')[2],59500);assert.equal(row(a,'الصافي')[2],Math.round(59500-750*23/13));
});
test('forecast late and absence to the end of the month',()=>{
 const {s}=fixture();const {a}=fore(s,'التأخير هيوصل لكام اخر الشهر');
 assert.match(a.text,/لحد امبارح: تأخير ٧ مرات في ١٣ يوم شغل/);assert.equal(row(a,'سارة علي')[3],Math.round(6*23/13));
 assert.match(fore(s,'الغياب هيوصل لكام اخر الشهر').a.text,/غياب يوم واحد/);
});
test('forecast leave balance: monthly use over 90 days, who runs out first',()=>{
 const {s,ids}=fixture();s.leaveBalances={[ids.b]:{annual:{available:2,remaining:2}},[ids.c]:{annual:{available:6,remaining:6}}};
 s.requests.push({id:'L1',employeeId:ids.c,kind:'leave',leaveType:'annual',start:'2026-11-01',end:'2026-11-06',minutes:0,days:6,reason:'',status:'approved',decision:'',weekdays:[]});
 const {a}=fore(s,'مين رصيد اجازاته هيخلص قريب');
 assert.equal(a.report.rows[0][0],'سارة علي');assert.match(a.text,/سارة علي \(يومين، مش هيخلص بالمعدل ده\)/);
 const omar=row(a,'عمر خالد');assert.deepEqual(omar.slice(1,4),[6,6,2]);assert.equal(omar[4],'بعد حوالي ٣ شهور');
});
test('forecast weekday habits and tomorrow',()=>{
 const {s}=fixture();
 const p=fore(s,'مين بيتأخر كل يوم حد').a;assert.match(p.text,/سارة علي \(تأخير غالبًا يوم الأحد: ٧ من ٧\)/);
 assert.match(fore(s,'مين بيتأخر دايما يوم الخميس').a.text,/مفيش حد بيتأخر أو بيغيب بانتظام يوم الخميس/);
 assert.match(fore(s,'انهي يوم الناس بتتأخر فيه اكتر').a.text,/التأخير بيكتر يوم الأحد/);
 // بكرة الاتنين: محدش عنده عادة. لو بكرة أحد: سارة
 assert.match(fore(s,'مين متوقع يتأخر بكرة').a.text,/^بكرة الاتنين 21\/12\. مفيش حد بيتأخر بانتظام/);
 const t=structuredClone(s);for(const r of t.records)if(r.employeeId===s.employees[1].id&&r.day<'2026-12-20'){const d=new Date(r.day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);r.day=d.toISOString().slice(0,10)}
 assert.match(fore(t,'مين متوقع يتأخر بكرة').a.text,/متوقع يتأخروا .*سارة علي/);
 const h=structuredClone(s);h.holidays=[{day:'2026-12-21',name:'إجازة'}];assert.match(fore(h,'مين ممكن يغيب بكرة').a.text,/إجازة رسمية/);
});

test('generated variants: thousands of «why» and forecast wordings land on the right calculation',()=>{
 const s=reviewSeed(),bad=[];let n=0;
 const whyW=['ليه','ليش','ايه السبب ان','اشمعنى','ايه سبب ان'],tail=['','؟',' يا حضوري',' بالظبط'];
 const topics=[['المرتبات','payroll'],['الرواتب','payroll'],['الصافي','payroll'],['الخصومات','deduction'],['الاوفر تايم','ot'],['التأخير','late'],['التاخيرات','late'],['الغياب','absence']];
 const dirs=['زادت','قلت','زاد','قل','كترت','نزلت','اتغيرت'],pers=['','الشهر ده','الشهر اللي فات','في نوفمبر','عن الشهر اللي فات'];
 for(const w of whyW)for(const [t,f] of topics)for(const d of dirs)for(const p of pers)for(const z of tail){const q=(w+' '+t+' '+d+' '+p+z).replace(/\s+/g,' ').trim();n++;const u=understand(q,s,NOW);if(u?.extra?.kind!=='why'||u.extra.family!==f)bad.push(q+' → '+JSON.stringify(u?.extra||u?.question))}
 const fq=[['هندفع كام اخر الشهر','payroll'],['المرتبات هتوصل لكام اخر الشهر','payroll'],['هنقبض كام اخر الشهر لو فضلنا كده','payroll'],['التأخير هيوصل لكام اخر الشهر','late'],['الغياب هيوصل لكام لو فضلنا كده','absence'],['مين رصيده قرب يخلص','leave'],['رصيد الاجازات هيخلص امتى','leave'],['مين بيتأخر دايما يوم الخميس','pattern'],['مين بيغيب كل حد','pattern'],['مين متوقع يتأخر بكرة','tomorrow'],['مين ممكن يغيب بكره','tomorrow']];
 for(const [q,t] of fq)for(const pre of ['','يا حضوري ','قولي ','عايز اعرف '])for(const z of tail){const qq=pre+q+z;n++;const u=understand(qq,s,NOW);if(u?.extra?.kind!=='forecast'||u.extra.topic!==t)bad.push(qq+' → '+JSON.stringify(u?.extra||u?.question))}
 console.log('phase 3 generated forms',n);assert.deepEqual(bad,[]);assert.ok(n>3000);
});
test('safety: «why» never guesses past a deliberate refusal or changes other answers',()=>{
 const s=reviewSeed();
 for(const q of ['ليه الرواتب زادت بسبب الغياب','ليه مش بتيجي سارة','ليه بيتخصم على التأخير','احذف الخصومات وقولي ليه'])assert.notEqual(resolveAsk(q,s,NOW).understood?.extra?.kind,'why',q);
 assert.equal(understand('توقع المرتبات الشهر الجاي',s,NOW)?.extra?.kind,undefined);
 assert.equal(understand('مين اتأخر يوم الخميس',s,NOW)?.extra?.kind,undefined);
 assert.equal(understand('هدفع مرتبات كام الشهر ده',s,NOW)?.extra,undefined);
});
