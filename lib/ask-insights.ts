import {attendanceCalculation,round} from './domain.ts';
import {reportRecordStatus,reportMonths,monthRange,type ReportBundle,type ReportData} from './reports.ts';
import {shift,sum,fmt,forecast,defaults,audit,cost,type Data} from './finance-review.ts';
import type {Snapshot} from './types.ts';
import type {PeopleData} from './people-five.ts';
import {normalizeArabic as norm} from './ask-hodoory-language.ts';
export const modes={brief:'ملخص الصباح',deep:'تحليل الحضور',team:'تقرير الموظفين المخصص',money:'محاكاة الرواتب',schedule:'محاكاة الحضور',meeting:'اجتماع الإدارة',week:'تقرير الأسبوع',staff:'ملخص موظف',alert:'تنبيه تأخير',warning:'مسودة إنذار',letter:'تعريف بالراتب',policy:'شرح سياسة الحضور',tasks:'أولويات اليوم'};
export type Mode=keyof typeof modes;
export type Options={mode:Mode;months:number;minSalary:number;minLate:number;noLeave:boolean;skip:string;skipPermits:boolean;sort:'amount'|'late'|'absence';minAbsent:number;join:'and'|'or';ids:string[];raise:number;ceiling:number;hires:number;salary:number;budget:number;start:string;rate:number;grace:number;employee:string;branch:string;ot:number;hours:number};
export function options(s:Snapshot):Options{return {mode:'brief',months:3,minSalary:0,minLate:0,noLeave:false,skip:'',skipPermits:false,sort:'late',minAbsent:0,join:'and',ids:[],raise:0,ceiling:0,hires:0,salary:0,budget:0,start:s.company.policy.start,rate:s.company.policy.minuteRate||0,grace:s.company.policy.grace,employee:'',branch:'',ot:0,hours:8}}
export const rangeFor=(o:Options,day:string)=>({from:o.mode==='week'?new Date(Date.parse(day+'T12:00:00Z')-6*86400000).toISOString().slice(0,10):shift(day.slice(0,7),1-o.months)+'-01',to:day});
export function check(o:Options){
 if(!Object.hasOwn(modes,o.mode)||![1,3,6,12].includes(o.months)||![o.minSalary,o.minLate,o.minAbsent,o.raise,o.ceiling,o.hires,o.salary,o.budget,o.rate,o.grace,o.hours].every(x=>Number.isFinite(x)&&x>=0&&x<=1e9)||!Number.isInteger(o.hires)||o.hires>10000||o.raise>300||o.grace>300||o.hours<1||o.hours>24||!Number.isFinite(o.ot)||o.ot< -100||o.ot>500||o.hires>0&&!o.salary||!/^([01]\d|2[0-3]):[0-5]\d$/.test(o.start))throw Error('INPUT')
}
function sheet(title:string,headers:string[],currency:string):ReportData{return {title,headers,currency,rows:[],notes:[],summary:[]}}
const eq=(a:string,b:string)=>norm(a)===norm(b);
export function route(input:string,s:Snapshot):Options|string|undefined{
 const q=norm(input),o=options(s);
 const key=(Object.keys(modes)as Mode[]).find(k=>eq(q,modes[k]));
 if(key){o.mode=key;return o}
 if(/^(?:صباح الخير )?(?:عندي ايه (?:مهم )?النهارده|ايه المهم النهارده|اعمل ايه النهارده|ملخص اليوم|المهام المعلقه|تقرير الصباح|morning brief)$/.test(q))return o;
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
 if(!owner&&(o.minSalary||['schedule','letter','warning','alert','team','money'].includes(o.mode)))throw Error('ACCESS');
 const roster=b.snapshots.find(x=>x.month===day.slice(0,7))!.state.employees;
 if(o.ids.some(id=>!roster.some(e=>e.id===id))||o.employee&&!roster.some(e=>e.id===o.employee)||[o.skip,o.branch].some(id=>id&&!s.branches.some(b=>b.id===id)))throw Error('STALE');
 const req=[...new Map(b.snapshots.flatMap(x=>x.state.requests).map(r=>[r.id,r])).values()];
 const records=[...new Map(b.snapshots.flatMap(x=>x.state.records).map(r=>[r.id,r])).values()].filter(r=>r.day>=from&&r.day<=day);
 const pending=req.filter(r=>r.status==='pending'||r.status==='pending_branch');
 const branch=(id:string)=>s.branches.find(x=>x.id===id)?.name||'غير محدد';
 const byDay=(r:typeof records[number])=>req.filter(q=>q.employeeId===r.employeeId&&q.status==='approved'&&q.start<=r.day&&q.end>=r.day&&(!q.weekdays?.length||q.weekdays.includes(new Date(r.day+'T12:00:00Z').getUTCDay())));
 const selected=roster.filter(e=>(!o.employee||e.id===o.employee)&&(!o.branch||e.branchId===o.branch)&&(!o.skip||e.branchId!==o.skip)&&(!o.ids.length||o.ids.includes(e.id)));
 const stats=selected.map(e=>{
 const rows=records.filter(r=>r.employeeId===e.id),late=rows.filter(r=>reportRecordStatus(r,req)==='late'),abs=rows.filter(r=>reportRecordStatus(r,req)==='absent');
 const leave=req.filter(q=>q.employeeId===e.id&&q.status==='approved'&&q.kind==='leave'&&q.start<=day&&q.end>=from);
 const ot=sum(rows.filter(r=>r.overtimeApproved),r=>r.overtime||0),minutes=sum(late,r=>r.lateMinutes),amount=sum(late,r=>r.waived?0:r.deduction);
 const unclosed=rows.filter(r=>r.inTime&&!r.outTime&&r.day<day).length;
 const first=months[0],last=months.at(-1)!;
 const comparable=months.length>1&&rows.some(r=>r.day.startsWith(first))&&rows.some(r=>r.day.startsWith(last));
 const rate=(m:string)=>late.filter(r=>r.day.startsWith(m)).length/Math.max(1,rows.filter(r=>r.day.startsWith(m)&&r.inTime).length);
 const drift=comparable?round((rate(last)-rate(first))*100):null;
 return {e,rows,late,abs,leave,ot,minutes,amount,unclosed,drift}
 });
 const chosen=stats.filter(x=>{
 const predicates:boolean[]=[];
 if(o.minSalary)predicates.push(x.e.salary>o.minSalary);
 if(o.minLate)predicates.push(x.late.length>o.minLate);
 if(o.minAbsent)predicates.push(x.abs.length>o.minAbsent);
 return (!o.noLeave||!x.leave.length)&&(!o.skipPermits||!x.late.some(r=>byDay(r).some(q=>q.kind==='arrival')))&&(!predicates.length||(o.join==='and'?predicates.every(Boolean):predicates.some(Boolean)))
 }).sort((a,b)=>(o.sort==='amount'?b.amount-a.amount:o.sort==='absence'?b.abs.length-a.abs.length:b.late.length-a.late.length)||b.minutes-a.minutes||a.e.name.localeCompare(b.e.name,'ar'));
 const report=sheet(modes[o.mode],['الموظف','الفرع','مرات التأخير','الدقائق','غياب مسجل','خروج ناقص','طلبات إجازة معتمدة','تغير معدل التأخير بالنقاط',...(owner?['خصم التأخير المسجل','إضافي معتمد']:[])],units);
 report.rows=chosen.map(x=>[x.e.name,branch(x.e.branchId),x.late.length,x.minutes,x.abs.length,x.unclosed,x.leave.length,x.drift??'—',...(owner?[x.amount,x.ot]:[])]);
 const count=sum(chosen,x=>x.late.length),missing=sum(chosen,x=>x.unclosed),absent=sum(chosen,x=>x.abs.length);
 report.summary=[{label:'الموظفون',value:chosen.length},{label:'تأخيرات',value:count},{label:'غياب مسجل',value:absent},{label:'خروج ناقص',value:missing}];
 const details:ReportData[]=[];
 const monthly=sheet('اتجاهات الفترة',['الشهر','حضور','تأخير','غياب','دقائق','طلبات إجازة تبدأ فيه',...(owner?['إضافي معتمد']:[])],units);
 const all=chosen.flatMap(x=>x.rows);
 const totals=months.map(m=>{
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
 if(!all.length)notes.push('لا توجد سجلات مطابقة. الأصفار لا تثبت انتظام الحضور.');
 if(missing)prompts.push('راجع '+missing+' سجل دخول بلا خروج قبل اليوم.');
 const prev=totals.at(-3),last=totals.at(-2);
 if(prev&&last&&prev.volume&&last.volume){
 if(last.absent>prev.absent&&last.absent>=prev.absent*1.25)prompts.push('زاد الغياب المسجل من '+prev.absent+' إلى '+last.absent+' بين آخر شهرين كاملين. راجع الأذونات قبل أي قرار.');
 if(last.late>prev.late)prompts.push('زاد التأخير من '+prev.late+' إلى '+last.late+' في آخر شهرين كاملين. راجع توزيع الفروع.');
 if(owner&&last.ot>0&&last.ot>=2*prev.ot&&prev.ot>0)prompts.push('الإضافي المعتمد تضاعف على الأقل بين آخر شهرين كاملين.');
 }
 if(owner&&months.length>=6){
 const pairs=totals.slice(0,-1).filter(x=>x.volume);
 const n=pairs.length,sl=sum(pairs,x=>x.l),so=sum(pairs,x=>x.ot);
 const cov=pairs.reduce((v,x)=>v+(x.l-sl/n)*(x.ot-so/n),0),variance=(field:'l'|'ot')=>pairs.reduce((v,x)=>v+(x[field]-(field==='l'?sl:so)/n)**2,0);
 const d=Math.sqrt(variance('l')*variance('ot'));
 if(n>=4&&d>0)notes.push('ارتباط عدد طلبات الإجازة بقيمة الإضافي في '+n+' أشهر سابقة = '+round(cov/d)+'. الارتباط لا يثبت السبب.');
 }
 const branches=sheet('توزيع الفروع',['الفرع','الموظفون','مرات التأخير','الغياب','نسبة التأخير %','تغير مرات التأخير آخر شهرين كاملين'],units);
 for(const b of s.branches){
 const subset=chosen.filter(x=>x.e.branchId===b.id);if(!subset.length)continue;
 const rows=subset.flatMap(x=>x.rows),l=subset.flatMap(x=>x.late),p=rows.filter(x=>x.inTime).length;
 const cmp=months.slice(-3,-1);
 const diff=cmp.length===2&&cmp.every(m=>rows.some(r=>r.day.startsWith(m)))?l.filter(x=>x.day.startsWith(cmp[1])).length-l.filter(x=>x.day.startsWith(cmp[0])).length:null;
 branches.rows.push([b.name,subset.length,l.length,sum(subset,x=>x.abs.length),p?round(100*l.length/p):'—',diff??'—']);
 if(diff&&diff>0)prompts.push('فرع '+b.name+' زاد '+diff+' حالة تأخير بين آخر شهرين كاملين.');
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
 const due=people.cases.filter(c=>c.kind==='contract'&&c.signature&&c.status==='done'&&c.until_date&&c.until_date>=day&&c.until_date<=until&&chosen.some(x=>x.e.id===c.employee));
 if(due.length)prompts.push('راجع '+due.length+' عقد موقّع ينتهي خلال ٣٠ يومًا.');
 }else if(owner)notes.push('لم تُقرأ العقود ضمن هذا التقرير.');
 }
 if(owner&&o.mode==='schedule'){
 const sim=sheet('محاكاة غير معتمدة',['الموظف','بصمات قابلة للمحاكاة','الخصم المحسوب سابقًا','خصم افتراضي','فرق'],units);
 for(const x of chosen){
 const usable=x.rows.filter(r=>r.inTime&&r.policy&&!r.waived&&!r.missionStatus&&!byDay(r).length&&!r.policy.overnight&&!r.policy.flexMinutes&&!r.policy.secondStart);
 if(!usable.length)continue;
 const old=sum(usable,r=>r.deduction),after=sum(usable,r=>attendanceCalculation({...r.policy,start:o.start,grace:o.grace,lateMode:'minute',minuteRate:o.rate},r.calculationSalary??x.e.salary,r.inTime,'').deduction);
 sim.rows.push([x.e.name,usable.length,old,after,round(after-old)])
 }
 details.unshift(sim);notes.push('محاكاة بداية '+o.start+' وسماح '+o.grace+' دقيقة بسعر '+o.rate+' للدقيقة. استبعدت الإعفاءات والورديات المركبة والمرنة والليلية والأيام ذات الطلبات المعتمدة. لم تُعدّل أي لائحة.');
 }
 if(owner&&o.mode==='team'){
 const estimate=sum(chosen,x=>sum(x.late,r=>r.policy?.dayDivisor>0?(r.calculationSalary??x.e.salary)*r.lateMinutes/(r.policy.dayDivisor*o.hours*60):0));
 notes.push('قيمة وقت التأخير التقريبية '+fmt(estimate)+' '+units+' على أساس الأجر ÷ مقسوم أيام اللائحة ÷ '+o.hours+' ساعات ÷ ٦٠ × دقائق التأخير. ليست خصمًا. خصومات التأخير المسجلة بعد الإعفاء '+fmt(sum(chosen,x=>x.amount))+'.');
 }
 if(o.mode==='policy')notes.push('سياسة الشركة العامة من '+s.company.policy.start+' إلى '+s.company.policy.end+'، السماح '+s.company.policy.grace+' دقيقة، وأيام الإجازة '+s.company.policy.leaveDays+'. قد تختلف سياسة الموظف.');
 if(['staff','alert','warning','letter'].includes(o.mode)){
 if(!o.employee||chosen.length!==1)throw Error('EMPLOYEE');
 const x=chosen[0],name=x.e.name;
 if(o.mode==='letter'){if(!Number.isFinite(x.e.salary))throw Error('INPUT');notes.unshift('مسودة للمراجعة — تُفيد '+s.company.name+' بأن '+name+' مسجل بوظيفة '+x.e.title+'، والأجر المسجل بملفه '+fmt(x.e.salary)+' '+units+' في '+day+'. لا يعد هذا المستند اعتمادًا أو إثبات صرف.')}
 if(o.mode==='alert'||o.mode==='warning')notes.unshift(x.late.length?'مسودة '+modes[o.mode]+' — الأستاذ/ة '+name+'، تظهر سجلات الفترة '+from+' حتى '+day+' عدد '+x.late.length+' حالة تأخير. يرجى مراجعة التواريخ '+x.late.slice(0,10).map(x=>x.day).join('، ')+' وإبلاغ الإدارة بأي إذن أو تصحيح. لا يترتب على المسودة جزاء أو إرسال تلقائي.':'لا توجد حالات تأخير مسجلة تبرر إعداد التنبيه.');
 }
 report.notes=[...prompts,...notes];report.sections=[...details,monthly,branches];
 return {report,ids:chosen.map(x=>x.e.id),prompts}
}
export function financial(d:Data,o:Options){
 check(o);if(d.s.me.role!=='owner')throw Error('ACCESS');
 const eligible=o.ceiling?d.run.rows.filter(x=>Number(x.items.basic??x.line.base)<=o.ceiling):d.run.rows;
 const base=forecast(d,defaults),r=sheet('التوقعات ومحاكاة الرواتب',['الشهر','بدون تغيير','زيادة الأساسي','التعيينات','الإضافي المتوقع','بعد التعديل','الفارق','تجاوز الميزانية'],d.s.company.policy.currency);
 if(!base.count)throw Error('NO_ROWS');
 const schedule=forecast(d,{...defaults,hires:o.hires,salary:o.salary,ot:o.ot}).schedule;
 const raises=forecast({...d,run:{...d.run,rows:eligible}},{...defaults,raise:o.raise}).schedule;
 const adjusted=schedule.map((x,i)=>round(x.total+raises[i].increase));
 r.rows=schedule.map((x,i)=>[x.month,x.recurring,raises[i].increase,x.hires,x.overtime,adjusted[i],round(adjusted[i]-x.recurring),o.budget?Math.max(0,round(adjusted[i]-o.budget)):'—']);
 const annual=sum(adjusted,x=>x),diff=round(annual-sum(schedule,x=>x.recurring));
 r.summary=[{label:'نهاية الشهر الحالي تقديريًا',value:base.expected},{label:'تكلفة ١٢ شهرًا قادمة',value:annual},{label:'فرق السنة',value:diff}];
 const first=schedule.find((x,i)=>o.budget&&adjusted[i]>o.budget);
 const flags=audit(d);
 const prompts=flags.filter(x=>x.level<2).slice(0,6).map(x=>x.name+' — '+x.title+'، '+x.action);
 if(first)prompts.unshift('تجاوز متوقع للميزانية أول مرة في '+first.month+'.');
 const compare=sheet('مقارنة افتراضات السنة',['الافتراض','تكلفة السنة','فارق عن الثبات'],r.currency);
 const other=[sum(schedule,x=>x.recurring),round(sum(schedule,x=>x.recurring)+sum(raises,x=>x.increase)),sum(schedule,x=>x.total),annual];
 compare.rows=other.map((v,i)=>[['ثبات','الزيادات فقط','التعيينات وتغيير الإضافي','الجميع'][i],v,round(v-other[0])]);r.sections=[compare];
 const prev=d.past.find(x=>x.month===shift(d.month,-1));
 if(prev){
 const parts=sheet('تفسير تغير التكلفة عن الشهر السابق',['المكون','السابق','الحالي','التغير'],r.currency);
 const aggregate=(rows:Data['run']['rows'])=>{const basic=sum(rows,x=>x.line.base),ot=sum(rows,x=>x.line.overtime),bonus=sum(rows,x=>x.line.bonus),total=sum(rows,cost);return [basic,ot,bonus,round(total-basic-ot-bonus),total]};
 const a=aggregate(prev.rows),b=aggregate(d.run.rows);parts.rows=b.map((x,i)=>[['الأساسي','الإضافي','الحوافز','باقي عناصر التكلفة','الإجمالي'][i],a[i],x,round(x-a[i])]);r.sections.push(parts)
 }else prompts.push('لم تتوفر بيانات الشهر السابق المقفل لشرح الفارق.');
 r.notes=[...prompts,'المصدر محاكي التوقعات ومراجعة المسير. الشهر الجاري قد لا يكون مكتملًا. لا تُرحّل المحاكاة.','زيادة '+o.raise+'٪ '+(o.ceiling?'لمن لا يتجاوز أساسيه '+o.ceiling:'للمستمرين')+'، وتعيين '+o.hires+' × '+o.salary+' وتغير الإضافي '+o.ot+'٪. من الشهر المقبل مع افتراض تجديد العقود.','فارق السنة = إجمالي التكلفة المعدلة ناقص التكلفة دون تغيير. الافتراضات لا تشمل أعباء إضافية على الزيادات والتعيينات.',...(d.missing.length?['تعذر جلب '+d.missing.join('، ')+'، التوقع يستخدم التاريخ المتاح.']:[])];
 return {report:r,prompts,ids:[] as string[]}
}
