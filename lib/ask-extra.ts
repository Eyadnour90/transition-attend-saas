// «اسأل حضوري»: الحسابات الإضافية اللي الفهم المصري بيطلبها، والتعديل على نتيجة تقرير موجود
// (ترتيب، متوسط، فلتر). كل ده بيتحسب من نفس بيانات التقرير اللي المحرّك بيقراها، ومن غير ما يغيّر أي حاجة.
import type {Snapshot,RecordRow,RequestRow,Employee} from './types.ts';
import type {ReportBundle,ReportData} from './reports.ts';
import {answerAskQuestion,type AskAnswer} from './ask-hodoory-answer.ts';
import type {AskPlan} from './ask-hodoory-language.ts';
import type {EmployeeProfile} from './employee-files.ts';
import {normalizeArabic as n,askLocalDay} from './ask-hodoory-language.ts';
import {HELP_ITEMS,type HelpRole} from './help.ts';
import type {Post,Extra} from './ask-egyptian.ts';

const num=(x:number)=>x.toLocaleString('ar-EG',{maximumFractionDigits:2});
const money=(x:number,c:string)=>num(x)+' '+(c==='EGP'?'جنيه':c);
const dayOf=(d:string)=>new Date(d+'T12:00:00Z');
const addDays=(d:string,k:number)=>{const x=dayOf(d);x.setUTCDate(x.getUTCDate()+k);return x.toISOString().slice(0,10)};
const days=(from:string,to:string)=>{const out:string[]=[];for(let d=from;d<=to&&out.length<400;d=addDays(d,1))out.push(d);return out};
const minutes=(t?:string)=>{if(!t)return NaN;const [h,m]=t.split(':').map(Number);return h*60+m};
const list=(names:string[],max=8)=>names.length<=max?names.join('، '):names.slice(0,max).join('، ')+' و'+num(names.length-max)+' كمان';
const covers=(q:RequestRow,d:string)=>q.start<=d&&q.end>=d&&(!q.weekdays?.length||q.weekdays.includes(dayOf(d).getUTCDay()));
const KIND:Record<string,string>={leave:'إجازة',arrival:'إذن تأخير',departure:'إذن انصراف',remote:'شغل من البيت',correction:'تصحيح حضور',mission:'مأمورية',permission_cancel:'إلغاء إذن',permission_edit:'تعديل إذن'};
const STATUS:Record<string,string>={pending:'مستني موافقة',pending_branch:'مستني مدير الفرع',approved:'معتمد',rejected:'مرفوض',cancelled:'ملغي'};

// ───────────── تعديل نتيجة تقرير: ترتيب / متوسط / فلتر ─────────────
export function applyPost(a:AskAnswer,post:Post):AskAnswer{
 if(!a.ok)return a;const r=a.report,i=r.headers.indexOf(post.column);if(i<0)return a;
 const cur=r.currency,isMoney=/الصافي|الأساسي|خصومات|البونص|الأوفر|أقساط/.test(post.column),fmt=(v:number)=>isMoney?money(v,cur):num(v);
 const value=(row:(string|number)[])=>Number(row[i])||0;
 if(post.op==='rank'){
  const rows=[...r.rows].sort((x,y)=>post.dir==='desc'?value(y)-value(x):value(x)-value(y)).slice(0,post.top);
  const text=!rows.length?'مفيش بيانات في الفترة دي.':post.top===1?post.label+': '+rows[0][0]+' ('+fmt(value(rows[0]))+').':post.label+': '+rows.slice(0,5).map(x=>x[0]+' ('+fmt(value(x))+')').join('، ')+(rows.length>5?'، والباقي في الجدول.':'.');
  return {...a,text,report:{...r,title:r.title+' — '+post.label,rows,summary:[{label:post.label,value:rows[0]?String(rows[0][0]):'—'},...r.summary]}};
 }
 if(post.op==='names'){
  const want=post.names.map(x=>n(x)),rows=r.rows.filter(x=>want.includes(n(String(x[0]))));
  const per=post.names.map(name=>{const rs=rows.filter(x=>n(String(x[0]))===n(name));return {name,v:rs.reduce((a,x)=>a+value(x),0),found:rs.length>0}});
  const total=per.reduce((a,x)=>a+x.v,0);
  const text=(isMoney?'الإجمالي لـ'+post.label+': '+fmt(total)+' — ':post.column+': ')+per.map(x=>x.name+' '+(x.found?fmt(x.v):'مفيش')).join('، ')+'.';
  return {...a,text,report:{...r,title:r.title+' — '+post.label,rows,summary:[{label:'الإجمالي',value:total},...r.summary]}};
 }
 if(post.op==='avg'){
  const vals=r.rows.map(value),avg=vals.length?vals.reduce((x,y)=>x+y,0)/vals.length:0;
  return {...a,text:post.label+' هو '+fmt(Math.round(avg*100)/100)+' لكل موظف، محسوب على '+num(vals.length)+' موظف.'+(isMoney?' المبلغ محسوب من الكشف، ولا يعني إنه اتصرف بالفعل.':''),report:{...r,summary:[{label:post.label,value:Math.round(avg*100)/100},...r.summary]}};
 }
 if(post.op!=='filter')return a;
 const ok=(v:number)=>post.cmp==='gt'?v>post.value:post.cmp==='gte'?v>=post.value:post.cmp==='lt'?v<post.value:post.cmp==='lte'?v<=post.value:v===post.value;
 const rows=r.rows.filter(x=>ok(value(x)));
 const text=rows.length?'عددهم '+num(new Set(rows.map(x=>x[0])).size)+': '+list([...new Set(rows.map(x=>String(x[0])))])+'.':'مفيش حد ينطبق عليه الشرط ده في الفترة دي.';
 return {...a,text,report:{...r,title:r.title+' — '+post.label,rows,summary:[{label:'المطابقين',value:new Set(rows.map(x=>x[0])).size},...r.summary]}};
}

// ───────────── حسابات إضافية من بيانات الحضور والطلبات ─────────────
type Ctx={s:Snapshot;records:RecordRow[];requests:RequestRow[];employees:Employee[];today:string;plan:AskPlan;generatedAt:string};
function context(bundle:ReportBundle,plan:AskPlan,s:Snapshot):Ctx{
 const states=bundle.snapshots.map(x=>x.state);if(states.some(x=>x.company.id!==plan.tenantId||x.me.id!==plan.actorId))throw Error('FORBIDDEN');
 const last=states.at(-1)||s,seen=new Set<string>(),records:RecordRow[]=[],requests:RequestRow[]=[],rq=new Set<string>();
 for(const st of states){for(const r of st.records)if(!seen.has(r.id)){seen.add(r.id);records.push(r)}for(const q of st.requests)if(!rq.has(q.id)){rq.add(q.id);requests.push(q)}}
 const employees=last.employees.filter(e=>e.active&&!e.archivedAt&&(plan.branch==='all'||e.branchId===plan.branch)&&(plan.employee==='all'||e.id===plan.employee));
 return {s:last,records,requests,employees,today:askLocalDay(bundle.generatedAt,last.company.policy.timezone),plan,generatedAt:bundle.generatedAt};
}
const schedule=(c:Ctx,e:Employee)=>c.s.currentSchedules?.[e.id]||c.s.company.policy;
const holiday=(c:Ctx,d:string)=>c.s.holidays?.find(h=>h.day===d);
const workday=(c:Ctx,e:Employee,d:string)=>!holiday(c,d)&&(schedule(c,e).weekdays||[]).includes(dayOf(d).getUTCDay());
const onLeave=(c:Ctx,e:Employee,d:string)=>c.requests.find(q=>q.employeeId===e.id&&q.status==='approved'&&(q.kind==='leave'||q.kind==='mission')&&covers(q,d));
const branchName=(c:Ctx,e:Employee)=>c.s.branches.find(b=>b.id===e.branchId)?.name||'';
function answer(c:Ctx,title:string,headers:string[],rows:(string|number)[][],text:string,notes:string[]=[],summary:ReportData['summary']=[]):AskAnswer{
 const emp=c.plan.employee==='all'?'كل الموظفين':c.s.employees.find(e=>e.id===c.plan.employee)?.name||'',br=c.plan.branch==='all'?'كل الفروع':c.s.branches.find(b=>b.id===c.plan.branch)?.name||'';
 return {ok:true,text,generatedAt:c.generatedAt,scope:c.plan.from+' — '+c.plan.to+' | '+br+' | '+emp,plan:c.plan,report:{title,headers,rows,summary,notes,currency:c.s.company.policy.currency}};
}
// نفس طريقة السيستم: الغياب هو اليوم اللي اتسجل غياب (بيتعمل لوحده بعد ما اليوم يخلص)، والحضور هو اليوم اللي فيه بصمة حضور
function stats(c:Ctx,e:Employee,from:string,to:string){
 let present=0,absent=0,late=0,lateMin=0,leave=0;
 for(const r of c.records){if(r.employeeId!==e.id||r.day<from||r.day>to)continue;
  if(r.inTime){present++;if((r.lateMinutes||0)>0&&!r.waived){late++;lateMin+=r.lateMinutes}continue}
  if(onLeave(c,e,r.day)||r.missionStatus==='full'){leave++;continue}
  absent++}
 return {expected:present+absent,present,absent,late,lateMin,leave};
}
export function extraRange(extra:Extra,today:string,plan:AskPlan){
 if(extra.kind==='noPunch')return {from:today,to:today};
 if(extra.kind==='upcoming'){const from=addDays(today,1);return {from,to:addDays(from,extra.days-1)}}
 return {from:plan.from,to:plan.to};
}

export function extraAnswer(extra:Extra,bundle:ReportBundle,plan:AskPlan,s:Snapshot):AskAnswer{
 const c=context(bundle,plan,s),cur=c.s.company.policy.currency;
 if(extra.kind==='noPunch'){
  const d=c.today,h=holiday(c,d),groups:Record<string,string[]>={present:[],leave:[],absent:[],off:[],waiting:[]},rows:(string|number)[][]=[];
  const nowMin=minutes(new Date(bundle.generatedAt).toLocaleTimeString('en-GB',{timeZone:c.s.company.policy.timezone,hour:'2-digit',minute:'2-digit',hour12:false}));
  for(const e of c.employees){if(e.attendanceExempt)continue;const r=c.records.find(x=>x.employeeId===e.id&&x.day===d),sch=schedule(c,e);
   if(r?.inTime){groups.present.push(e.name);continue}
   if(!workday(c,e,d)){groups.off.push(e.name);continue}
   const lv=onLeave(c,e,d);if(lv||r?.missionStatus==='full'){groups.leave.push(e.name);rows.push([e.name,branchName(c,e),lv?.kind==='mission'||r?.missionStatus?'مأمورية معتمدة':'إجازة معتمدة',sch.start||'—']);continue}
   const remote=c.requests.find(q=>q.employeeId===e.id&&q.status==='approved'&&q.kind==='remote'&&covers(q,d));
   if(r&&!r.inTime){groups.absent.push(e.name);rows.push([e.name,branchName(c,e),'غياب مسجل',sch.start||'—']);continue}
   const late=Number.isFinite(nowMin)&&sch.start?nowMin-minutes(sch.start):NaN;
   groups.waiting.push(e.name);rows.push([e.name,branchName(c,e),remote?'شغل من البيت (معتمد) ولسه ماسجلش':'لسه ماسجلش حضور',sch.start?(sch.start+(late>0?' · فات '+num(late)+' دقيقة':' · لسه ميعاده ماجاش')):'—']);
  }
  const total=c.employees.filter(e=>!e.attendanceExempt).length;
  let text=h?'النهارده إجازة رسمية ('+h.name+'). ':'';
  text+=groups.waiting.length?'لسه '+num(groups.waiting.length)+' ماسجلوش حضور: '+list(groups.waiting)+'.':'كل اللي عليهم شغل النهارده سجلوا حضور.';
  if(groups.leave.length)text+=' في إجازة أو مأمورية: '+list(groups.leave)+'.';
  if(groups.absent.length)text+=' غياب مسجل: '+list(groups.absent)+'.';
  text+=' حضروا '+num(groups.present.length)+' من '+num(total)+'.';
  if(groups.off.length)text+=' مش عليهم شغل النهارده حسب مواعيدهم: '+num(groups.off.length)+'.';
  return answer(c,'مين لسه ماسجلش حضور النهارده',['الموظف','الفرع','الحالة','الميعاد'],rows,text,['«لسه ماسجلش» معناها مفيش بصمة حضور لحد وقت السؤال، ومش معناها غياب. الغياب بيتسجل بعد ما اليوم يخلص.','الموظفين المعفيين من الحضور مش محسوبين.'],[{label:'حضروا',value:groups.present.length},{label:'لسه ماسجلوش',value:groups.waiting.length},{label:'إجازة أو مأمورية',value:groups.leave.length},{label:'غياب مسجل',value:groups.absent.length}]);
 }
 if(extra.kind==='early'){
  const by=new Map<string,{name:string;branch:string;times:number;mins:number;last:string}>();
  for(const r of c.records){if(r.day<plan.from||r.day>plan.to||!r.inTime||!r.outTime)continue;const e=c.employees.find(x=>x.id===r.employeeId);if(!e)continue;
   const end=r.expectedOutTime||r.policy?.end;let m=r.earlyMinutes||0;if(!m&&end&&!r.policy?.overnight){const d=minutes(end)-minutes(r.outTime);if(d>0)m=d}
   if(!(m>0||r.early))continue;const x=by.get(e.id)||{name:e.name,branch:branchName(c,e),times:0,mins:0,last:''};x.times++;x.mins+=m;if(r.day>x.last)x.last=r.day;by.set(e.id,x)}
  const rows=[...by.values()].sort((a,b)=>b.times-a.times||b.mins-a.mins).map(x=>[x.name,x.branch,x.times,x.mins,x.last]);
  const text=rows.length?'مشيوا قبل ميعادهم '+num(rows.length)+' موظف: '+rows.slice(0,6).map(r=>r[0]+' ('+num(Number(r[2]))+' مرة، '+num(Number(r[3]))+' دقيقة)').join('، ')+'.':'مفيش حد مشي قبل ميعاده في الفترة دي.';
  return answer(c,'الانصراف قبل الميعاد',['الموظف','الفرع','عدد المرات','إجمالي الدقايق','آخر مرة'],rows,text,['محسوب من بصمة الانصراف مقارنة بميعاد نهاية اليوم المسجل مع كل يوم.','الأيام اللي فيها إذن انصراف معتمد ممكن تظهر هنا؛ راجع الأذونات قبل أي قرار.']);
 }
 if(extra.kind==='times'){
  const rows=c.records.filter(r=>r.day>=plan.from&&r.day<=plan.to&&c.employees.some(e=>e.id===r.employeeId)).sort((a,b)=>b.day.localeCompare(a.day)).map(r=>[c.s.employees.find(e=>e.id===r.employeeId)!.name,r.day,r.inTime||'—',r.outTime||'—',r.lateMinutes||0]);
  const one=rows.length===1?rows[0]:undefined;
  const text=!rows.length?'مفيش بصمات متسجلة في الفترة دي.':one?one[0]+' سجل حضور '+(one[2]==='—'?'—':'الساعة '+one[2])+(one[3]!=='—'?' وانصراف الساعة '+one[3]:' ولسه ماسجلش انصراف')+(Number(one[4])>0?'، ومتأخر '+num(Number(one[4]))+' دقيقة':'')+'.':'دي مواعيد الحضور والانصراف ('+num(rows.length)+' يوم).';
  return answer(c,'مواعيد الحضور والانصراف',['الموظف','اليوم','الحضور','الانصراف','دقايق التأخير'],rows,text);
 }
 if(extra.kind==='rate'||extra.kind==='perfect'||extra.kind==='discipline'){
  const all=c.employees.filter(e=>!e.attendanceExempt).map(e=>({e,...stats(c,e,plan.from,plan.to)}));
  if(extra.kind==='rate'){
   const exp=all.reduce((x,y)=>x+y.expected,0),pre=all.reduce((x,y)=>x+y.present,0),rate=exp?Math.round(pre/exp*1000)/10:0;
   const rows=all.map(x=>[x.e.name,branchName(c,x.e),x.present,x.expected,x.leave,x.expected?Math.round(x.present/x.expected*1000)/10+'%':'—']).sort((a,b)=>parseFloat(String(a[5]))-parseFloat(String(b[5])));
   return answer(c,'نسبة الحضور',['الموظف','الفرع','أيام الحضور','أيام الشغل','إجازات معتمدة','النسبة'],rows,exp?'نسبة الحضور '+num(rate)+'%: الموظفين حضروا '+num(pre)+' يوم من '+num(exp)+' يوم شغل (الباقي غياب مسجل).':'مفيش أيام حضور أو غياب متسجلة في الفترة دي.',['النسبة = أيام الحضور ÷ (أيام الحضور + أيام الغياب المسجلة). الغياب بيتسجل لوحده بعد ما يوم الشغل يخلص، والإجازات المعتمدة مش محسوبة غياب.'],[{label:'نسبة الحضور',value:rate+'%'},{label:'أيام الحضور',value:pre},{label:'أيام الشغل',value:exp}]);
  }
  if(extra.kind==='perfect'){
   const f=extra.focus,good=all.filter(x=>x.present>0&&(f==='absent'||x.late===0)&&(f==='late'||x.absent===0));
   const what=f==='late'?'ماتأخروش ولا مرة':f==='absent'?'ماغابوش ولا يوم':'ماغابوش ولا اتأخروا';
   return answer(c,'الموظفين اللي '+what,['الموظف','الفرع','أيام الحضور','أيام الغياب','مرات التأخير'],good.map(x=>[x.e.name,branchName(c,x.e),x.present,x.absent,x.late]),good.length?num(good.length)+' موظف '+what+': '+list(good.map(x=>x.e.name))+'.':'مفيش حد '+what+' في الفترة دي.',['محسوب من بصمات الحضور وأيام الشغل حسب مواعيد كل موظف. التأخير اللي اتلغى خصمه مش محسوب.']);
  }
  const sorted=[...all].filter(x=>x.expected>0).sort((a,b)=>(a.absent-b.absent)||(a.lateMin-b.lateMin)||(a.late-b.late));if(extra.dir==='worst')sorted.reverse();
  const top=sorted.slice(0,extra.top&&extra.top>1?extra.top:10);
  return answer(c,extra.dir==='best'?'أكتر الموظفين التزامًا':'أقل الموظفين التزامًا',['الموظف','الفرع','أيام الحضور','أيام الغياب','مرات التأخير','دقايق التأخير'],top.map(x=>[x.e.name,branchName(c,x.e),x.present,x.absent,x.late,x.lateMin]),top.length?(extra.dir==='best'?'أكتر الموظفين التزامًا: ':'أقل الموظفين التزامًا: ')+top.slice(0,5).map(x=>x.e.name+' ('+num(x.absent)+' غياب، '+num(x.lateMin)+' دقيقة تأخير)').join('، ')+'.':'مفيش بيانات حضور كفاية في الفترة دي.',['الترتيب بأيام الغياب الأول، وبعدها دقايق التأخير.']);
 }
 if(extra.kind==='upcoming'){
  const {from,to}=extraRange(extra,c.today,plan);
  const rows=c.requests.filter(q=>(q.kind==='leave'||q.kind==='mission'||q.kind==='remote')&&['approved','pending','pending_branch'].includes(q.status)&&q.start<=to&&q.end>=from&&c.employees.some(e=>e.id===q.employeeId)).sort((a,b)=>a.start.localeCompare(b.start)).map(q=>[c.s.employees.find(e=>e.id===q.employeeId)!.name,KIND[q.kind]||q.kind,q.start,q.end,STATUS[q.status]||q.status]);
  const ok=rows.filter(r=>r[4]==='معتمد'),wait=rows.filter(r=>r[4]!=='معتمد');
  const text=(rows.length?(ok.length?'في إجازة '+extra.label+': '+list(ok.map(r=>String(r[0])))+'.':'مفيش إجازات معتمدة '+extra.label+'.')+(wait.length?' وفي '+num(wait.length)+' طلب لسه مستني موافقة: '+list(wait.map(r=>String(r[0])))+'.':''):'مفيش إجازات ولا طلبات '+extra.label+'.');
  return answer(c,'الإجازات '+extra.label+' ('+from+(to!==from?' — '+to:'')+')',['الموظف','النوع','من','إلى','الحالة'],rows,text);
 }
 throw Error('EXTRA');
}

// الطلبات المستنية موافقة (كل الأنواع) من بيانات الشركة الحالية
export function pendingAnswer(s:Snapshot,plan:AskPlan,generatedAt:string):AskAnswer{
 const c={s,records:[],requests:s.requests,employees:s.employees,today:askLocalDay(generatedAt,s.company.policy.timezone),plan,generatedAt} as Ctx;
 const reqs=s.requests.filter(q=>q.status==='pending'||q.status==='pending_branch');
 const loans=(s.loans||[]).filter(l=>l.status==='pending');
 const rows:(string|number)[][]=reqs.sort((a,b)=>a.start.localeCompare(b.start)).map(q=>[s.employees.find(e=>e.id===q.employeeId)?.name||'—',KIND[q.kind]||q.kind,q.start,q.end,STATUS[q.status]||q.status,q.reason||'']);
 for(const l of loans)rows.push([s.employees.find(e=>e.id===l.employeeId)?.name||'—','سلفة',String(l.requestedAt||'').slice(0,10),'',STATUS.pending,money(l.amount,l.currency||s.company.policy.currency)]);
 const by=new Map<string,number>();for(const r of rows)by.set(String(r[1]),(by.get(String(r[1]))||0)+1);
 const text=rows.length?'عندك '+num(rows.length)+' طلب مستني رد: '+[...by].map(([k,v])=>num(v)+' '+k).join('، ')+'. تقدر توافق أو ترفض من صفحة «الطلبات».':'مفيش طلبات مستنية موافقة دلوقتي.';
 return answer(c,'الطلبات المستنية موافقة',['الموظف','النوع','من','إلى','الحالة','السبب أو المبلغ'],rows,text);
}

// ───────────── من ملفات الموظفين (تاريخ التعيين، الميلاد، العقود، التأمينات) ─────────────
export function profilesAnswer(topic:'hire'|'birthday'|'contract'|'insurance'|'probation',s:Snapshot,profiles:Record<string,EmployeeProfile>,plan:AskPlan,generatedAt:string,created:Record<string,string>={}):AskAnswer{
 const today=askLocalDay(generatedAt,s.company.policy.timezone),c={s,records:[],requests:[],employees:s.employees,today,plan,generatedAt} as Ctx;
 const es=s.employees.filter(e=>e.active&&!e.archivedAt),br=(e:Employee)=>s.branches.find(b=>b.id===e.branchId)?.name||'';
 const missing=es.filter(e=>!profiles[e.id]).length,note=missing?['مقدرتش أقرا ملفات '+num(missing)+' موظف.']:[];
 if(topic==='hire'){
  const rows=es.map(e=>({e,d:profiles[e.id]?.hireDate||created[e.id]?.slice(0,10)||''})).filter(x=>x.d).sort((a,b)=>b.d.localeCompare(a.d)).slice(0,15).map(x=>[x.e.name,br(x.e),x.e.title,x.d,profiles[x.e.id]?.hireDate?'تاريخ التعيين':'تاريخ الإضافة على حضوري']);
  return answer(c,'آخر الموظفين اللي اتعينوا',['الموظف','الفرع','الوظيفة','التاريخ','المصدر'],rows,rows.length?'آخر واحد اتعين: '+rows[0][0]+' ('+rows[0][3]+').'+(rows.length>1?' وقبله: '+list(rows.slice(1,5).map(r=>r[0]+' ('+r[3]+')')):''):'تاريخ التعيين مش متسجل في ملفات الموظفين. تقدر تضيفه من ملف كل موظف.',note);
 }
 if(topic==='birthday'){
  const m=today.slice(5,7),next=String(Number(m)%12+1).padStart(2,'0');
  const rows=es.filter(e=>profiles[e.id]?.birthDate).map(e=>({e,b:profiles[e.id]!.birthDate!})).filter(x=>[m,next].includes(x.b.slice(5,7))).sort((a,b)=>a.b.slice(5).localeCompare(b.b.slice(5))).map(x=>[x.e.name,br(x.e),x.b.slice(5),x.b.slice(5,7)===m?'الشهر ده':'الشهر الجاي']);
  const have=es.filter(e=>profiles[e.id]?.birthDate).length;
  return answer(c,'أعياد الميلاد',['الموظف','الفرع','اليوم (شهر-يوم)','امتى'],rows,!have?'تاريخ الميلاد مش متسجل لأي موظف. تقدر تضيفه من ملف الموظف.':rows.length?'أعياد الميلاد الشهر ده والجاي: '+list(rows.map(r=>r[0]+' ('+r[2]+')'))+'.':'مفيش أعياد ميلاد الشهر ده ولا الجاي.',[...note,'محسوب على '+num(have)+' موظف متسجل تاريخ ميلادهم.']);
 }
 if(topic==='contract'||topic==='probation'){
  const field=topic==='contract'?'contractEnd':'probationEnd',limit=addDays(today,60);
  const rows=es.filter(e=>profiles[e.id]?.[field]).map(e=>({e,d:profiles[e.id]![field]!})).filter(x=>x.d<=limit).sort((a,b)=>a.d.localeCompare(b.d)).map(x=>[x.e.name,br(x.e),x.d,x.d<today?'خلص':x.d<=addDays(today,30)?'خلال 30 يوم':'خلال 60 يوم']);
  const what=topic==='contract'?'العقود':'فترات الاختبار';
  return answer(c,what+' اللي خلصت أو هتخلص خلال 60 يوم',['الموظف','الفرع','تاريخ النهاية','الحالة'],rows,rows.length?what+' اللي محتاجة متابعة: '+list(rows.map(r=>r[0]+' ('+r[2]+')'))+'.':'مفيش '+what+' هتخلص خلال 60 يوم'+(es.some(e=>profiles[e.id]?.[field])?'.':'، ومفيش تواريخ نهاية متسجلة أصلًا في ملفات الموظفين.'),note);
 }
 const rows=es.map(e=>{const p=profiles[e.id]||{};return [e.name,br(e),p.socialInsuranceStatus||(p.insuranceNumber?'متسجل':'مش متسجل'),p.insuranceNumber?'موجود':'—',p.medicalInsuranceStatus||'—']});
 const no=rows.filter(r=>r[2]==='مش متسجل'||/غير|لا |مش/.test(String(r[2])));
 return answer(c,'التأمينات',['الموظف','الفرع','التأمينات الاجتماعية','الرقم التأميني','التأمين الطبي'],rows,no.length?num(no.length)+' موظف مش متسجل لهم تأمينات اجتماعية في ملفاتهم: '+list(no.map(r=>String(r[0])))+'.':'كل الموظفين متسجل لهم بيانات تأمينات اجتماعية.',[...note,'محسوب من بيانات ملف كل موظف في حضوري، مش من منظومة التأمينات.']);
}

// ───────────── إزاي أعمل (من صفحة المساعدة) ─────────────
export function howtoAnswer(query:string,role:HelpRole){
 const words=n(query).split(' ').filter(w=>w.length>2&&!['ازاي','ازاى','كيف','اعمل','عايز','اعرف','طريقه','خطوات','اقدر'].includes(w));
 const stem=(w:string)=>w.replace(/^(?:ال|و|ف|ب|ل)/,'').replace(/(?:ات|ين|ه|ها|هم)$/,'');
 const scored=HELP_ITEMS.filter(x=>x.who.includes(role)).map(x=>{const hay=n(x.q[0]+' '+(x.tags||'')+' '+x.a[0]);let score=0;for(const w of words){if(hay.includes(w))score+=2;else if(stem(w).length>2&&hay.includes(stem(w)))score+=1}if(n(x.q[0]).split(' ').some(t=>words.includes(t)))score+=1;return {x,score}}).filter(x=>x.score>=2).sort((a,b)=>b.score-a.score);
 if(!scored.length)return 'مالقتش شرح جاهز للسؤال ده. افتح «المساعدة» من القايمة الجانبية، أو اسأل الدعم من زرار الدعم، وهيردوا عليك.';
 const best=scored[0].x;let text=best.q[0]+'\n'+best.a[0];
 if(scored[1]&&scored[1].score>=scored[0].score-1)text+='\n\nوكمان: '+scored[1].x.q[0]+'\n'+scored[1].x.a[0];
 return text+'\n\nلو محتاج تفاصيل أكتر، افتح «المساعدة» من القايمة الجانبية.';
}

// ───────────── أسئلة القانون: إجابة عامة وآمنة + سياسة الشركة ─────────────
export function lawAnswer(topic:string){
 const base='مش بقدر أدّي رأي قانوني ملزم. ده كلام عام عن قانون العمل المصري (14 لسنة 2025)، وراجع محامي قبل أي قرار.';
 const t:Record<string,string>={
  late:'القانون بيسيب تفاصيل جزاء التأخير للائحة الجزاءات المعتمدة في المنشأة، ولازم تكون اللايحة معلنة للموظفين والجزاء يتناسب مع المخالفة. حضوري بيطبق على التأخير سياسة الحضور اللي إنت محددها في الإعدادات (فترة السماح وطريقة الخصم)، وتقدر تشوف شرحها تحت.',
  absence:'الغياب من غير إذن بيتعامل معاه حسب لائحة الجزاءات في المنشأة، والقانون بيحدد حالات الغياب الطويل اللي ممكن توصل لإنهاء الخدمة بشروط وإجراءات (زي الإنذار الكتابي قبلها). ماتاخدش قرار فصل من غير ما ترجع لمحامي.',
  deduction:'الخصم من الأجر كجزاء لازم يكون منصوص عليه في لائحة الجزاءات المعتمدة، وله حد أقصى في الشهر، ولازم الموظف يتبلّغ بالمخالفة ويقدر يرد عليها. حضوري بيحسب الخصومات حسب السياسة اللي إنت حاططها، ومش بيقرر إذا كانت قانونية.',
  leave:'الإجازة السنوية والمرضية والعارضة لها حد أدنى بالقانون. حضوري بيحسب الأرصدة حسب إعدادات الإجازات اللي إنت محددها؛ اتأكد إنها مش أقل من اللي القانون بيديه.',
  warning:'الإنذار والجزاءات لازم تمشي حسب لائحة الجزاءات المعتمدة، ويتسجل التحقيق مع الموظف قبل الجزاء في الحالات اللي القانون بيطلب فيها كده.',
  termination:'إنهاء الخدمة له شروط وإجراءات ومستحقات في القانون. تقدر تحسب المستحقات التقديرية من «حاسبة نهاية الخدمة» في حضوري، لكن القرار نفسه محتاج محامي.',
  general:'اسألني عن موضوع محدد (التأخير، الغياب، الخصم، الإجازات، الإنذار، نهاية الخدمة) وأقولك اللي حضوري بيعمله فيه حسب إعداداتك.'};
 return (t[topic]||t.general)+'\n\n'+base;
}

export const ADVICE:Record<'late'|'absence',string[]>={
 late:['اقتراحات (القرار ليك): ابدأ بكلام ودي مع اللي اتكرر تأخيرهم واسمع السبب (مواصلات، ظروف).','لو التأخير متكرر من غير سبب، تقدر تكتب له تنبيه أو إنذار من «اسأل حضوري»: اكتب «اكتب إنذار لـ…» واسم الموظف.','راجع فترة السماح وطريقة خصم التأخير في الإعدادات، واتأكد إن الموظفين عارفينها.'],
 absence:['اقتراحات (القرار ليك): اتكلم مع اللي غيابهم كتير وشوف لو في ظرف يستاهل إجازة أو إذن.','الغياب من غير إذن بيتعامل معاه حسب لائحة الجزاءات؛ سجّل الإنذارات من ملف الموظف.','لو حد غيابه متكرر، راجع رصيد إجازاته يمكن محتاج يطلب إجازة بدل الغياب.']};


// ───────────── المقارنة ─────────────
export type Side={label:string;values:Record<string,number>;count:number};
const ATT_KEYS:[string,string][]=[['present','أيام الحضور'],['absent','أيام الغياب المسجلة'],['late','مرات التأخير'],['lateMin','دقايق التأخير'],['early','مرات الانصراف بدري'],['leave','أيام إجازة/مأمورية'],['rate','نسبة الحضور %']];
const PAY_KEYS:[string,string][]=[['net','صافي المرتبات'],['base','الأساسي'],['deduction','الخصومات'],['loans','أقساط السلف'],['bonus','البونص'],['ot','الأوفر تايم']];
export function compareSide(family:'attendance'|'payroll',bundle:ReportBundle,plan:AskPlan,s:Snapshot,label:string):Side{
 if(family==='payroll'){const a=answerAskQuestion(bundle,plan);if(!a.ok)return {label,values:{},count:0};const sum=(c:number)=>Math.round(a.report.rows.reduce((x,r)=>x+(Number(r[c])||0),0)*100)/100;return {label,count:new Set(a.report.rows.map(r=>String(r[0]))).size,values:{base:sum(3),deduction:sum(4),loans:sum(5),bonus:sum(6),ot:sum(7),net:sum(8)}}}
 const c=context(bundle,plan,s);const v={present:0,absent:0,late:0,lateMin:0,early:0,leave:0,rate:0};
 for(const e of c.employees){if(e.attendanceExempt)continue;const x=stats(c,e,plan.from,plan.to);v.present+=x.present;v.absent+=x.absent;v.late+=x.late;v.lateMin+=x.lateMin;v.leave+=x.leave;
  for(const r of c.records)if(r.employeeId===e.id&&r.day>=plan.from&&r.day<=plan.to&&r.inTime&&r.outTime&&((r.earlyMinutes||0)>0||r.early))v.early++}
 v.rate=v.present+v.absent?Math.round(v.present/(v.present+v.absent)*1000)/10:NaN;
 return {label,values:v,count:c.employees.filter(e=>!e.attendanceExempt).length};
}
export function compareAnswer(family:'attendance'|'payroll',sides:Side[],plan:AskPlan,s:Snapshot,generatedAt:string):AskAnswer{
 const c={s,records:[],requests:[],employees:s.employees,today:askLocalDay(generatedAt,s.company.policy.timezone),plan,generatedAt} as Ctx;
 const keys=family==='payroll'?PAY_KEYS:ATT_KEYS,cur=s.company.policy.currency,[A,B]=sides;
 const cell=(v:number|undefined)=>v===undefined||Number.isNaN(v)?'—':v;
 const rows=keys.map(([k,label])=>{const a=A.values[k],b=B.values[k];return [label,cell(a??0),cell(b??0),Number.isNaN(a)||Number.isNaN(b)?'—':Math.round(((b??0)-(a??0))*100)/100]});
 rows.unshift(['عدد الموظفين',A.count,B.count,B.count-A.count]);
 const f=(v:number,k:string)=>family==='payroll'?money(v,cur):k==='rate'?num(v)+'%':num(v);
 const say=(k:string,word:string,lower=false)=>{const a=A.values[k]??0,b=B.values[k]??0;if(Number.isNaN(a)||Number.isNaN(b)){const none=[A,B].filter(x=>Number.isNaN(x.values[k])).map(x=>x.label);return word+': مفيش أيام حضور أو غياب متسجلة لـ'+none.join(' و')}if(a===b)return word+' متساوي ('+f(a,k)+')';const more=a>b?A:B,less=a>b?B:A;return word+': '+more.label+' '+f(Math.max(a,b),k)+' و'+less.label+' '+f(Math.min(a,b),k)+(lower?'':'')};
 const text=family==='payroll'?say('net','صافي المرتبات')+'. '+say('deduction','الخصومات')+'.':say('late','التأخير (مرات)')+'. '+say('absent','الغياب')+'. '+say('rate','نسبة الحضور')+'.';
 return answer(c,'مقارنة: '+A.label+' و'+B.label,['المؤشر',A.label,B.label,'الفرق (التاني − الأول)'],rows,text,['المقارنة بالأرقام المسجلة في كل نطاق، من غير تعديل لاختلاف عدد الموظفين أو عدد الأيام.',...(family==='attendance'?['الغياب = أيام الغياب المسجلة (بتتسجل بعد ما اليوم يخلص). النسبة = حضور ÷ (حضور + غياب).']:['المبالغ محسوبة من الكشف، ومش معناها إنها اتصرفت.'])]);
}

// ───────────── الحضور والتأخير والغياب لكل موظف (وممكن المرتبات معاهم) ─────────────
export function summaryAnswer(kind:'attSummary'|'teamSummary',bundle:ReportBundle,plan:AskPlan,s:Snapshot):AskAnswer{
 const c=context(bundle,plan,s),cur=c.s.company.policy.currency;
 const pay=new Map<string,(string|number)[]>();
 if(kind==='teamSummary'){const a=answerAskQuestion(bundle,{...plan,kind:'payroll',metric:'net',status:'all'});if(a.ok)for(const r of a.report.rows)pay.set(String(r[0]),r)}
 const rows=c.employees.filter(e=>!e.attendanceExempt||kind==='teamSummary').map(e=>{const x=stats(c,e,plan.from,plan.to);const early=c.records.filter(r=>r.employeeId===e.id&&r.day>=plan.from&&r.day<=plan.to&&r.inTime&&r.outTime&&((r.earlyMinutes||0)>0||r.early)).length;const base=[e.name,branchName(c,e),x.present,x.absent,x.late,x.lateMin,early,x.leave];
  if(kind==='teamSummary'){const p=pay.get(e.name);base.push(p?Number(p[4])+Number(p[5]):0,p?Number(p[8]):0)}return base});
 rows.sort((a,b)=>Number(b[3])-Number(a[3])||Number(b[5])-Number(a[5]));
 const tot=(i:number)=>rows.reduce((x,r)=>x+(Number(r[i])||0),0);
 const worstAbs=rows.filter(r=>Number(r[3])>0).slice(0,3).map(r=>r[0]+' ('+num(Number(r[3]))+')'),worstLate=[...rows].sort((a,b)=>Number(b[5])-Number(a[5])).filter(r=>Number(r[5])>0).slice(0,3).map(r=>r[0]+' ('+num(Number(r[5]))+' دقيقة)');
 let text='الإجمالي: '+num(tot(2))+' يوم حضور، '+num(tot(3))+' يوم غياب، '+num(tot(4))+' مرة تأخير ('+num(tot(5))+' دقيقة)، و'+num(tot(6))+' مرة انصراف بدري.';
 if(worstAbs.length)text+=' أكتر غياب: '+worstAbs.join('، ')+'.';if(worstLate.length)text+=' أكتر تأخير: '+worstLate.join('، ')+'.';
 if(kind==='teamSummary')text+=' صافي المرتبات '+money(tot(9),cur)+'، والخصومات والأقساط '+money(tot(8),cur)+'.';
 const headers=['الموظف','الفرع','أيام الحضور','أيام الغياب','مرات التأخير','دقايق التأخير','انصراف بدري','إجازة/مأمورية',...(kind==='teamSummary'?['الخصومات والأقساط','صافي المرتب']:[])];
 return answer(c,kind==='teamSummary'?'الحضور والمرتبات لكل موظف':'الحضور والتأخير والغياب لكل موظف',headers,rows,text,['الغياب = أيام الغياب المسجلة. التأخير اللي اتلغى خصمه مش محسوب.',...(kind==='teamSummary'?['المرتبات من كشف الشهر، ومش معناها إنها اتصرفت.']:[])],[{label:'أيام الغياب',value:tot(3)},{label:'مرات التأخير',value:tot(4)},{label:'دقايق التأخير',value:tot(5)}]);
}
