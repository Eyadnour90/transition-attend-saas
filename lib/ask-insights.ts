import {attendanceCalculation,round} from './domain.ts';
import {buildReport,reportRecordStatus,reportMonths,monthRange,type ReportBundle,type ReportData} from './reports.ts';
import {shift,sum,fmt,forecast,defaults,audit,cost,type Data} from './finance-review.ts';
import type {Snapshot} from './types.ts';
import type {PeopleData} from './people-five.ts';
import {normalizeArabic as norm} from './ask-hodoory-language.ts';
export const modes={brief:'ملخص الصباح',capacity:'تخطيط التغطية والإجازات',compare:'مقارنة فترات وموظفين',deep:'تحليل الحضور',team:'تقرير الموظفين المخصص',salaries:'تحليل الرواتب عبر الشهور',money:'محاكاة الرواتب',schedule:'محاكاة الحضور',meeting:'اجتماع الإدارة',week:'تقرير الأسبوع',staff:'ملخص موظف',alert:'تنبيه تأخير',warning:'مسودة إنذار',letter:'تعريف بالراتب',policy:'شرح سياسة الحضور',tasks:'أولويات اليوم'};
export type Mode=keyof typeof modes;
export type Options={window?:{from:string;to:string};priority?:string;maxLate?:number;maxAbsent?:number;external?:number;fixed?:number;pricing?:"minute"|"fixed"|"tiers"|"original";unit?:string;reprice?:boolean;periods?:string[];need?:number;mode:Mode;months:number;minSalary:number;minLate:number;noLeave:boolean;skip:string;skipPermits:boolean;sort:'amount'|'late'|'absence';minAbsent:number;join:'and'|'or';ids:string[];raise:number;ceiling:number;hires:number;salary:number;budget:number;start:string;rate:number;grace:number;employee:string;branch:string;ot:number;hours:number};
export function options(s:Snapshot):Options{return {mode:'brief',months:3,minSalary:0,minLate:0,noLeave:false,skip:'',skipPermits:false,sort:'late',minAbsent:0,join:'and',ids:[],raise:0,ceiling:0,hires:0,salary:0,budget:0,start:s.company.policy.start,rate:s.company.policy.minuteRate||0,grace:s.company.policy.grace,employee:'',branch:'',ot:0,hours:8}}
export const rangeFor=(o:Options,day:string)=>o.window||({from:o.mode==='week'?new Date(Date.parse(day+'T12:00:00Z')-6*86400000).toISOString().slice(0,10):shift(day.slice(0,7),1-o.months)+'-01',to:day});
export function check(o:Options){
 if(o.window&&(o.mode!=='team'||![o.window.from,o.window.to].every(d=>/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d))||o.window.from>o.window.to||Date.parse(o.window.to)-Date.parse(o.window.from)>366*86400000))throw Error('INPUT');
 if(![o.maxLate,o.maxAbsent,o.fixed,o.external].every(v=>v===undefined||Number.isFinite(v)&&v>=0&&v<=1e9))throw Error('INPUT');
 if(!Object.hasOwn(modes,o.mode)||![1,3,6,12].includes(o.months)||![o.minSalary,o.minLate,o.minAbsent,o.raise,o.ceiling,o.hires,o.salary,o.budget,o.rate,o.grace,o.hours].every(x=>Number.isFinite(x)&&x>=0&&x<=1e9)||!Number.isInteger(o.hires)||o.hires>10000||o.raise>300||o.grace>120||o.hours<1||o.hours>24||!Number.isFinite(o.ot)||o.ot< -100||o.ot>500||o.hires>0&&!o.salary||!/^([01]\d|2[0-3]):[0-5]\d$/.test(o.start))throw Error('INPUT')
}
function sheet(title:string,headers:string[],currency:string):ReportData{return {title,headers,currency,rows:[],notes:[],summary:[]}}
const eq=(a:string,b:string)=>norm(a)===norm(b);
export function route(input:string,s:Snapshot):Options|string|undefined{
 const q=norm(input),o=options(s);
 if(/^(?:توقع استهلاك الاجازات|محتاجين كام موظف|تخطيط التوظيف|احتياجات التوظيف|توقع الاجازات)$/.test(q)){o.mode='capacity';return o}
 const conditions=q.match(/^(?:هاتلي|هات|اعرض|وريني|تقرير) (?:كل )?الموظفين (?:اللي )?(.+)$/);
 if(conditions&&/بدون غياب|من غير غياب|بدون تاخير|من غير تاخير|بحد اقصي|علي الاكثر/.test(q)){
 o.mode='team';o.months=1;
 for(const c of conditions[1].replace(/ الشهر ده$/,'').split(/ و */)){
 if(/^(?:بدون|من غير) غياب$/.test(c))o.maxAbsent=0;
 else if(/^(?:بدون|من غير) تاخير$/.test(c))o.maxLate=0;
 else if(/^(?:بدون|من غير) اجازات$/.test(c))o.noLeave=true;
 else if(/^رتبهم حسب الخصومات$/.test(c))o.sort='amount';
 else {
 const a=c.match(/^(غياب|تاخير|راتب|مرتب) (بحد اقصي|اكتر من|فوق|اكثر من|اعلي من) ([0-9]+)(?: مرات| ايام)?$/);
 if(!a||a[2]==='بحد اقصي'&&!['غياب','تاخير'].includes(a[1]))return 'راجع الشروط، مثال «اعرض الموظفين بدون غياب وتاخير بحد اقصى ٢».';
 const field=a[1]==='غياب'?a[2]==='بحد اقصي'?'maxAbsent':'minAbsent':a[1]==='تاخير'?a[2]==='بحد اقصي'?'maxLate':'minLate':'minSalary';
 if(field.startsWith('max')?o[field]!==undefined:!+a[3]||!!o[field])return 'حدد شرطًا واحدًا لكل حد بقيمة موجبة.';
 o[field]=+a[3];
 }
 }
 return o
 }
 const unit=q.match(/^(?:حلل|اعرض|هاتلي|قارن) (?:حضور|تاخير|غياب|بيانات) (?:قسم|اداره|فريق|وظيفه) (.{2,60})$/);
 if(unit){o.mode='deep';o.unit=unit[1];return o}
 const compare=q.match(/^قارن (?:الحضور|الغياب|التاخير) (?:بين )?(20[0-9]{2}-[01][0-9]) (?:و|مع )? ?(20[0-9]{2}-[01][0-9])$/);
 if(compare){
 o.periods=[compare[1],compare[2]];o.months=12;o.mode='compare';
 return o
 }
 const key=(Object.keys(modes)as Mode[]).find(k=>eq(q,modes[k]));
 if(key){o.mode=key;return o}
 if(/^(?:صباح الخير )?(?:عندي ايه (?:مهم )?النهارده|ايه المهم النهارده|اعمل ايه النهارده|ملخص اليوم|المهام المعلقه|تقرير الصباح|morning brief)$/.test(q))return o;
 const comparison=q.match(/^(?:وريني |اعرض |اعمل |عايز )?(?:تحليل|قارن|مقارنه|اتجاهات|حلل) (?:الرواتب|المرتبات|الخصومات|الحوافز|الاضافي|الاوفرتايم) (?:خلال )?اخر (3|6|12) (?:شهور|اشهر)$/);
 if(comparison){o.mode='salaries';o.months=+comparison[1];return o}
 const period=q.match(/^(?:حلل|تحليل|قارن|اتجاهات|راجعلي|اعرض) (?:التاخير|التاخيرات|الغياب|الحضور|الانضباط|الحضور والغياب|الاداء التشغيلي) (?:في |خلال )?اخر (3|6|12|ثلاث|تلات|سته|ست) (?:شهور|اشهر)$/);
 if(period){o.mode='deep';o.months=Number(period[1])||(/ست/.test(period[1])?6:3);return o}
 if(/^(?:حلل الاداء التشغيلي|تحليل متعمق|deep analysis|ليه التاخير زاد|مين الناس اللي بقت بتيجي متاخر كتير عن الاول|مين اكتر حد اتحسن في الحضور)$/.test(q)){o.mode='deep';return o}
 if(/^(?:ليه (?:المرتبات|الرواتب|تكلفه الرواتب) (?:زادت|قلت)|راجع مخاطر الرواتب|توقع تكلفه نهايه الشهر)$/.test(q)){o.mode='money';return o}
 const cash=q.match(/^(?:لو |احسب لو )?(?:زودت|زودنا|رفعنا) (?:مرتب(?:ات)? |رواتب )?(?:كل )?الموظفين (\d+(?:\.\d+)?) ?[%٪](?: ما عدا اللي مرتباتهم فوق (\d+) *(الف)?)?(?: و(?:عينت|عينا|عيننا) (\d+) موظفين بمتوسط (\d+) *(الف)?)?(?: هحتاج كام زياده في السنه| هتكلفني كام| هندفع كام| كام في السنه)?$/);
 if(cash){o.mode='money';o.raise=+cash[1];o.ceiling=Number(cash[2]||0)*(cash[3]?1000:1);o.hires=Number(cash[4]||0);o.salary=Number(cash[5]||0)*(cash[6]?1000:1);return o}
 const draft=q.match(/^(?:اكتب |جهز |اعمل )?(?:لي )?(تنبيه تاخير|انذار|تعريف بالراتب|ملخص موظف|ملخص ملف موظف) (?:للموظف |لـ )?(.+)$/);
 if(draft){const candidates=s.employees.filter(e=>eq(e.name,draft[2])||eq('ل'+e.name,draft[2]));if(candidates.length!==1)return 'حدد الموظف من قائمة التحليل عشان نتجنب تشابه الأسماء.';
 o.employee=candidates[0].id;o.mode=draft[1]==='تنبيه تاخير'?'alert':draft[1]==='انذار'?'warning':draft[1]==='تعريف بالراتب'?'letter':'staff';return o}
 const filter=q.match(/^(?:هاتلي |هات |اعرض )?الموظفين اللي (?:مرتباتهم|رواتبهم) فوق (\d+) *(?:الاف|الف)? و?اتاخروا (?:اكتر|اكثر) من (\d+) مرات(?: (?:و)?(?:معندهمش|ماعندهمش|ما عندهمش) اجازات)?(?: الشهر ده)?(?: واستبعد (?:موظفين )?فرع (.+?))?(?: ورتبهم حسب (?:قيمه )?الخصومات)?$/);
 if(filter){o.mode='team';o.months=1;o.minSalary=+filter[1]*(/الاف|الف /.test(q)?1000:1);o.minLate=+filter[2];o.noLeave=q.includes('اجازات');o.sort=q.includes('الخصومات')?'amount':'late';if(filter[3]){const branches=s.branches.filter(b=>eq(b.name.replace(/^فرع /,''),filter[3])||eq(b.name.replace(/^فرع /,''),'ال'+filter[3]));if(branches.length!==1)return 'حدد الفرع المستبعد من قائمة التقرير المخصص.';o.skip=branches[0].id}return o}
}
export function operational(s:Snapshot,b:ReportBundle,o:Options,day:string,people?:PeopleData){
 check(o);const {from,to}=rangeFor(o,day),months=reportMonths(from,to),units=s.company.policy.currency;
 if(!['owner','hr'].includes(s.me.role)||b.from>from||b.to<to||b.snapshots.length!==months.length||months.some(m=>!b.snapshots.some(x=>x.month===m))||b.snapshots.some(x=>x.state.company.id!==s.company.id||x.state.me.id!==s.me.id||x.state.me.role!==s.me.role||!Array.isArray(x.state.records)||!Array.isArray(x.state.requests)))throw Error('SCOPE');
 const owner=s.me.role==='owner';
 if(o.mode==='compare'&&o.periods?.length&&(new Set(o.periods).size!==o.periods.length||o.periods.length<2||o.periods.some(m=>!months.includes(m))))throw Error('PERIOD');
 if(!owner&&(o.minSalary||['schedule','letter','warning','alert','team','money'].includes(o.mode)))throw Error('ACCESS');
 if(o.mode==='salaries'){
 if(!owner)throw Error('ACCESS');
 const report=sheet('تحليل الرواتب عبر الشهور',['الشهر','الأساسي','الخصومات والأقساط','المكافآت','الإضافي','الصافي','فرق الصافي','حالة المسير'],units);
 let previous:number|undefined;
 const warnings:string[]=[];
 for(const m of months){
 const snap=b.snapshots.find(x=>x.month===m)!.state;
 const src=buildReport(b,{...monthRange(m),kind:'payroll',branch:o.branch||'all',employee:'all',status:'all'},'ar');
 const total=(i:number)=>sum(src.rows,r=>Number(r[i]));
 const net=total(8),cuts=round(total(4)+total(5));
 if(net!==src.summary[3].value||cuts!==src.summary[2].value)throw Error('MISMATCH');
 if(!src.rows.length){report.rows.push([m,'—','—','—','—','—','—','لا سجلات']);previous=undefined;continue}
 report.rows.push([m,total(3),cuts,total(6),total(7),net,previous===undefined?'—':round(net-previous),snap.closedMonths.includes(m)?'مغلق':'تقديري']);
 if(previous!==undefined&&previous>0&&Math.abs(net-previous)>=previous*.25)warnings.push('تغير الصافي ٢٥٪ أو أكثر في '+m+'. راجع التعيينات وحالة الإقفال ومكونات الأجر.');
 previous=net
 }
 report.summary=[{label:'الشهور ذات السجلات',value:report.rows.filter(r=>typeof r[5]==='number').length},{label:'صافي الفترة المسجل',value:sum(report.rows,r=>typeof r[5]==='number'?r[5]:0)}];
 report.notes=[...warnings,'المصدر تقرير الرواتب الأصلي. لا تعني الكشوف المفتوحة تأكيد الصرف. الفارق عن الشهر السابق المتاح مباشرة.'];
 return {report,prompts:warnings,ids:[] as string[]}
 }
 const roster=b.snapshots.find(x=>x.month===to.slice(0,7))!.state.employees;
 if(o.ids.some(id=>!roster.some(e=>e.id===id))||o.employee&&!roster.some(e=>e.id===o.employee)||[o.skip,o.branch].some(id=>id&&!s.branches.some(b=>b.id===id)))throw Error('STALE');
 const req=[...new Map(b.snapshots.flatMap(x=>x.state.requests).map(r=>[r.id,r])).values()];
 const periods=o.mode==='compare'&&o.periods?.length?o.periods.slice().sort():months;
 const records=[...new Map(b.snapshots.flatMap(x=>x.state.records).map(r=>[r.id,r])).values()].filter(r=>r.day>=from&&r.day<=to&&periods.includes(r.day.slice(0,7)));
 const pending=req.filter(r=>r.status==='pending'||r.status==='pending_branch');
 const branch=(id:string)=>s.branches.find(x=>x.id===id)?.name||'غير محدد';
 const byDay=(r:typeof records[number])=>req.filter(q=>q.employeeId===r.employeeId&&q.status==='approved'&&q.start<=r.day&&q.end>=r.day&&(!q.weekdays?.length||q.weekdays.includes(new Date(r.day+'T12:00:00Z').getUTCDay())));
 let scoped:Set<string>|undefined;
 if(o.unit){
 if(!owner||!people?.owner)throw Error('ACCESS');
 const units=people.units.filter(u=>['department','job','team'].includes(u.kind)&&eq(u.name,o.unit!));
 const staff=people.staff.filter(x=>eq(x.title||'',o.unit!));
 if(units.length>1||(!units.length&&!staff.length))throw Error('UNIT');
 scoped=new Set((units.length?people.staff.filter(x=>[x.org?.team,x.org?.department,x.org?.job].includes(units[0].id)):staff).map(x=>x.id));
 }
 const selected=roster.filter(e=>(!scoped||scoped.has(e.id))&&(!o.employee||e.id===o.employee)&&(!o.branch||e.branchId===o.branch)&&(!o.skip||e.branchId!==o.skip)&&(!o.ids.length||o.ids.includes(e.id)));
 const stats=selected.map(e=>{
 const rows=records.filter(r=>r.employeeId===e.id),late=rows.filter(r=>reportRecordStatus(r,req)==='late'),abs=rows.filter(r=>reportRecordStatus(r,req)==='absent');
 const leave=req.filter(q=>q.employeeId===e.id&&q.status==='approved'&&q.kind==='leave'&&q.start<=to&&q.end>=from&&periods.some(m=>q.start<=m+'-31'&&q.end>=m+'-01'));
 const ot=sum(rows.filter(r=>r.overtimeApproved),r=>r.overtime||0),minutes=sum(late,r=>r.lateMinutes),amount=sum(late,r=>r.waived?0:r.deduction);
 const unclosed=rows.filter(r=>r.inTime&&!r.outTime&&r.day<day).length;
 const first=periods[0],last=periods.at(-1)!;
 const comparable=periods.length>1&&rows.some(r=>r.inTime&&r.day.startsWith(first))&&rows.some(r=>r.inTime&&r.day.startsWith(last));
 const rate=(m:string)=>late.filter(r=>r.day.startsWith(m)).length/Math.max(1,rows.filter(r=>r.day.startsWith(m)&&r.inTime).length);
 const drift=comparable?round((rate(last)-rate(first))*100):null;
 return {e,rows,late,abs,leave,ot,minutes,amount,unclosed,drift}
 });
 const chosen=stats.filter(x=>{
 const predicates:boolean[]=[];
 if(o.minSalary)predicates.push(x.e.salary>o.minSalary);
 if(o.minLate)predicates.push(x.late.length>o.minLate);
 if(o.minAbsent)predicates.push(x.abs.length>o.minAbsent);
 if((o.maxAbsent!==undefined||o.maxLate!==undefined)&&!x.rows.length)return false;
 return (o.maxLate===undefined||x.late.length<=o.maxLate)&&(o.maxAbsent===undefined||x.abs.length<=o.maxAbsent)&&(!o.noLeave||!x.leave.length)&&(!o.skipPermits||!x.late.some(r=>byDay(r).some(q=>q.kind==='arrival')))&&(!predicates.length||(o.join==='and'?predicates.every(Boolean):predicates.some(Boolean)))
 }).sort((a,b)=>(o.sort==='amount'?b.amount-a.amount:o.sort==='absence'?b.abs.length-a.abs.length:b.late.length-a.late.length)||b.minutes-a.minutes||a.e.name.localeCompare(b.e.name,'ar'));
 if((o.mode==='team'||o.mode==='schedule')&&selected.some(e=>!Number.isFinite(e.salary)))throw Error('INCOMPLETE_PAY');
 const report=sheet(modes[o.mode],['الموظف','الفرع','مرات التأخير','الدقائق','غياب مسجل','خروج ناقص','طلبات إجازة معتمدة','تغير معدل التأخير بالنقاط',...(owner?['خصم التأخير المسجل','إضافي معتمد']:[])],units);
 report.rows=chosen.map(x=>[x.e.name,branch(x.e.branchId),x.late.length,x.minutes,x.abs.length,x.unclosed,x.leave.length,x.drift??'—',...(owner?[x.amount,x.ot]:[])]);
 const count=sum(chosen,x=>x.late.length),missing=sum(chosen,x=>x.unclosed),absent=sum(chosen,x=>x.abs.length);
 report.summary=[{label:'الموظفون',value:chosen.length},{label:'تأخيرات',value:count},{label:'غياب مسجل',value:absent},{label:'خروج ناقص',value:missing}];
 const details:ReportData[]=[];
 const monthly=sheet('اتجاهات الفترة',['الشهر','حضور','تأخير','غياب','دقائق','طلبات إجازة تبدأ فيه',...(owner?['إضافي معتمد']:[])],units);
 const all=chosen.flatMap(x=>x.rows);
 const totals=periods.map(m=>{
 const rows=all.filter(r=>r.day.startsWith(m)),late=rows.filter(r=>reportRecordStatus(r,req)==='late');
 const l=chosen.flatMap(x=>x.leave).filter(r=>r.start.startsWith(m)).length;
 const ot=sum(rows.filter(r=>r.overtimeApproved),r=>r.overtime||0);
 const absent=rows.filter(r=>reportRecordStatus(r,req)==='absent').length;
 const present=rows.filter(r=>r.inTime).length;
 monthly.rows.push([m,present,late.length,absent,sum(late,r=>r.lateMinutes),l,...(owner?[ot]:[])]);
 return {ot,l,late:late.length,absent,present,volume:rows.length}
 });
 const notes=['المصدر سجلات الحضور والطلبات من '+from+' إلى '+to+'. لا يُعامل غياب البصمة كغياب مسجل. الشهر الحالي قد يكون غير مكتمل.','معدل التأخير = مرات التأخير ÷ مرات الحضور. التغير بين أول شهر وآخر شهر تتوفر لهما سجلات في طرفي الفترة.'];
 const prompts:string[]=[];
 if(o.unit)notes.unshift('تحديد النطاق من الهيكل التنظيمي الحالي — '+o.unit);
 if(o.mode==='deep'||o.mode==='meeting'){
 const grade=sheet('اتجاه تقييمات الأداء المسجلة',['الموظف','متوسط أول شهر تقييم','متوسط آخر شهر تقييم','فرق الدرجات','عدد الشهور','الاتجاه','الشهر (عدد التقييمات) والمتوسط'],units);
 if(owner&&people?.owner)for(const x of chosen){
 const scored=people.cases.filter(c=>c.employee===x.e.id&&c.kind==='monthly'&&c.status==='done'&&c.starts&&c.starts>=from&&c.starts<=day&&Array.isArray(c.reviews));
 const history=new Map<string,number[]>();
 for(const c of scored)for(const v of c.reviews){if(Number.isFinite(v.score)){const key=c.starts!.slice(0,7);history.set(key,[...(history.get(key)||[]),v.score])}}
 const keys=[...history.keys()].sort();
 if(keys.length<2)continue;
 const average=(k:string)=>round(sum(history.get(k)!,v=>v)/history.get(k)!.length),a=average(keys[0]),z=average(keys.at(-1)!);
 grade.rows.push([x.e.name,a,z,round(z-a),keys.length,z>a?'تحسن':z<a?'تراجع':'ثابت',keys.map(k=>k+' ('+history.get(k)!.length+') '+average(k)).join(' · ')])
 }
 if(grade.rows.length){grade.notes.push('متوسط المراجعات الرقمية للأهداف الشهرية المكتملة فقط. تتحقق الإدارة من قابلية مقارنة الأهداف قبل الاستنتاج.');details.push(grade)}else notes.push('لا تتوفر تقييمات شهرية رقمية مكتملة قابلة للمقارنة هنا. بيانات الانضباط وحدها لا تقيس الأداء الوظيفي.');
 }

 if(!all.length)notes.push('لا توجد سجلات مطابقة. الأصفار لا تثبت انتظام الحضور.');
 if(missing)prompts.push('راجع '+missing+' سجل دخول بلا خروج قبل اليوم.');
 const prev=o.mode==='compare'?undefined:totals.at(-3),last=totals.at(-2);
 if(prev&&last&&prev.volume&&last.volume){
 if(last.absent>prev.absent&&last.absent>=prev.absent*1.25)prompts.push('زاد الغياب المسجل من '+prev.absent+' إلى '+last.absent+' بين آخر شهرين كاملين. راجع الأذونات قبل أي قرار.');
 if(last.late>prev.late)prompts.push('زاد التأخير من '+prev.late+' إلى '+last.late+' في آخر شهرين كاملين. راجع توزيع الفروع.');
 if(owner&&last.ot>0&&last.ot>=2*prev.ot&&prev.ot>0)prompts.push('الإضافي المعتمد تضاعف على الأقل بين آخر شهرين كاملين.');
 }
 if(owner&&periods.length>=6){
 const pairs=totals.slice(0,-1).filter(x=>x.volume);
 const n=pairs.length,sl=sum(pairs,x=>x.l),so=sum(pairs,x=>x.ot);
 const cov=pairs.reduce((v,x)=>v+(x.l-sl/n)*(x.ot-so/n),0),variance=(field:'l'|'ot')=>pairs.reduce((v,x)=>v+(x[field]-(field==='l'?sl:so)/n)**2,0);
 const d=Math.sqrt(variance('l')*variance('ot'));
 if(n>=4&&d>0)notes.push('ارتباط عدد طلبات الإجازة بقيمة الإضافي في '+n+' أشهر سابقة = '+round(cov/d)+'. الارتباط لا يثبت السبب.');
 }
 if(o.mode==='compare'&&periods.length<3)notes.push('مقارنة ثنائية دون افتراض اتصال الشهرين.');
 const branches=sheet('توزيع الفروع',['الفرع','الموظفون','مرات التأخير','الغياب','نسبة التأخير %','تغير مرات التأخير آخر شهرين كاملين'],units);
 for(const b of s.branches){
 const subset=chosen.filter(x=>x.e.branchId===b.id);if(!subset.length)continue;
 const rows=subset.flatMap(x=>x.rows),l=subset.flatMap(x=>x.late),p=rows.filter(x=>x.inTime).length;
 const cmp=o.mode==='compare'?[]:periods.slice(-3,-1);
 const diff=cmp.length===2&&cmp.every(m=>rows.some(r=>r.day.startsWith(m)))?l.filter(x=>x.day.startsWith(cmp[1])).length-l.filter(x=>x.day.startsWith(cmp[0])).length:null;
 branches.rows.push([b.name,subset.length,l.length,sum(subset,x=>x.abs.length),p?round(100*l.length/p):'—',diff??'—']);
 if(diff&&diff>0)prompts.push('فرع '+b.name+' زاد '+diff+' حالة تأخير بين آخر شهرين كاملين.');
 }
 if(['brief','deep','tasks','meeting','week'].includes(o.mode)){
 const load=sheet('مؤشرات ضغط الفروع',['الفرع','نشطون','معلق لكل نشط','غياب لكل نشط',...(owner?['إضافي لكل نشط']:[])],units);
 const factors=sheet('تفسير فرق التأخير في آخر شهرين كاملين',['الفرع','فرق الحالات','أثر تغير عدد البصمات','أثر تغير معدل التأخير','حضور سابق','حضور لاحق'],units);
 for(const b of s.branches){
 const team=chosen.filter(x=>x.e.active&&x.e.branchId===b.id);
 if(!team.length)continue;
 const ids=new Set(team.map(x=>x.e.id)),n=ids.size;
 load.rows.push([b.name,n,round(pending.filter(q=>ids.has(q.employeeId)).length/n),round(sum(team,x=>x.abs.length)/n),...(owner?[round(sum(team,x=>x.ot)/n)]:[])]);
 const [a,z]=periods.slice(-3,-1).map(m=>{const rows=all.filter(r=>ids.has(r.employeeId)&&r.day.startsWith(m)&&r.inTime);return {n:rows.length,l:rows.filter(r=>reportRecordStatus(r,req)==='late').length}});
 if(a?.n&&z?.n){
 const volume=round((z.n-a.n)*a.l/a.n),delta=z.l-a.l;
 factors.rows.push([b.name,delta,volume,round(delta-volume),a.n,z.n])
 }
 }
 factors.notes=['للنشطين حاليًا. أثر الحجم = فرق الحضور × المعدل السابق. الباقي أثر المعدل، ولا يثبت علاقة سببية.'];
 load.notes=['للنشطين حاليًا. مؤشرات تشغيلية، لا تتضمن أحجام المشروعات.'];
 details.push(load);if(factors.rows.length)details.push(factors);
 }
 const weekdays=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'].map((name,i)=>({name,n:chosen.flatMap(x=>x.abs).filter(r=>new Date(r.day+'T12:00:00Z').getUTCDay()===i).length})).sort((a,b)=>b.n-a.n);
 if(weekdays[0].n)notes.push('أكثر أيام الغياب المسجل '+weekdays[0].name+' بواقع '+weekdays[0].n+' حالة. هذا عدد خام دون تعديل لأيام العمل.');
 if(['brief','tasks','meeting','week','deep'].includes(o.mode)){
 const queue=sheet('طلبات تنتظر قرارًا',['الفرع الحالي','عند مسؤول الفرع','بانتظار القرار التالي'],units);
 for(const b of s.branches){
 const subset=pending.filter(r=>chosen.some(x=>x.e.id===r.employeeId&&x.e.branchId===b.id));
 if(!subset.length)continue;
 const waiting=subset.filter(x=>x.status==='pending_branch').length;queue.rows.push([b.name,waiting,subset.length-waiting]);prompts.push('تابع '+subset.length+' طلب معلق في '+b.name+' منها '+waiting+' عند مسؤول الفرع.');
 }
 if(queue.rows.length)details.push(queue);
 if(people?.owner&&owner){
 const until=new Date(Date.parse(day+'T12:00:00Z')+30*86400000).toISOString().slice(0,10);
 const managers=sheet('توزيع الطلبات حسب المدير التنظيمي',['المدير التنظيمي الحالي','الطلبات المعلقة لفريقه','منها بمرحلة الفرع'],units);
 const staffById=new Map(people.staff.map(x=>[x.id,x]));
 const waits=new Map<string,typeof pending>();
 for(const req of pending){
 if(!chosen.some(x=>x.e.id===req.employeeId))continue;
 const lead=staffById.get(req.employeeId)?.org?.manager;
 if(lead&&staffById.has(lead))waits.set(lead,[...(waits.get(lead)||[]),req]);
 }
 for(const [lead,rows]of waits){
 const name=staffById.get(lead)!.name;
 managers.rows.push([name,rows.length,rows.filter(x=>x.status==='pending_branch').length]);
 if(rows.length>=3)prompts.push('تابع '+rows.length+' طلبات معلقة لفريق '+name+'. تحقق من صاحب خطوة الاعتماد الفعلية.');
 }
 if(managers.rows.length){managers.notes.push('المدير التنظيمي لا يساوي بالضرورة صاحب الاعتماد.');details.push(managers)}
 const due=people.cases.filter(c=>c.kind==='contract'&&c.signature&&c.status==='done'&&c.until_date&&c.until_date>=day&&c.until_date<=until&&chosen.some(x=>x.e.id===c.employee));
 if(due.length)prompts.push('راجع '+due.length+' عقد موقّع ينتهي خلال ٣٠ يومًا.');
 }else if(owner)notes.push('لم تُقرأ العقود ضمن هذا التقرير.');
 }
 if(o.mode==='compare'){
 notes.unshift('الشهور المختارة '+periods.join('، ')+'. الفروع حسب التسكين الحالي. تأكد من اكتمال أيام الفترة قبل تقييم الفرق.');
 const cross=sheet('مقارنة الموظفين حسب الشهر',['الموظف','الفترة','مرات التأخير','غياب مسجل','دقائق التأخير'],units);
 for(const x of chosen)for(const m of periods){const late=x.late.filter(r=>r.day.startsWith(m));cross.rows.push([x.e.name,m,late.length,x.abs.filter(r=>r.day.startsWith(m)).length,sum(late,r=>r.lateMinutes)])}
 details.push(cross)
 }
 if(['deep','meeting','week','brief'].includes(o.mode)){
 const ranked=chosen.filter(x=>x.drift!==null).sort((x,y)=>Number(x.drift)-Number(y.drift));
 if(ranked.length){
 const shifts=sheet('تغير الانضباط في الحضور',['الموظف','التغير بالنقاط','المؤشر'],units);
 shifts.rows=ranked.map(x=>[x.e.name,Number(x.drift),Number(x.drift)<0?'انخفاض التأخير':Number(x.drift)>0?'ارتفاع التأخير':'مستقر']);
 shifts.notes.push('ليس تقييمًا للإنتاجية. قارن الأيام المسجلة وحجم العينة أولًا.');details.push(shifts)
 }
 const missing=chosen.filter(x=>x.unclosed>0);
 if(missing.length){const list=sheet('متابعة الخروج',['الموظف','آخر تاريخ ناقص','عدد الحالات'],units);list.rows=missing.map(x=>[x.e.name,x.rows.filter(r=>r.inTime&&!r.outTime&&r.day<day).map(r=>r.day).sort().at(-1)!,x.unclosed]);details.push(list)}
 }
 if(o.mode==='capacity'){
 const completed=months.slice(0,-1),target=o.need||0;
 if(!Number.isInteger(target)||target<0||target>100000)throw Error('INPUT');
 const workDay=(id:string,date:string)=> (s.currentSchedules?.[id]||s.company.policy).weekdays.includes(new Date(date).getUTCDay())&&!s.holidays?.some(h=>h.day===date);
 const portions=new Map<string,Map<string,number>>();
 for(const x of chosen)for(const q of x.leave){
 const days=new Map<string,number>();let total=0;
 if(Date.parse(q.end)-Date.parse(q.start)>3660*86400000)throw Error('INPUT');
 for(let d=Date.parse(q.start);d<=Date.parse(q.end);d+=86400000){
 const date=new Date(d).toISOString().slice(0,10);
 if(workDay(x.e.id,date)&&(!q.weekdays?.length||q.weekdays.includes(new Date(d).getUTCDay()))){const m=date.slice(0,7);days.set(m,(days.get(m)||0)+1);total++}
 }
 if(!total){notes.push('تعذر توزيع إجازة حسب جدول العمل، راجع '+q.start);continue}
 portions.set(q.id,new Map([...days].map(([m,n])=>[m,n*(q.days??total)/total])))
 }
 const settings=s.company.policy.leaveSettings,credit=settings?.monthlyAccrual?settings.monthlyDays:0;
 const out=sheet('تقدير السنوي للشهر القادم',['الموظف','المتاح حاليًا','المتوسط الشهري','الرصيد بعد الاستهلاك المتوقع','استحقاق شهري مفترض'],units);
 for(const x of chosen.filter(x=>x.e.active)){
 const available=s.leaveBalances?.[x.e.id]?.annual?.available??x.e.leaveBalance;
 const usage=x.leave.filter(q=>(q.leaveType||'annual')==='annual');
 const avg=completed.length?round(sum(usage,q=>sum(completed,m=>portions.get(q.id)?.get(m)||0))/completed.length):null;
 out.rows.push([x.e.name,available??'—',avg??'—',avg!==null&&Number.isFinite(available)?round(available+credit-avg):'—',credit])
 }
 details.push(out);
 const staff=chosen.filter(x=>x.e.active).length;
 const need=sheet('تخطيط التغطية',['الشهر','نشطون حاليًا','أيام غياب مسجل','أيام إجازة','المتاح التقريبي بدوام كامل','احتياج إضافي'],units);
 for(const m of completed){
 const days=new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate();
 const dates=Array.from({length:days},(_,i)=>new Date(m+'-'+String(i+1).padStart(2,'0')+'T12:00:00Z')).map(d=>d.toISOString().slice(0,10));
 const active=chosen.filter(x=>x.e.active);
 const absent=sum(active,x=>x.abs.filter(r=>r.day.startsWith(m)).length);
 const leave=sum(active,x=>sum(x.leave,q=>portions.get(q.id)?.get(m)||0));
 const work=staff?sum(active,x=>dates.filter(d=>workDay(x.e.id,d)).length)/staff:0;
 const cap=work&&active.some(x=>x.rows.some(r=>r.day.startsWith(m)))?round(Math.max(0,staff-(absent+leave)/work)):null;
 need.rows.push([m,staff,absent,leave,cap??'—',target&&cap!==null?Math.max(0,Math.ceil(target-cap)):'—'])
 }
 details.push(need);notes.unshift('تقدير تخطيطي على أساس الفريق النشط الحالي ومتوسط أيام العمل وفق الجداول الحالية والعطلات المسجلة. المتاح = النشطون ناقص أيام الغياب والإجازات ÷ أيام العمل. الاحتياج فرق عن هدف التغطية '+(target||'غير المحدد')+'، لا يقيس الإنتاجية.','توزيع أيام الطلب بنسبة أيام العمل في كل شهر. التوقع يضيف استحقاق شهر حسب السياسة العامة ويطرح متوسط الاستهلاك السابق، قبل قيود الترحيل والتسوية السنوية. لا يشمل التغيرات المستقبلية في التعيين أو الجداول.');
 }
 if(owner&&o.mode==='schedule'){
 const sim=sheet('محاكاة غير معتمدة',['الموظف','بصمات قابلة للمحاكاة','الخصم المحسوب سابقًا','خصم افتراضي','فرق'],units);
 for(const x of chosen){
 const usable=x.rows.filter(r=>r.inTime&&r.policy&&!r.waived&&!r.missionStatus&&!byDay(r).length);
 if(!usable.length)continue;
 const old=sum(usable,r=>r.deduction),after=sum(usable,r=>{
 const min=(t:string)=>+t.slice(0,2)*60+ +t.slice(3),delta=min(o.start)-min(r.policy.start);
 const move=(t:string)=>new Date(((min(t)+delta+1440)%1440)*60000).toISOString().slice(11,16);
 const end=move(r.policy.end);
 const policy={...r.policy,start:o.start,end,overnight:end<o.start,firstEnd:r.policy.firstEnd&&move(r.policy.firstEnd),secondStart:r.policy.secondStart&&move(r.policy.secondStart),grace:o.grace,lateMode:o.pricing==='original'?r.policy.lateMode:o.pricing||'minute' as const,minuteRate:o.rate,fixedPenalty:o.fixed??r.policy.fixedPenalty};
 return attendanceCalculation(policy,r.calculationSalary??x.e.salary,r.inTime,'').deduction
 });
 sim.rows.push([x.e.name,usable.length,old,after,round(after-old)])
 }
 details.unshift(sim);notes.push('محاكاة بداية '+o.start+' وسماح '+o.grace+' دقيقة. '+(o.pricing==='fixed'?'جزاء ثابت '+(o.fixed??'من لائحة اليوم'):o.pricing==='tiers'?'شرائح اليوم':o.pricing==='original'?'طريقة اليوم':'سعر الدقيقة '+o.rate)+'. تُنقل الوردية بكامل مدتها مع مرونتها وفتراتها. المحاكاة لدخول الوردية فقط. استبعدت الإعفاءات والمأموريات والطلبات المعتمدة. لم تُعدّل أي لائحة.');
 }
 if(owner&&o.mode==='team'){
 if(o.reprice){
 const simulation=sheet('تطبيق قواعد اليوم المسجلة قبل الإعفاء',['الموظف','مرات قابلة للحساب','خصم افتراضي قبل الإعفاء','الخصم الفعلي لنفس الحالات'],units);
 for(const x of chosen){
 const eligible=x.late.filter(r=>r.policy&&r.inTime&&!r.missionStatus&&!byDay(r).length);
 if(!eligible.length)continue;
 const total=sum(eligible,r=>attendanceCalculation(r.policy,r.calculationSalary??x.e.salary,r.inTime,'').deduction);
 simulation.rows.push([x.e.name,eligible.length,total,sum(eligible,r=>r.waived?0:r.deduction)])
 }
 details.unshift(simulation);notes.unshift('محاكاة فقط حسب لائحة كل يوم قبل إلغاء الخصم، باستثناء المأموريات وأيام الطلبات المعتمدة. لا يُضاف خصم جديد.')
 }
 const estimate=sum(chosen,x=>sum(x.late,r=>r.policy?.dayDivisor>0?(r.calculationSalary??x.e.salary)*r.lateMinutes/(r.policy.dayDivisor*o.hours*60):0));
 notes.push('قيمة وقت التأخير التقريبية '+fmt(estimate)+' '+units+' على أساس الأجر ÷ مقسوم أيام اللائحة ÷ '+o.hours+' ساعات ÷ ٦٠ × دقائق التأخير. ليست خصمًا. خصومات التأخير المسجلة بعد الإعفاء '+fmt(sum(chosen,x=>x.amount))+'.');
 }
 if(o.mode==='policy')notes.unshift('سياسة الشركة العامة من '+s.company.policy.start+' إلى '+s.company.policy.end+'، السماح '+s.company.policy.grace+' دقيقة، وأيام الإجازة '+s.company.policy.leaveDays+'. قد تختلف سياسة الموظف.');
 if(['staff','alert','warning','letter'].includes(o.mode)){
 if(!o.employee||chosen.length!==1)throw Error('EMPLOYEE');
 const x=chosen[0],name=x.e.name;
 if(o.mode==='letter'){if(!Number.isFinite(x.e.salary))throw Error('INPUT');notes.unshift('مسودة للمراجعة — تُفيد '+s.company.name+' بأن '+name+' مسجل بوظيفة '+x.e.title+'، والأجر المسجل بملفه '+fmt(x.e.salary)+' '+units+' في '+day+'. لا يعد هذا المستند اعتمادًا أو إثبات صرف.')}
 if(o.mode==='alert'||o.mode==='warning')notes.unshift(x.late.length?'مسودة '+modes[o.mode]+' — الأستاذ/ة '+name+'، تظهر سجلات الفترة '+from+' حتى '+day+' عدد '+x.late.length+' حالة تأخير. يرجى مراجعة التواريخ '+x.late.slice(0,10).map(x=>x.day).join('، ')+' وإبلاغ الإدارة بأي إذن أو تصحيح. لا يترتب على المسودة جزاء أو إرسال تلقائي.':'لا توجد حالات تأخير مسجلة تبرر إعداد التنبيه.');
 }
 if(o.mode==='team')notes.push('الشروط الرقمية المفعلة '+(o.join==='and'?'مجتمعة':'أي منها')+'، أعلى من '+[o.minSalary?'أجر '+o.minSalary:'',o.minLate?'مرات تأخير '+o.minLate:'',o.minAbsent?'أيام غياب '+o.minAbsent:''].filter(Boolean).join('، ')+(o.skip?'، باستثناء '+branch(o.skip):'')+(o.noLeave?'، دون إجازات معتمدة':'')+(o.skipPermits?'، باستبعاد صاحب إذن يوم تأخيره':''));
 if(o.mode==='team'&&o.ids.length)notes.unshift('المجموعة السابقة تضم '+o.ids.length+' موظفًا، والمطابقون بعد الشروط '+chosen.length+'.');
 if(o.mode==='deep'&&all.length){
 const recurring=chosen.filter(x=>x.late.length>=3);
 notes.push('تكرر التأخير ثلاث مرات أو أكثر لدى '+recurring.length+' موظف. راجع الجداول والأذونات قبل تفسير الأسباب.');
 }
 if(o.mode==='team'&&o.minSalary===0&&o.minAbsent===0&&o.minLate===0)notes.splice(notes.findIndex(n=>n.startsWith('الشروط الرقمية')),1,'لا يوجد حد رقمي أدنى.'+(o.skipPermits?' استُبعد أصحاب إذن حضور معتمد يوم التأخير.':'')+(o.noLeave?' استُبعد أصحاب الإجازات المعتمدة.':'')+(o.skip?' الفرع المستبعد '+branch(o.skip):''));
 if(o.mode==='policy'){
 const p=s.company.policy;
 notes.push('احتساب التأخير — '+(p.lateMode==='minute'?'سعر الدقيقة '+p.minuteRate:p.lateMode==='fixed'?'جزاء ثابت '+p.fixedPenalty:p.tiers.map(t=>'بعد '+t.after+' دقيقة '+t.units+' يوم').join('، '))+'، مقسوم الأجر '+p.dayDivisor+'، المرونة '+(p.flexMinutes||0)+' دقيقة.','الغياب '+p.absenceUnits+' يوم، الإذن '+p.permissionHours+' ساعة، معامل الإضافي '+p.overtimeFactor+'.')
 }
 if(o.maxAbsent!==undefined||o.maxLate!==undefined)notes.push('لأصحاب السجلات فقط. أقصى غياب '+(o.maxAbsent??'غير محدد')+'، أقصى تأخير '+(o.maxLate??'غير محدد'));
 if(o.priority)prompts.sort((a,b)=>Number(b.includes(o.priority!))-Number(a.includes(o.priority!)));
 if(prompts.length&&['brief','meeting','tasks','deep','week'].includes(o.mode)){
 const agenda=sheet('جدول المتابعة المقترح',['الأولوية','الملاحظة','المسؤول المقترح','الإجراء','الموعد المقترح'],units);
 agenda.rows=prompts.map((v,i)=>[i+1,v,v.includes('عقد')?'الموارد البشرية':v.includes('إضافي')?'الرواتب':'مسؤول الفرع',v.includes('طلب')?'راجع مرحلة الاعتماد والطلبات الأقدم':v.includes('عقد')?'راجع التجديد وتاريخ الانتهاء':v.includes('خروج')?'طابق البصمة بنهاية الوردية':'قارن الأيام بالجدول والأذونات',i<3?'اليوم':'هذا الأسبوع']);
 details.unshift(agenda)
 }
 if(count!==sum(monthly.rows,r=>Number(r[2]))||absent!==sum(monthly.rows,r=>Number(r[3]))||sum(chosen,x=>x.minutes)!==sum(monthly.rows,r=>Number(r[4])))throw Error('MISMATCH');
 notes.push('التحقق الحسابي — تمت مطابقة مجاميع التأخير والغياب والدقائق مع تجميع الشهور. يحتسب الخروج الناقص للأيام قبل اليوم.');
 if(['alert','warning','letter','policy'].includes(o.mode))report.notes=[...notes,...prompts];else report.notes=[...prompts,...notes];report.sections=[...details,monthly,branches];
 return {report,ids:chosen.map(x=>x.e.id),prompts}
}
export function financial(d:Data,o:Options){
 check(o);if(d.s.me.role!=='owner')throw Error('ACCESS');
 const eligible=o.ceiling?d.run.rows.filter(x=>Number(x.items.basic??x.line.base)<=o.ceiling):d.run.rows;
 const base=forecast(d,defaults),r=sheet('التوقعات ومحاكاة الرواتب',['الشهر','بدون تغيير','زيادة الأساسي','التعيينات','الإضافي المتوقع','بعد التعديل','الفارق','تجاوز الميزانية'],d.s.company.policy.currency);
 if(!base.count)throw Error('NO_ROWS');
 const schedule=forecast(d,{...defaults,hires:o.hires,salary:o.salary,ot:o.ot}).schedule;
 const raises=forecast({...d,run:{...d.run,rows:eligible}},{...defaults,raise:o.raise}).schedule;
 const adjusted=schedule.map((x,i)=>round(x.total+raises[i].increase+(o.external||0)));
 r.rows=schedule.map((x,i)=>[x.month,x.recurring,raises[i].increase,x.hires,x.overtime,adjusted[i],round(adjusted[i]-x.recurring),o.budget?Math.max(0,round(adjusted[i]-o.budget)):'—']);
 const annual=sum(adjusted,x=>x),diff=round(annual-sum(schedule,x=>x.recurring));
 if(annual!==sum(r.rows,x=>Number(x[5]))||Math.abs(diff-sum(r.rows,x=>Number(x[6])))>.01)throw Error('MISMATCH');
 r.summary=[{label:'نهاية الشهر الحالي تقديريًا',value:base.expected},{label:'تكلفة ١٢ شهرًا قادمة',value:annual},{label:'فرق السنة',value:diff}];
 const first=schedule.find((x,i)=>o.budget&&adjusted[i]>o.budget);
 const flags=audit(d);
 const prompts=flags.filter(x=>x.level<2).slice(0,6).map(x=>x.name+' — '+x.title+'، '+x.action);
 if(first)prompts.unshift('تجاوز متوقع للميزانية أول مرة في '+first.month+'.');
 const compare=sheet('مقارنة افتراضات السنة',['الافتراض','تكلفة السنة','فارق عن الثبات'],r.currency);
 const other=[sum(schedule,x=>x.recurring),round(sum(schedule,x=>x.recurring)+sum(raises,x=>x.increase)),sum(schedule,x=>x.total),annual];
 compare.rows=other.map((v,i)=>[['ثبات','الزيادات فقط','التعيينات وتغيير الإضافي','الجميع'][i],v,round(v-other[0])]);const checks=sheet('كل نتائج مراجعة المسير',['الأولوية','الاسم','الفحص','الإجراء'],r.currency);
 checks.rows=flags.map(x=>[x.level,x.name,x.title,x.action]);
 r.sections=[compare,checks];
 if(o.external)prompts.push('يتضمن سيناريو الجميع التزامًا شهريًا إضافيًا '+o.external+'، بإجمالي '+round(o.external*12)+' سنويًا.');
 const prev=d.past.find(x=>x.month===shift(d.month,-1));
 if(prev){
 const parts=sheet('تفسير تغير التكلفة عن الشهر السابق',['المكون','السابق','الحالي','التغير'],r.currency);
 const aggregate=(rows:Data['run']['rows'])=>{const basic=sum(rows,x=>x.line.base),ot=sum(rows,x=>x.line.overtime),bonus=sum(rows,x=>x.line.bonus),total=sum(rows,cost);return [basic,ot,bonus,round(total-basic-ot-bonus),total]};
 const a=aggregate(prev.rows),b=aggregate(d.run.rows);parts.rows=b.map((x,i)=>[['الأساسي','الإضافي','الحوافز','باقي عناصر التكلفة','الإجمالي'][i],a[i],x,round(x-a[i])]);r.sections.push(parts)
 }else prompts.push('لم تتوفر بيانات الشهر السابق المقفل لشرح الفارق.');
 r.notes=[...prompts,'المصدر محاكي التوقعات ومراجعة المسير. الشهر الجاري قد لا يكون مكتملًا. لا تُرحّل المحاكاة.','زيادة '+o.raise+'٪ '+(o.ceiling?'لمن لا يتجاوز أساسيه '+o.ceiling:'للمستمرين')+'، وتعيين '+o.hires+' × '+o.salary+' وتغير الإضافي '+o.ot+'٪. من الشهر المقبل مع افتراض تجديد العقود.','فارق السنة = إجمالي التكلفة المعدلة ناقص التكلفة دون تغيير. الافتراضات لا تشمل أعباء إضافية على الزيادات والتعيينات.',...(d.missing.length?['تعذر جلب '+d.missing.join('، ')+'، التوقع يستخدم التاريخ المتاح.']:[])];
 return {report:r,prompts,ids:[] as string[]}
}
