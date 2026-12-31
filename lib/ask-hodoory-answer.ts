import type{Snapshot}from'./types.ts';
import{answerCapability}from'./ask-hodoory-capabilities-answer.ts';
import{explainPayrollChange}from'./ask-hodoory-payroll.ts';
import{round}from'./domain.ts';
import{companyReader}from'./staff-access.ts';
import{buildReport,reportPayroll,monthRange,reportStatus,reportRecordStatus,type ReportData,type ReportBundle,type ReportFilters}from'./reports.ts';
import{buildSelectedReport,previousReportMonth,reportReadRange,type SelectedReportFilters}from'./report-composites.ts';
import{askLocalDay,normalizeArabic,type AskPlan,type AskChoice}from'./ask-hodoory-language.ts';
export type AskAnswer={ok:true;text:string;report:ReportData;generatedAt:string;scope:string;plan:AskPlan}|{ok:false;message:string;choices:AskChoice[]};
export function askReadRange(plan:AskPlan){return plan.comparison?reportReadRange({...plan,kind:'executive'}):{from:plan.from,to:plan.to}}
const total=(rows:(string|number)[][],column:number)=>round(rows.reduce((n,row)=>n+Number(row[column]),0));
function table(title:string,headers:string[],rows:(string|number)[][],currency:string,notes:string[]=[],sections?:ReportData[]):ReportData{return{title,headers,rows,currency,notes,sections,summary:[]}}
export function answerAskQuestion(bundle:ReportBundle,plan:AskPlan):AskAnswer{
 const states=bundle.snapshots.map(x=>x.state),state=bundle.snapshots.find(x=>x.month===plan.from.slice(0,7))?.state;
 if(!state||state.company.id!==plan.tenantId||states.some(s=>s.company.id!==plan.tenantId||s.me.id!==plan.actorId||!companyReader(s)))throw Error('FORBIDDEN');
 if(plan.branch!=='all'&&!state.branches.some(b=>b.id===plan.branch)||plan.employee!=='all'&&!state.employees.some(e=>e.id===plan.employee))return{ok:false,message:'تغيرت بيانات الموظف أو الفرع. حدّث الصفحة واختره مجددًا.',choices:[]};
 if(plan.resolvedEmployeeName&&normalizeArabic(state.employees.find(e=>e.id===plan.employee)!.name)!==normalizeArabic(plan.resolvedEmployeeName)||plan.resolvedBranchName&&normalizeArabic(state.branches.find(b=>b.id===plan.branch)!.name)!==normalizeArabic(plan.resolvedBranchName))return{ok:false,message:'تغير اسم الموظف أو الفرع منذ اختيار السؤال. حدّث الصفحة وحدده مجددًا.',choices:[]};
 const es=state.employees.filter(e=>(plan.branch==='all'||e.branchId===plan.branch)&&(plan.employee==='all'||e.id===plan.employee)),ids=new Set(es.map(e=>e.id)),emap=new Map(es.map(e=>[e.id,e])),bmap=new Map(state.branches.map(b=>[b.id,b.name]));
 if(plan.employee!=='all'&&!ids.has(plan.employee))return{ok:false,message:'الموظف ليس في الفرع المحدد حاليًا. حدّد الموظف أو الفرع.',choices:[]};
 const employeeName=plan.employee==='all'?'كل الموظفين':emap.get(plan.employee)!.name,branchName=plan.branch==='all'?'كل الفروع':bmap.get(plan.branch)!;
 const currency=state.company.policy.currency,num=(n:number)=>n.toLocaleString('ar-EG',{maximumFractionDigits:2});
 const scope=plan.from+' — '+plan.to+' | '+branchName+' | '+employeeName;
 const filters:ReportFilters={kind:plan.kind==='headcount'?'attendance':plan.kind==='employee'||plan.kind==='executive'?'payroll':plan.kind,from:plan.from,to:plan.to,branch:plan.branch,employee:plan.employee,status:plan.status};
 let data:ReportData,text='';
 if(plan.capability){const result=answerCapability(bundle,plan);if('clarification'in result)return{ok:false,message:result.clarification,choices:[]};data=result.report;text=result.text;}else if(plan.explainPayroll){const explanation=explainPayrollChange(bundle,plan);data=explanation.report;text=explanation.text;}else if(plan.kind==='employee'||plan.kind==='executive'||plan.comparison){
  const kind=plan.comparison?'executive':plan.kind;
  data=buildSelectedReport(bundle,{...plan,kind}as SelectedReportFilters,'ar');
  if(plan.kind!=='executive'&&plan.kind!=='employee'){
   const labels=plan.kind==='late'?['الموظفون المتأخرون','مرات التأخير','دقائق التأخير']:plan.kind==='attendance'?[plan.status==='absent'?'أيام الغياب المسجلة دون الإجازات':'أيام الحضور المسجلة']:plan.kind==='payroll'?[{net:'الصافي',base:'الأساسي',deduction:'خصومات دون السلف',bonus:'البونص',overtime:'الأوفر تايم',due:'أقساط السلف'}[plan.metric as'net']||'الصافي']:plan.kind==='leave'?['طلبات الإجازات']:plan.kind==='permissions'?['طلبات الأذونات']:plan.metric==='paid'?['المسدد من أقساط الشهر']:['أقساط السلف'];
   data={...data,title:'مقارنة '+(plan.kind==='late'?'التأخير':plan.kind==='attendance'?'الحضور والغياب':plan.kind==='payroll'?'الرواتب':plan.kind==='leave'?'الإجازات':plan.kind==='permissions'?'الأذونات':'السلف'),rows:data.rows.filter(r=>labels.some(label=>String(r[0]).startsWith(label)))};
   if(plan.kind==='payroll'&&plan.metric==='deduction'){
    const all=buildSelectedReport(bundle,{...plan,kind:'executive'}as SelectedReportFilters,'ar');const rows=all.rows.filter(r=>String(r[0]).startsWith('خصومات دون السلف')||String(r[0]).startsWith('أقساط السلف ('));const current=total(rows,1),previous=total(rows,2);data.rows=[['الخصومات والأقساط ('+currency+')',current,previous,round(current-previous),previous?String(round((current-previous)/Math.abs(previous)*100))+'%':current?'لا أساس سابق للمقارنة':'—']];
   }
   if((plan.kind==='leave'||plan.kind==='permissions')&&plan.status!=='all')data.rows=data.rows.filter(r=>normalizeArabic(String(r[0])).includes(plan.status==='approved'?'المعتمده':'المعلقه'));
   const today=askLocalDay(bundle.generatedAt,state.company.policy.timezone),month=plan.from.slice(0,7),prior=previousReportMonth(month),priorRange=monthRange(prior),operational=plan.kind==='late'||plan.kind==='attendance'||plan.kind==='leave'||plan.kind==='permissions',end=operational&&month===today.slice(0,7)?today:plan.to,priorEnd=operational&&month===today.slice(0,7)?prior+'-'+String(Math.min(Number(today.slice(8)),Number(priorRange.to.slice(8)))).padStart(2,'0'):priorRange.to;
   const sourceFilters={...filters,kind:plan.kind as ReportFilters['kind'],status:plan.kind==='attendance'&&plan.status==='present'?'all':plan.status};const source=(from:string,to:string,title:string)=>{const d=buildReport(bundle,{...sourceFilters,from,to},'ar');return{...d,title,rows:plan.kind==='attendance'&&plan.status==='present'?d.rows.filter(r=>r[3]!=='—'):d.rows}};
   data.sections=[source(plan.from,end,'تفاصيل الشهر المختار'),source(priorRange.from,priorEnd,'تفاصيل الشهر السابق')];data.summary=data.rows.length===1?[{label:'الشهر المختار',value:Number(data.rows[0][1])},{label:'الشهر السابق',value:Number(data.rows[0][2])},{label:'الفرق',value:Number(data.rows[0][3])}]:[];

  }
  text=plan.kind==='employee'?'هذا التقرير الشامل للموظف '+employeeName+'، ويضم أقسامه وفق الفترة المختارة.':'هذه مقارنة الأرقام المحفوظة للشهر المختار بالشهر السابق. الفترة التشغيلية وحالة الرواتب موضحتان في التقرير.';
 }else if(plan.kind==='headcount'){
  buildReport(bundle,filters,'ar');
  const selected=es.filter(e=>plan.activity==='all'||(plan.activity==='active'?e.active:!e.active));
  data=table('عدد الموظفين الحالي',[ 'الموظف','الوظيفة','الفرع الحالي','الحالة الحالية'],selected.map(e=>[e.name,e.title,bmap.get(e.branchId)||'—',e.active?'نشط':'غير نشط']),currency,['هذا عدد حالي وقت قراءة البيانات، وليس عدد تعيينات أو رصيد موظفين تاريخيًا.']);
  data.summary=[{label:'الموظفون المطابقون',value:selected.length},{label:'النشطون',value:selected.filter(e=>e.active).length},{label:'غير النشطين',value:selected.filter(e=>!e.active).length}];text='عدد الموظفين المطابقين حاليًا هو '+num(selected.length)+' موظفًا.';
 }else if(plan.kind==='late'||plan.kind==='attendance'){
  const underlying=buildReport(bundle,{...filters,status:'all'},'ar'),requests=[...new Map(states.flatMap(s=>s.requests).map(r=>[r.id,r])).values()];
  const raw=[...new Map(states.flatMap(s=>s.records).map(r=>[r.id,r])).values()].filter(r=>ids.has(r.employeeId)&&r.day>=plan.from&&r.day<=plan.to).sort((a,b)=>a.day.localeCompare(b.day)||a.employeeId.localeCompare(b.employeeId));
  const records=raw.filter(r=>plan.kind==='late'?reportRecordStatus(r,requests)==='late':plan.status==='absent'?reportRecordStatus(r,requests)==='absent':plan.status==='open'?!!r.inTime&&!r.outTime:!!r.inTime);
  const groups=new Map<string,{id:string;name:string;branch:string;events:number;minutes:number;deduction:number}>();
  for(const r of records){const e=emap.get(r.employeeId)!,g=groups.get(e.id)||{id:e.id,name:e.name,branch:bmap.get(e.branchId)||'—',events:0,minutes:0,deduction:0};g.events++;g.minutes+=r.lateMinutes||0;g.deduction=round(g.deduction+(r.waived?0:r.deduction));groups.set(e.id,g)}
  const t=plan.threshold,conditions=[...(t?[t]:[]),...(plan.conditions||[])];const absentIds=new Set(raw.filter(r=>reportRecordStatus(r,requests)==='absent').map(r=>r.employeeId));
  const matches=[...groups.values()].filter(g=>(!plan.requiresAbsence||absentIds.has(g.id))&&conditions.every(t=>{const value=g[t.unit];return t.operator==='gt'?value>t.value:t.operator==='gte'?value>=t.value:t.operator==='lt'?value<t.value:value<=t.value}));
  const sorting=plan.sort;matches.sort((a,b)=>sorting?(sorting.field==='name'?a.name.localeCompare(b.name,'ar'):a[sorting.field]-b[sorting.field])*(sorting.direction==='asc'?1:-1)||a.id.localeCompare(b.id):(plan.metric==='minutes'?b.minutes-a.minutes:b.events-a.events)||b.minutes-a.minutes||a.name.localeCompare(b.name));const displayed=plan.top?matches.slice(0,plan.top):matches,shownIds=new Set(displayed.map(g=>g.id));
  const detailIds=new Set(records.filter(r=>shownIds.has(r.employeeId)).map(r=>r.id)),baseRows=plan.kind==='late'?raw.filter(r=>reportRecordStatus(r,requests)==='late'):raw;
  if(baseRows.length!==underlying.rows.length)throw Error('INCOMPLETE_REPORT');
  const detail={...underlying,rows:underlying.rows.filter((_,index)=>detailIds.has(baseRows[index].id))};
  const eventTotal=matches.reduce((n,g)=>n+g.events,0),minuteTotal=matches.reduce((n,g)=>n+g.minutes,0);
  const title=plan.kind==='late'?'الموظفون المتأخرون':plan.status==='absent'?'الغياب المسجل':plan.status==='open'?'الحضور دون تسجيل انصراف':'الموظفون الذين سجلوا الحضور';
  data=table(title,['الموظف','الفرع الحالي',plan.kind==='late'?'مرات التأخير':'عدد الأيام المسجلة','دقائق التأخير','الخصومات الفعلية'],displayed.map(g=>[g.name,g.branch,g.events,g.minutes,g.deduction]),currency,underlying.notes,[{...detail,title:'التفاصيل اليومية',summary:[]}]);
  data.summary=[{label:'الموظفون المطابقون',value:matches.length},{label:plan.kind==='late'?'مرات التأخير':'الأيام المسجلة',value:eventTotal},{label:'المعروضون',value:displayed.length}];
  if(plan.kind==='late')data.summary.push({label:'إجمالي دقائق التأخير',value:minuteTotal});
  const value=plan.metric==='events'?eventTotal:plan.metric==='minutes'?minuteTotal:matches.length;
  text=(plan.metric==='events'?'عدد الحالات المسجلة المطابقة هو ':plan.metric==='minutes'?'إجمالي دقائق التأخير المطابقة هو ':'عدد الموظفين المطابقين هو ')+num(value)+(plan.metric==='employees'?' موظفًا.':plan.metric==='minutes'?' دقيقة.':' حالة.');
  if(plan.top)text+=' أعرض أعلى '+num(displayed.length)+' من إجمالي '+num(matches.length)+' موظفًا مطابقًا.';
  if(plan.requiresAbsence)data.notes.unshift('يشترط وجود يوم غياب مسجل دون إجازة معتمدة، إلى جانب التأخير في الفترة نفسها.');
  for(const c of conditions)data.notes.unshift('شرط لكل موظف: '+c.unit+' '+({gt:'>',gte:'≥',lt:'<',lte:'≤'}[c.operator])+' '+c.value);
  if(t)data.notes.unshift('الشرط مطبق على إجمالي '+(t.unit==='events'?'مرات':'دقائق')+' التأخير لكل موظف خلال الفترة، وليس على كل يوم منفردًا.');
  if(plan.group==='branch'){
   const branches=new Map<string,{name:string;people:number;events:number;minutes:number;deduction:number}>();for(const g of matches){const bid=emap.get(g.id)!.branchId,b=branches.get(bid)||{name:bmap.get(bid)||'—',people:0,events:0,minutes:0,deduction:0};b.people++;b.events+=g.events;b.minutes+=g.minutes;b.deduction=round(b.deduction+g.deduction);branches.set(bid,b)}
   const rows=[...branches.values()].sort((a,b)=>(plan.sort?.field==='name'?a.name.localeCompare(b.name,'ar')*(plan.sort.direction==='asc'?1:-1):(plan.sort?.field==='minutes'?b.minutes-a.minutes:b.events-a.events)*(plan.sort?.direction==='asc'?-1:1))||a.name.localeCompare(b.name,'ar')).map(b=>[b.name,b.people,b.events,b.minutes,b.deduction]);
   data={...data,title:'مقارنة الفروع — '+title,headers:['الفرع الحالي','الموظفون المطابقون','الحالات المسجلة','دقائق التأخير','الخصومات الفعلية'],rows,sections:[{...data,sections:undefined,title:'الموظفون المطابقون'},...(data.sections||[])],notes:[...data.notes,'التجميع حسب الفرع الحالي؛ لا يثبت انتقالات الموظفين التاريخية. كل الشروط تطبق على الموظف أولًا.']};text='المقارنة تشمل '+rows.length+' فروع و'+matches.length+' موظفين مطابقين للشروط.';
  }
 }else if(plan.kind==='payroll'){
  data=buildReport(bundle,filters,'ar');if(plan.metric==='employees'&&plan.payComponent&&plan.payComponent!=='net'){const c={base:3,deduction:4,bonus:6,overtime:7}[plan.payComponent];data={...data,rows:data.rows.filter(r=>Number(r[c])+(plan.payComponent==='deduction'?Number(r[5]):0)>0)}}const column={net:8,base:3,deduction:4,bonus:6,overtime:7}[plan.metric as'net']??8;
  if(plan.metric==='employees'){
   const uniqueIds=new Set<string>();for(const snap of bundle.snapshots.filter(x=>x.month>=plan.from.slice(0,7)&&x.month<=plan.to.slice(0,7)))for(const e of es){if(snap.state.closedMonths.includes(snap.month)&&!snap.state.frozenPayroll?.[e.id])continue;const paid=snap.state.salaryDisbursements?.some(x=>x.employeeId===e.id&&x.month===snap.month);if(plan.payComponent&&plan.payComponent!=='net'){const individual=reportPayroll(snap.state,e.id,snap.month);if(individual[plan.payComponent]<=0)continue}if(plan.status==='all'||plan.status==='paid'&&paid||plan.status==='unpaid'&&!paid)uniqueIds.add(e.id)}
   text='عدد الموظفين المطابقين للسؤال هو '+num(uniqueIds.size)+' موظفًا.';data.summary=[{label:'الموظفون المطابقون',value:uniqueIds.size},{label:'صافي السجلات المعروضة',value:total(data.rows,8)}];
  }else{const amount=plan.metric==='deduction'?round(total(data.rows,4)+total(data.rows,5)):total(data.rows,column);const label=plan.metric==='deduction'?'الخصومات والأقساط':plan.metric==='base'?'الرواتب الأساسية':plan.metric==='bonus'?'البونص':plan.metric==='overtime'?'الأوفر تايم المعتمد':'صافي الرواتب';text='إجمالي '+label+' هو '+num(amount)+' '+currency+'.';if(plan.metric==='net'&&plan.status!=='paid'&&data.rows.length){const people=Number(data.summary[0].value),part=(c:number)=>num(total(data.rows,c));const remaining=total(data.rows.filter(row=>row[10]===reportStatus('unpaid','ar')),8);text+=' إجمالي الكشف '+num(amount)+' '+currency+' صافي لـ'+num(people)+' موظف: الأساسي '+part(3)+' − الخصومات '+part(4)+' − أقساط السلف '+part(5)+' + البونص '+part(6)+' + الأوفر تايم '+part(7)+'. '+(plan.status==='paid'?'المتبقي غير المؤكد صرفه ضمن النتائج ':'يعني هتدفع، حسب السجلات، المتبقي غير المؤكد صرفه وهو ')+num(remaining)+' '+currency+'.'}if(plan.status==='paid')text+=' يشمل الرواتب المؤكد صرفها فقط.';else if(plan.status==='unpaid')text+=' يشمل الرواتب التي لم يُؤكد صرفها.';else text+=' المبلغ مستحق محسوب؛ لا يعني أنه صُرف بالفعل.';data.summary.unshift({label,value:amount})}
 }else if(plan.kind==='leave'||plan.kind==='permissions'){
  const underlying=buildReport(bundle,{...filters,status:'all'},'ar');
  const requests=[...new Map(states.flatMap(s=>s.requests).map(r=>[r.id,r])).values()].filter(r=>ids.has(r.employeeId)&&r.start<=plan.to&&r.end>=plan.from&&(plan.kind==='leave'?r.kind==='leave':r.kind!=='leave')).sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
  if(requests.length!==underlying.rows.length)throw Error('INCOMPLETE_REPORT');
  const chosen=requests.filter(r=>(plan.status==='all'||r.status===plan.status)&&(!plan.requestType||r.kind===plan.requestType)&&(!plan.leaveType||(r.leaveType||'annual')===plan.leaveType)),chosenIds=new Set(chosen.map(r=>r.id));
  if(plan.metric==='balance'){
   if(plan.kind==='leave'){const names:Record<string,string>={annual:'سنوي',sick:'مرضي',casual:'عارض',unpaid:'بدون مرتب'},types=plan.leaveType?[plan.leaveType]:['annual','sick','casual','unpaid'];const rows:(string|number)[][]=[];for(const e of es)for(const type of types){const balance=state.leaveBalances?.[e.id]?.[type as'annual']?.available??(type==='annual'?e.leaveBalance:undefined);if(balance!==undefined)rows.push([e.name,bmap.get(e.branchId)||'—',names[type],balance])}data=table('أرصدة الإجازات الحالية',['الموظف','الفرع الحالي','نوع الإجازة','المتاح حاليًا بالأيام'],rows,currency,['الأرصدة حالية وقت التقرير؛ الرقم المتاح يأخذ الطلبات المحجوزة في الاعتبار حسب سياسة الشركة.']);text='هذه أرصدة الإجازات الحالية حسب النوع، وليست أرصدة تاريخية.';}
   else{data=table('أرصدة الأذونات الحالية',['الموظف','الفرع الحالي','الساعات المتاحة حاليًا'],es.map(e=>[e.name,bmap.get(e.branchId)||'—',e.permissionBalance]),currency,['الرصيد الحالي بالساعات، وليس مجموع ساعات بداية أو نهاية الأذونات.']);text='هذه أرصدة ساعات الأذونات الحالية.'}
  }else{
   data={...underlying,rows:underlying.rows.filter((_,i)=>chosenIds.has(requests[i].id)),summary:[{label:'الطلبات المطابقة',value:chosen.length}]};
   if(plan.metric==='requestDays'){if(chosen.some(r=>r.start<plan.from||r.end>plan.to))return{ok:false,message:'بعض الإجازات تتداخل مع حدود الفترة. أستطيع عرض الطلبات ومدتها الكاملة، لكن لا أنسب أيام الطلب كاملة إلى جزء من الفترة. اطلب «اعرض الإجازات» أو اختر فترة تشمل الطلب كاملًا.',choices:[]};const days=round(chosen.reduce((n,r)=>n+r.days,0));const label='أيام الطلبات'+(plan.status==='approved'?' المعتمدة':plan.status==='pending'?' المعلقة':plan.status==='rejected'?' المرفوضة':plan.status==='cancelled'?' الملغاة':plan.status==='all'?'':' ('+reportStatus(plan.status,'ar')+')');text='إجمالي '+label+' المطابقة هو '+num(days)+' يومًا.';data.summary.push({label,value:days})}
   else if(plan.metric==='employees'){const count=new Set(chosen.map(r=>r.employeeId)).size;text='عدد الموظفين أصحاب الطلبات المطابقة هو '+num(count)+' موظفًا.';data.summary.unshift({label:'الموظفون المطابقون',value:count})}else text='عدد الطلبات المطابقة هو '+num(chosen.length)+' طلبًا. الحالة والفترة والنوع موضحة في التفاصيل.';
  }
 }else{
  data=buildReport(bundle,filters,'ar');if(plan.metric==='employees'&&plan.payComponent&&plan.payComponent!=='net'){const c={base:3,deduction:4,bonus:6,overtime:7}[plan.payComponent];data={...data,rows:data.rows.filter(r=>Number(r[c])+(plan.payComponent==='deduction'?Number(r[5]):0)>0)}}const column=plan.metric==='outstanding'?11:plan.metric==='paid'?8:7,label=plan.metric==='outstanding'?'المتبقي الكلي الحالي من السلف المصروفة':plan.metric==='paid'?'المسدد من أقساط الفترة حتى الآن':'أقساط السلف المستحقة في الفترة';
  if(plan.metric==='outstanding')data={...data,rows:data.rows.filter(r=>Number(r[11])>0)};
  const amounts=[...new Set(data.rows.map(r=>String(r[4])))].map(cur=>({currency:cur,amount:total(data.rows.filter(r=>r[4]===cur),column)}));
  text=plan.metric==='requests'?'عدد السلف المطابقة هو '+num(data.rows.length)+' سلفة.':amounts.length?label+': '+amounts.map(a=>num(a.amount)+' '+a.currency).join('، ')+'.':'لا توجد سلف أو أقساط مطابقة للفترة والفلتر.';
  data.summary=[{label:'السلف المطابقة',value:data.rows.length},...amounts.map(a=>({label:label+' ('+a.currency+')',value:a.amount}))];
 }
 data={...data,notes:[...plan.notes,...data.notes]};
 if(!data.rows.length)text+=' لا توجد صفوف مطابقة في البيانات المحفوظة.';if(!data.rows.length&&(plan.kind==='late'||plan.kind==='attendance'))text+=' غياب السجل لا يثبت غياب الموظف.';
 return{ok:true,text,report:data,generatedAt:bundle.generatedAt,scope,plan};
}
