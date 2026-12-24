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

// ───────────── «ليه» بالأرقام ─────────────
// بيقارن الفترة المطلوبة باللي قبلها ويفصّل الفرق: مين، وأنهي بند، وأنهي فرع، وأنهي يوم، ولو حاجة في اللايحة اتغيّرت.
type Range={from:string;to:string};
// العدّ بالمصري: مرة واحدة، مرتين، ٣ مرات، ١١ مرة
const cnt=(v:number,unit:'مرة'|'يوم'|'موظف'|'شهر')=>{const r=Math.round(v);const f={مرة:['مرة واحدة','مرتين','مرات','مرة'],يوم:['يوم واحد','يومين','أيام','يوم'],موظف:['موظف واحد','موظفين اتنين','موظفين','موظف'],شهر:['شهر','شهرين','شهور','شهر']}[unit];return r===1?f[0]:r===2?f[1]:r>=3&&r<=10?num(r)+' '+f[2]:num(r)+' '+f[3]};
const AR_WD=['الأحد','الاتنين','التلات','الأربع','الخميس','الجمعة','السبت'];
const monthStart=(d:string)=>d.slice(0,8)+'01';
const monthEnd=(d:string)=>{const x=dayOf(monthStart(d));x.setUTCMonth(x.getUTCMonth()+1);x.setUTCDate(0);return x.toISOString().slice(0,10)};
const between=(a:string,b:string)=>Math.round((dayOf(b).getTime()-dayOf(a).getTime())/864e5);
const short=(d:string)=>Number(d.slice(8))+'/'+Number(d.slice(5,7));
const signed=(v:number,f:(x:number)=>string)=>(v>0?'+':v<0?'−':'')+f(Math.abs(v));
const PAY_FAM=['payroll','deduction','ot','bonus'];
const companyWorkday=(s:Snapshot,d:string)=>!s.holidays?.some(h=>h.day===d)&&(s.company.policy.weekdays||[]).includes(dayOf(d).getUTCDay());
export function whyRanges(family:string,target:Range,ref:Range|undefined,s:Snapshot,generatedAt:string):{target:Range;ref:Range;note:string}{
 const today=askLocalDay(generatedAt,s.company.policy.timezone);
 if(PAY_FAM.includes(family)){const t={from:monthStart(target.from),to:monthEnd(target.from)};if(ref)return {target:t,ref:{from:monthStart(ref.from),to:monthEnd(ref.from)},note:''};const p=addDays(t.from,-1);return {target:t,ref:{from:monthStart(p),to:monthEnd(p)},note:''}}
 const t={from:target.from,to:target.to<today?target.to:today};let r:Range,note='';
 if(t.to<t.from)t.to=t.from;
 const whole=t.from===monthStart(t.from)&&(target.to>=monthEnd(t.from)||target.to>=today);
 const partial=t.to<monthEnd(t.from);
 if(ref){r={...ref};if(whole&&partial&&ref.from===monthStart(ref.from)&&ref.to>=monthEnd(ref.from)){const span=between(t.from,t.to);const end=addDays(ref.from,span);r.to=end<monthEnd(ref.from)?end:monthEnd(ref.from);note='المقارنة بنفس عدد الأيام: من '+short(t.from)+' لـ'+short(t.to)+' قصاد من '+short(r.from)+' لـ'+short(r.to)+'.'}}
 else if(whole){const p=monthStart(addDays(t.from,-1)),span=between(t.from,t.to),end=addDays(p,span);r={from:p,to:end<monthEnd(p)?end:monthEnd(p)};if(partial)note='الشهر لسه ماخلصش، فالمقارنة بنفس عدد الأيام: من '+short(t.from)+' لـ'+short(t.to)+' قصاد من '+short(r.from)+' لـ'+short(r.to)+'.'}
 else if(t.from===t.to){let d=addDays(t.from,-1);for(let i=0;i<7&&!companyWorkday(s,d);i++)d=addDays(d,-1);r={from:d,to:d};note='المقارنة بآخر يوم شغل قبله ('+short(d)+').'}
 else{const span=between(t.from,t.to)+1;r={from:addDays(t.from,-span),to:addDays(t.from,-1)}}
 return {target:t,ref:r,note};
}
type PayVals={base:number;deduction:number;loans:number;bonus:number;ot:number;net:number};
type AttVals={present:number;absent:number;late:number;lateMin:number;early:number;leave:number;branch:string;wdLate:number[];lateDays:{day:string;min:number}[];absentDays:string[];deducted:{day:string;amount:number;late:number;absent:boolean;reason:string}[]};
export type WhySide={label:string;from:string;to:string;pay:Record<string,PayVals>;att:Record<string,AttVals>;starts:Record<string,number>;graces:Record<string,number>;dayLate:Record<string,number>};
export function whySide(family:string,bundle:ReportBundle,plan:AskPlan,s:Snapshot,label:string):WhySide{
 const out:WhySide={label,from:plan.from,to:plan.to,pay:{},att:{},starts:{},graces:{},dayLate:{}};
 if(PAY_FAM.includes(family)){const a=answerAskQuestion(bundle,{...plan,kind:'payroll',metric:'net',payComponent:'net',status:'all'});if(a.ok)for(const r of a.report.rows){const k=String(r[0]);const v=out.pay[k]||(out.pay[k]={base:0,deduction:0,loans:0,bonus:0,ot:0,net:0});v.base+=Number(r[3])||0;v.deduction+=Number(r[4])||0;v.loans+=Number(r[5])||0;v.bonus+=Number(r[6])||0;v.ot+=Number(r[7])||0;v.net+=Number(r[8])||0}
  if(family!=='deduction')return out}
 const c=context(bundle,plan,s);
 for(const e of c.employees){if(e.attendanceExempt)continue;const x=stats(c,e,plan.from,plan.to);const v:AttVals={...x,early:0,branch:branchName(c,e),wdLate:[0,0,0,0,0,0,0],lateDays:[],absentDays:[],deducted:[]};
  for(const r of c.records){if(r.employeeId!==e.id||r.day<plan.from||r.day>plan.to)continue;
   if(r.inTime&&r.outTime&&((r.earlyMinutes||0)>0||r.early))v.early++;
   if(r.inTime&&(r.lateMinutes||0)>0&&!r.waived){v.wdLate[dayOf(r.day).getUTCDay()]++;v.lateDays.push({day:r.day,min:r.lateMinutes});out.dayLate[r.day]=(out.dayLate[r.day]||0)+1}
   if(!r.inTime&&!onLeave(c,e,r.day)&&r.missionStatus!=='full')v.absentDays.push(r.day);
   if((r.deduction||0)>0)v.deducted.push({day:r.day,amount:r.deduction,late:r.inTime?r.lateMinutes||0:0,absent:!r.inTime,reason:r.reason||''});
   if(r.policy?.start)out.starts[r.policy.start]=(out.starts[r.policy.start]||0)+1;
   if(Number.isFinite(r.policy?.grace))out.graces[String(r.policy.grace)]=(out.graces[String(r.policy.grace)]||0)+1;
  }
  out.att[e.name]=v}
 return out;
}
const MONTH_AR=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
export function rangeLabel(from:string,to:string){const mo=MONTH_AR[Number(from.slice(5,7))-1];if(from===to)return short(from);if(from===monthStart(from)&&to===monthEnd(from))return mo;if(from.slice(0,7)===to.slice(0,7)&&from===monthStart(from))return mo+' (لحد '+short(to)+')';return 'من '+short(from)+' لـ'+short(to)}
const modeOf=(m:Record<string,number>)=>Object.entries(m).sort((a,b)=>b[1]-a[1])[0]?.[0];
const VERB_UP:Record<string,[string,string]>={payroll:['زاد','قلّ'],deduction:['زادت','قلّت'],ot:['زاد','قلّ'],bonus:['زاد','قلّ'],late:['زاد','قلّ'],absence:['زاد','قلّ'],attendance:['زاد','قلّ']};
export function whyAnswer(family:string,A:WhySide,B:WhySide,dir:'up'|'down'|undefined,plan:AskPlan,s:Snapshot,generatedAt:string,note=''):AskAnswer{
 const c={s,records:[],requests:[],employees:s.employees,today:askLocalDay(generatedAt,s.company.policy.timezone),plan:{...plan,from:B.from,to:B.to},generatedAt} as Ctx;
 const cur=s.company.policy.currency,m=(v:number)=>money(Math.round(v*100)/100,cur),[UPW,DOWNW]=VERB_UP[family];
 const contra=(d:number)=>dir&&d!==0&&(dir==='up')!==(d>0)?'بالعكس، ':'';
 const top=(arr:[string,number][],f:(x:number)=>string,k=3)=>arr.filter(x=>x[1]!==0).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,k).map(([n0,v])=>n0+' '+signed(v,f)).join('، ');
 const notes=[note,'«قبل» = '+A.label+' ('+A.from+' — '+A.to+')، و«دلوقتي» = '+B.label+' ('+B.from+' — '+B.to+').'].filter(Boolean);
 if(PAY_FAM.includes(family)){
  const key=({payroll:'net',deduction:'deduction',ot:'ot',bonus:'bonus'} as Record<string,keyof PayVals>)[family];
  const names=[...new Set([...Object.keys(A.pay),...Object.keys(B.pay)])];
  const z:PayVals={base:0,deduction:0,loans:0,bonus:0,ot:0,net:0};
  const tot=(side:WhySide,k:keyof PayVals)=>Object.values(side.pay).reduce((x,v)=>x+v[k],0);
  const ta=tot(A,key),tb=tot(B,key),d=Math.round((tb-ta)*100)/100;
  const word={net:'صافي المرتبات',deduction:'الخصومات',ot:'الأوفر تايم',bonus:'البونص'}[key as 'net'];
  if(family==='payroll'){
   const hires=names.filter(x=>!A.pay[x]&&B.pay[x]),gone=names.filter(x=>A.pay[x]&&!B.pay[x]),both=names.filter(x=>A.pay[x]&&B.pay[x]);
   const comp=(k:keyof PayVals,sign:number)=>both.map(x=>[x,sign*(B.pay[x][k]-A.pay[x][k])] as [string,number]);
   const parts:[string,number,string][]=[];
   const add=(label:string,arr:[string,number][])=>{const v=Math.round(arr.reduce((x,y)=>x+y[1],0)*100)/100;if(v)parts.push([label,v,top(arr,m)])};
   if(hires.length)parts.push(['اتضاف للكشف '+cnt(hires.length,'موظف')+' (جداد غالبًا)',Math.round(hires.reduce((x,h)=>x+B.pay[h].net,0)*100)/100,list(hires,4)]);
   if(gone.length)parts.push(['مابقوش في الكشف '+cnt(gone.length,'موظف'),-Math.round(gone.reduce((x,h)=>x+A.pay[h].net,0)*100)/100,list(gone,4)]);
   add('المرتبات الأساسية اتغيّرت (زيادات أو تعديل)',comp('base',1));
   add('الخصومات اتغيّرت',comp('deduction',-1));
   add('أقساط السلف اتغيّرت',comp('loans',-1));
   add('البونص اتغيّر',comp('bonus',1));
   add('الأوفر تايم اتغيّر',comp('ot',1));
   parts.sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
   let text=d===0?'صافي المرتبات ماتغيّرش: '+m(tb)+' في الفترتين.':contra(d)+'صافي المرتبات '+(d>0?UPW:DOWNW)+' '+m(Math.abs(d))+' (من '+m(ta)+' لـ'+m(tb)+').';
   if(parts.length)text+=' السبب: '+parts.map(([l,v,who])=>l+' ('+signed(v,m)+' على الصافي'+(who?': '+who:'')+')').join('، ')+'.';
   else if(d===0)text+=' ولا بند اتغيّر عند أي موظف.';
   const rows=names.map(x=>{const a=A.pay[x]||z,b=B.pay[x]||z,dd=Math.round((b.net-a.net)*100)/100;const why=!A.pay[x]?'جديد في الكشف':!B.pay[x]?'مش في الكشف':(([['الأساسي',b.base-a.base],['الخصومات',-(b.deduction-a.deduction)],['أقساط السلف',-(b.loans-a.loans)],['البونص',b.bonus-a.bonus],['الأوفر تايم',b.ot-a.ot]] as [string,number][]).filter(y=>y[1]).sort((p,q)=>Math.abs(q[1])-Math.abs(p[1])).map(([l,v])=>l+' '+signed(v,m))[0]||'—');return [x,a.net,b.net,dd,why]}).filter(r=>r[3]!==0).sort((p,q)=>Math.abs(Number(q[3]))-Math.abs(Number(p[3])));
   return answer(c,'ليه صافي المرتبات اتغيّر',['الموظف','الصافي قبل','الصافي دلوقتي','الفرق','أكبر سبب'],rows,text,[...notes,'كل بند محسوب من كشف الشهرين، والخصومات والسلف بتقلّل الصافي. المبالغ مستحقة ومش معناها إنها اتصرفت.'],[{label:'الصافي قبل',value:Math.round(ta*100)/100},{label:'الصافي دلوقتي',value:Math.round(tb*100)/100},{label:'الفرق',value:d}]);
  }
  const per=names.map(x=>[x,(B.pay[x]?.[key]||0)-(A.pay[x]?.[key]||0)] as [string,number]);
  let text=d===0?'مفيش تغيير في '+word+': '+m(tb)+'.':contra(d)+word+' '+(d>0?UPW:DOWNW)+' '+m(Math.abs(d))+' (من '+m(ta)+' لـ'+m(tb)+').';
  const who=top(per,m,4);if(who)text+=' أغلب التغيير عند: '+who+'.';
  const rows:(string|number)[][]=per.filter(x=>x[1]!==0||(B.pay[x[0]]?.[key]||0)>0).map(([x,v])=>[x,A.pay[x]?.[key]||0,B.pay[x]?.[key]||0,Math.round(v*100)/100]).sort((p,q)=>Math.abs(Number(q[3]))-Math.abs(Number(p[3])));
  // الخصومات: إيه اللي في السجل ورا الخصم (تأخير، غياب) يوم بيوم
  if(family==='deduction'){
   const only=plan.employee!=='all'?s.employees.find(e=>e.id===plan.employee)?.name:undefined;
   const att=only?B.att[only]:undefined;
   if(only&&att){
    const ded=B.pay[only]?.deduction||0;
    text=(ded?'اتخصم من '+only+' '+m(ded)+' في '+B.label+'.':'مفيش خصومات على '+only+' في '+B.label+'.'); if(A.pay[only])text=text.replace(/\.$/,' (قبلها '+m(A.pay[only].deduction)+' في '+A.label+').');
    const why:string[]=[];if(att.late)why.push('تأخير '+cnt(att.late,'مرة')+' ('+num(att.lateMin)+' دقيقة)');if(att.absent)why.push('غياب مسجل '+cnt(att.absent,'يوم'));if(att.early)why.push('انصراف بدري '+cnt(att.early,'مرة'));
    text+=why.length?' اللي في السجل في '+B.label+': '+why.join('، ')+'.':' مفيش تأخير ولا غياب في السجل في '+B.label+'.';
    const recSum=Math.round(att.deducted.reduce((x,r)=>x+r.amount,0)*100)/100;
    if(att.deducted.length)text+=' الأيام اللي اتخصم فيها: '+att.deducted.slice(0,6).map(r=>short(r.day)+' ('+(r.absent?'غياب':'تأخير '+num(r.late)+' دقيقة')+': '+m(r.amount)+')').join('، ')+(att.deducted.length>6?' و'+num(att.deducted.length-6)+' كمان':'')+'.';
    if(ded&&Math.abs(ded-recSum)>=1)text+=' وفي '+m(Math.round((ded-recSum)*100)/100)+' خصم مش مربوط بيوم حضور (جزاء أو خصم يدوي).';
    const drows:(string|number)[][]=att.deducted.map(r=>[short(r.day)+' '+AR_WD[dayOf(r.day).getUTCDay()],r.absent?'غياب':'تأخير',r.late,r.amount,r.reason||'—']);
    if(!drows.length)for(const l of att.lateDays)drows.push([short(l.day)+' '+AR_WD[dayOf(l.day).getUTCDay()],'تأخير',l.min,0,'من غير خصم مسجل على اليوم']);
    for(const a0 of (drows.length?[]:att.absentDays))drows.push([short(a0)+' '+AR_WD[dayOf(a0).getUTCDay()],'غياب',0,0,'من غير خصم مسجل على اليوم']);
    return answer(c,'ليه اتخصم من '+only,['اليوم','السبب','دقايق التأخير','الخصم','ملاحظة'],drows,text,[...notes.slice(0,1),'الخصم بيتحسب حسب لايحة الشركة في الإعدادات (التأخير وفترة السماح والغياب).'],[{label:'الخصومات',value:ded},{label:'مرات التأخير',value:att.late},{label:'أيام الغياب',value:att.absent}]);
   }
   const lateTot=Object.values(B.att).reduce((x,v)=>x+v.late,0),absTot=Object.values(B.att).reduce((x,v)=>x+v.absent,0);
   if(lateTot||absTot)text+=' وفي السجل في '+B.label+': تأخير '+cnt(lateTot,'مرة')+' وغياب مسجل '+cnt(absTot,'يوم')+'.';
  }
  return answer(c,'ليه '+word+' اتغيّر',['الموظف',word+' قبل',word+' دلوقتي','الفرق'],rows,text,notes,[{label:word+' قبل',value:Math.round(ta*100)/100},{label:word+' دلوقتي',value:Math.round(tb*100)/100},{label:'الفرق',value:d}]);
 }
 // الحضور: التأخير والغياب
 const keys:('late'|'absent')[]=family==='late'?['late']:family==='absence'?['absent']:['late','absent'];
 const names=[...new Set([...Object.keys(A.att),...Object.keys(B.att)])];
 const tot=(side:WhySide,k:keyof AttVals)=>Object.values(side.att).reduce((x,v)=>x+(Number(v[k])||0),0);
 const parts:string[]=[];const rows:(string|number)[][]=[];
 for(const k of keys){
  const w=k==='late'?'التأخير':'الغياب',u:'مرة'|'يوم'=k==='late'?'مرة':'يوم',ta=tot(A,k),tb=tot(B,k),d=tb-ta;
  let line=d===0?w+' زي ما هو: '+cnt(tb,u)+'.':contra(d)+w+' '+(d>0?UPW:DOWNW)+' من '+cnt(ta,u)+' لـ'+cnt(tb,u)+' ('+signed(d,num)+').';
  if(k==='late'){const ma=tot(A,'lateMin'),mb=tot(B,'lateMin');if(ma||mb)line+=' ودقايقه من '+num(ma)+' لـ'+num(mb)+' دقيقة.'}
  const per=names.map(x=>[x,(B.att[x]?.[k]||0)-(A.att[x]?.[k]||0)] as [string,number]);
  const same=per.filter(p=>d!==0&&Math.sign(p[1])===Math.sign(d));
  if(d!==0&&same.length)line+=' أغلب الفرق من: '+top(same,num,4)+'.';
  const br=new Map<string,number>();for(const x of names){const b=B.att[x]?.branch||A.att[x]?.branch||'';br.set(b,(br.get(b)||0)+((B.att[x]?.[k]||0)-(A.att[x]?.[k]||0)))}
  if(br.size>1&&d!==0){const bl=[...br].filter(x=>x[0]&&x[1]).sort((p,q)=>Math.abs(q[1])-Math.abs(p[1])).map(([b,v])=>b+' '+signed(v,num));if(bl.length)line+=' حسب الفرع: '+bl.join('، ')+'.'}
  if(k==='late'&&tb>=3){const wd=[0,0,0,0,0,0,0];for(const v of Object.values(B.att))v.wdLate.forEach((n0,i)=>wd[i]+=n0);const mx=Math.max(...wd);if(mx>=2&&mx/tb>=0.35)line+=' أكتر يوم بيحصل فيه: '+AR_WD[wd.indexOf(mx)]+' ('+cnt(mx,'مرة')+').';
   const spike=Object.entries(B.dayLate).sort((p,q)=>q[1]-p[1])[0];if(spike&&spike[1]>=3&&spike[1]/tb>=0.4)line+=' يوم '+short(spike[0])+' لوحده فيه تأخير '+cnt(spike[1],'مرة')+'، يمكن كان في ظرف عام (مواصلات، جو).'}
  parts.push(line);
  for(const [x,v] of per){const a=A.att[x]?.[k]||0,b=B.att[x]?.[k]||0;if(!a&&!b)continue;rows.push([x,B.att[x]?.branch||A.att[x]?.branch||'',w,a,b,v])}
 }
 const sa=modeOf(A.starts),sb=modeOf(B.starts),ga=modeOf(A.graces),gb=modeOf(B.graces);
 if(sa&&sb&&sa!==sb)parts.push('ميعاد الحضور اتغيّر من '+sa+' لـ'+sb+'، وده ممكن يكون السبب.');
 if(ga!==undefined&&gb!==undefined&&ga!==gb)parts.push('فترة السماح اتغيّرت من '+num(Number(ga))+' لـ'+num(Number(gb))+' دقيقة.');
 const fresh=names.filter(x=>B.att[x]&&(B.att[x].present+B.att[x].absent)>0&&(!A.att[x]||(A.att[x].present+A.att[x].absent)===0));
 if(fresh.length&&keys.some(k=>fresh.some(x=>(B.att[x]?.[k]||0)>0)))parts.push('في '+cnt(fresh.length,'موظف')+' ماكانش ليهم حضور في الفترة اللي قبلها (جداد غالبًا): '+list(fresh,4)+'.');
 rows.sort((p,q)=>Math.abs(Number(q[5]))-Math.abs(Number(p[5])));
 const word=family==='late'?'التأخير':family==='absence'?'الغياب':'التأخير والغياب';
 return answer(c,'ليه '+word+' اتغيّر',['الموظف','الفرع','البند','قبل','دلوقتي','الفرق'],rows,parts.join(' '),[...notes,'الغياب = أيام الغياب المسجلة. التأخير اللي اتلغى خصمه مش محسوب.','عشان تحليل أعمق على 3 شهور اكتب «تحليل الحضور».'],keys.map(k=>({label:(k==='late'?'التأخير':'الغياب')+' دلوقتي',value:tot(B,k)})));
}

// ───────────── التوقعات ─────────────
export function forecastRange(topic:string,today:string,plan:AskPlan):Range{
 if(topic==='payroll')return {from:plan.from,to:plan.to};
 if(topic==='late'||topic==='absence')return {from:monthStart(today),to:today};
 if(topic==='leave')return {from:addDays(today,-90),to:today};
 return {from:addDays(today,-56),to:addDays(today,-1)};
}
const workdaysIn=(s:Snapshot,from:string,to:string)=>from>to?0:days(from,to).filter(d=>companyWorkday(s,d)).length;
export function forecastAnswer(f:{topic:string;weekday?:number},bundle:ReportBundle,plan:AskPlan,s:Snapshot):AskAnswer{
 const c=context(bundle,plan,s),cur=c.s.company.policy.currency,m=(v:number)=>money(Math.round(v),cur),today=c.today;
 const ms=monthStart(today),me=monthEnd(today),yday=addDays(today,-1);
 const done=workdaysIn(c.s,ms,yday),left=workdaysIn(c.s,today,me),k=done?(done+left)/done:1;
 const est='توقع تقريبي بيفترض إن المعدل يفضل زي ما هو. مش حكم على حد.';
 if(f.topic==='payroll'){
  const a=answerAskQuestion(bundle,{...plan,kind:'payroll',metric:'net',payComponent:'net',status:'all'});if(!a.ok)return a;
  const sum=(i:number)=>a.report.rows.reduce((x,r)=>x+(Number(r[i])||0),0);
  const base=sum(3),ded=sum(4),loans=sum(5),bonus=sum(6),ot=sum(7),net=sum(8);
  const pd=ded*k,po=ot*k,pn=base-pd-loans+bonus+po;const people=new Set(a.report.rows.map(r=>String(r[0]))).size;
  const text=!left?'الشهر خلص: الصافي '+m(net)+' لـ'+cnt(people,'موظف')+'.':
   'لو فضل معدل الخصومات والأوفر تايم زي ما هو، هتدفع حوالي '+m(pn)+' صافي آخر الشهر لـ'+cnt(people,'موظف')+' (الكشف لحد النهارده '+m(net)+'). عدّى '+cnt(done,'يوم')+' شغل وفاضل '+cnt(left,'يوم')+'.'+(Math.abs(pn-net)>=1?' الفرق جاي من '+(Math.abs(pd-ded)>=Math.abs(po-ot)?'الخصومات المتوقعة':'الأوفر تايم المتوقع')+'.':' الخصومات والأوفر تايم لحد دلوقتي مش هيغيّروا الرقم كتير.');
  const rows=[['الأساسي',base,base],['الخصومات',ded,Math.round(pd)],['أقساط السلف',loans,loans],['البونص',bonus,bonus],['الأوفر تايم',ot,Math.round(po)],['الصافي',net,Math.round(pn)]];
  return answer(c,'المرتبات آخر الشهر (توقع)',['البند','لحد النهارده','المتوقع آخر الشهر'],rows,text,[est,'الأساسي والسلف والبونص ثابتين، والخصومات والأوفر تايم بنفس معدل أيام الشغل اللي عدّت. التعيينات الجديدة مش محسوبة.'],[{label:'الصافي المتوقع',value:Math.round(pn)},{label:'أيام الشغل الفاضلة',value:left}]);
 }
 if(f.topic==='late'||f.topic==='absence'){
  const key=f.topic==='late'?'late':'absent',w=f.topic==='late'?'التأخير':'الغياب',w2=f.topic==='late'?'تأخير':'غياب',u:'مرة'|'يوم'=f.topic==='late'?'مرة':'يوم';
  const rows=c.employees.filter(e=>!e.attendanceExempt).map(e=>{const x=stats(c,e,ms,yday);return [e.name,branchName(c,e),x[key],Math.round(x[key]*k)]}).filter(r=>Number(r[2])>0).sort((p,q)=>Number(q[2])-Number(p[2]));
  const tot=rows.reduce((x,r)=>x+Number(r[2]),0),proj=Math.round(tot*k);
  let text=!done?'الشهر لسه في أوله، ومفيش أيام شغل عدّت نحسب منها.':'لحد امبارح: '+w2+' '+cnt(tot,u)+' في '+cnt(done,'يوم')+' شغل. لو فضل المعدل ده، '+w+' هيوصل لحوالي '+cnt(proj,u)+' آخر الشهر (فاضل '+cnt(left,'يوم')+' شغل).';
  if(rows.length)text+=' أكتر ناس: '+rows.slice(0,3).map(r=>r[0]+' (متوقع '+num(Number(r[3]))+')').join('، ')+'.';
  return answer(c,w+' آخر الشهر (توقع)',['الموظف','الفرع','لحد امبارح','المتوقع آخر الشهر'],rows,text,[est,'الغياب = أيام الغياب المسجلة (بتتسجل بعد ما اليوم يخلص).'],[{label:'لحد امبارح',value:tot},{label:'المتوقع آخر الشهر',value:proj}]);
 }
 if(f.topic==='leave'){
  const from=addDays(today,-90);
  const rows=c.employees.map(e=>{
   const bal=c.s.leaveBalances?.[e.id]?.annual?.available??e.leaveBalance;
   let used=0;for(const q of c.requests){if(q.employeeId!==e.id||q.kind!=='leave'||q.status!=='approved'||q.leaveType&&q.leaveType!=='annual'||q.end<from||q.start>today)continue;const span=between(q.start,q.end)+1,inside=between(q.start<from?from:q.start,q.end>today?today:q.end)+1;used+=span>0?q.days*inside/span:0}
   used=Math.round(used*10)/10;const rate=Math.round(used/3*10)/10,left0=Number(bal);const months=!Number.isFinite(left0)?NaN:left0<=0?0:rate>0?Math.round(left0/rate*10)/10:Infinity;
   return {e,bal:left0,used,rate,months}}).filter(x=>Number.isFinite(x.bal));
  const isSoon=(x:{months:number;bal:number})=>x.months<=2||x.bal<=2;
  const mk=(x:{months:number})=>Number.isFinite(x.months)?x.months:1e9;
  rows.sort((p,q)=>(isSoon(p)?0:1)-(isSoon(q)?0:1)||mk(p)-mk(q)||p.bal-q.bal);
  const soon=rows.filter(isSoon);
  const when=(x:typeof rows[number])=>x.bal<=0?'خلص':x.months===Infinity?'مش هيخلص بالمعدل ده':x.months<1?'خلال أقل من شهر':'بعد حوالي '+cnt(x.months,'شهر');
  const text=!rows.length?'مفيش أرصدة إجازات مسجلة للموظفين.':soon.length?'اللي رصيدهم خلص أو قرّب يخلص: '+soon.slice(0,6).map(x=>x.e.name+' ('+cnt(x.bal,'يوم')+'، '+when(x)+')').join('، ')+'.':'مفيش حد رصيده قرّب يخلص. أقل رصيد عند '+rows[0].e.name+' ('+cnt(rows[0].bal,'يوم')+').';
  return answer(c,'رصيد الإجازات هيخلص امتى (توقع)',['الموظف','الرصيد المتاح (يوم)','استهلاكه آخر 3 شهور','المعدل في الشهر','هيخلص'],rows.map(x=>[x.e.name,x.bal,x.used,x.rate,when(x)]),text,[est,'الرصيد = الإجازة السنوية المتاحة دلوقتي، والمعدل من الإجازات السنوية المعتمدة آخر 90 يوم.'],[{label:'رصيدهم قرّب يخلص',value:soon.length}]);
 }
 // تكرار حسب يوم الأسبوع (آخر 8 أسابيع): عادة، أو توقع بكرة
 const from=addDays(today,-56);
 const per=c.employees.filter(e=>!e.attendanceExempt).map(e=>{const n0=[0,0,0,0,0,0,0],late=[0,0,0,0,0,0,0],abs=[0,0,0,0,0,0,0];for(const r of c.records){if(r.employeeId!==e.id||r.day<from||r.day>yday)continue;const wd=dayOf(r.day).getUTCDay();if(r.inTime){n0[wd]++;if((r.lateMinutes||0)>0&&!r.waived)late[wd]++}else if(!onLeave(c,e,r.day)&&r.missionStatus!=='full'){n0[wd]++;abs[wd]++}}return {e,n:n0,late,abs}});
 const habit=(x:typeof per[number],wd:number,kind:'late'|'abs')=>x[kind][wd]>=2&&x[kind][wd]/Math.max(1,x.n[wd])>=0.5;
 if(f.topic==='tomorrow'){
  const tm=addDays(today,1),wd=dayOf(tm).getUTCDay(),h=holiday(c,tm);
  if(h||!companyWorkday(c.s,tm))return answer(c,'بكرة (توقع)',['الموظف','الفرع','ملاحظة'],[],'بكرة '+AR_WD[wd]+' '+(h?'إجازة رسمية ('+h.name+')':'مش يوم شغل')+'، فمفيش توقع تأخير.',[est]);
  const rows:(string|number)[][]=[];const lt:string[]=[],ab:string[]=[],lv:string[]=[];
  for(const x of per){const leave=onLeave(c,x.e,tm);if(leave){lv.push(x.e.name);rows.push([x.e.name,branchName(c,x.e),'إجازة/مأمورية معتمدة','—']);continue}
   if(habit(x,wd,'late')){lt.push(x.e.name+' ('+num(x.late[wd])+' من '+num(x.n[wd])+')');rows.push([x.e.name,branchName(c,x.e),'متوقع يتأخر',num(x.late[wd])+' من '+num(x.n[wd])+' '+AR_WD[wd]])}
   if(habit(x,wd,'abs')){ab.push(x.e.name+' ('+num(x.abs[wd])+' من '+num(x.n[wd])+')');rows.push([x.e.name,branchName(c,x.e),'متوقع يغيب',num(x.abs[wd])+' من '+num(x.n[wd])+' '+AR_WD[wd]])}}
  let text='بكرة '+AR_WD[wd]+' '+short(tm)+'. ';
  text+=lt.length?'متوقع يتأخروا (بيتأخروا غالبًا يوم '+AR_WD[wd]+' في آخر 8 أسابيع): '+lt.join('، ')+'. ':'مفيش حد بيتأخر بانتظام يوم '+AR_WD[wd]+'. ';
  if(ab.length)text+='ومتوقع يغيبوا: '+ab.join('، ')+'. ';if(lv.length)text+='في إجازة أو مأمورية بكرة: '+list(lv)+'.';
  return answer(c,'مين متوقع يتأخر أو يغيب بكرة',['الموظف','الفرع','التوقع','التكرار'],rows,text.trim(),[est,'التوقع من تكرار نفس يوم الأسبوع في آخر 8 أسابيع (مرتين على الأقل ونص المرات أو أكتر).']);
 }
 const wdTot=[0,1,2,3,4,5,6].map(i=>({i,late:per.reduce((x,p)=>x+p.late[i],0),abs:per.reduce((x,p)=>x+p.abs[i],0),n:per.reduce((x,p)=>x+p.n[i],0)}));
 const want=f.weekday;const rows:(string|number)[][]=[];const hab:string[]=[];
 for(const x of per)for(const i of want===undefined?[0,1,2,3,4,5,6]:[want]){for(const kind of ['late','abs'] as const)if(habit(x,i,kind)){rows.push([x.e.name,branchName(c,x.e),AR_WD[i],kind==='late'?'تأخير':'غياب',x[kind][i],x.n[i],Math.round(x[kind][i]/Math.max(1,x.n[i])*100)+'%']);hab.push(x.e.name+' ('+(kind==='late'?'تأخير':'غياب')+' غالبًا يوم '+AR_WD[i]+': '+num(x[kind][i])+' من '+num(x.n[i])+')')}}
 const work=wdTot.filter(d=>d.n>0),peak=[...work].sort((a,b)=>b.late-a.late)[0];
 let text='';
 if(want!==undefined)text=hab.length?hab.join('، ')+'.':'مفيش حد بيتأخر أو بيغيب بانتظام يوم '+AR_WD[want]+' في آخر 8 أسابيع.';
 else{text=peak&&peak.late?'التأخير بيكتر يوم '+AR_WD[peak.i]+' ('+cnt(peak.late,'مرة')+' في آخر 8 أسابيع). ':'مفيش تأخير متكرر في آخر 8 أسابيع. ';if(hab.length)text+='اللي عندهم عادة: '+hab.slice(0,6).join('، ')+'.'}
 for(const d of work)if(want===undefined)rows.push(['كل الموظفين','',AR_WD[d.i],'تأخير + غياب',d.late+d.abs,d.n,Math.round((d.late+d.abs)/Math.max(1,d.n)*100)+'%']);
 return answer(c,'التأخير والغياب حسب يوم الأسبوع',['الموظف','الفرع','اليوم','النوع','عدد المرات','من كام يوم','النسبة'],rows,text.trim(),[est,'آخر 8 أسابيع. «عادة» = مرتين على الأقل ونص المرات أو أكتر في نفس اليوم.']);
}
