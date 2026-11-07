import type{Lang,Snapshot}from'./types.ts';
import{round}from'./domain.ts';
import{buildReport,monthRange,reportMonths,reportTitles,reportStatus,type ReportBundle,type ReportData,type ReportFilters,type ReportKind}from'./reports.ts';
export type SelectedReportKind=ReportKind|'employee'|'executive';
export type SelectedReportFilters=Omit<ReportFilters,'kind'>&{kind:SelectedReportKind};
export const selectedReportTitles:Record<SelectedReportKind,[string,string]>={...reportTitles,employee:['تقرير موظف شامل','Complete employee report'],executive:['الملخص الإداري الشهري','Monthly management summary']};
export function previousReportMonth(month:string){monthRange(month);const d=new Date(month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);const previous=d.toISOString().slice(0,7);monthRange(previous);return previous}
export function reportReadRange(f:SelectedReportFilters){return f.kind==='executive'?{from:monthRange(previousReportMonth(f.from.slice(0,7))).from,to:monthRange(f.from.slice(0,7)).to}:{from:f.from,to:f.to}}
function localDay(instant:string,timezone:string){const date=new Date(instant);if(!Number.isFinite(date.getTime()))throw Error('INVALID_REPORT_TIME');const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);return['year','month','day'].map(t=>parts.find(p=>p.type===t)?.value).join('-')}
function sum(rows:(string|number)[][],column:number){return round(rows.reduce((n,r)=>n+Number(r[column]),0))}
function section(title:string,headers:string[],rows:(string|number)[][],currency:string,notes:string[]=[]):ReportData{return{title,headers,rows,currency,summary:[],notes}}
export function buildSelectedReport(bundle:ReportBundle,f:SelectedReportFilters,lang:Lang):ReportData{
 if(f.kind!=='employee'&&f.kind!=='executive')return buildReport(bundle,f as ReportFilters,lang);
 const ar=lang==='ar',w=(a:string,b:string)=>ar?a:b;
 const base=(kind:ReportKind,overrides:Partial<ReportFilters>={})=>buildReport(bundle,{...f,kind,status:'all',...overrides},lang);
 // Run the shared validator and tenant/role checks before accessing any composite data.
 const validation=base('payroll');
 const state=bundle.snapshots.find(s=>s.month===f.from.slice(0,7))!.state,currency=state.company.policy.currency;
 if(bundle.snapshots.some(x=>x.state.company.id!==state.company.id))throw Error('FORBIDDEN');
 const employees=state.employees.filter(e=>(f.branch==='all'||e.branchId===f.branch)&&(f.employee==='all'||e.id===f.employee));
 if(f.kind==='employee'){
  if(f.employee==='all'||employees.length!==1)throw Error('REPORT_EMPLOYEE_REQUIRED');
  const employee=employees[0],attendance=base('attendance'),late=base('late'),pay=validation,leave=base('leave'),permissions=base('permissions'),sections=[attendance,late,pay,leave,permissions];
  if(state.company.plan==='premium')sections.push(base('loans'));
  const adjustments=[...new Map(bundle.snapshots.flatMap(s=>s.state.adjustments).map(a=>[a.id,a])).values()].filter(a=>a.employeeId===employee.id&&a.month>=f.from.slice(0,7)&&a.month<=f.to.slice(0,7));
  sections.push(section(w('تفاصيل الخصومات والبونص اليدوي','Manual deductions and bonuses'),[w('الشهر','Month'),w('النوع','Type'),w('أسلوب الحساب','Calculation'),w('القيمة المدخلة','Entered value'),w('المبلغ الفعلي','Actual amount'),w('السبب','Reason')],adjustments.sort((a,b)=>a.month.localeCompare(b.month)||a.id.localeCompare(b.id)).map(a=>[a.month,a.kind==='bonus'?w('بونص','Bonus'):w('خصم','Deduction'),a.mode==='days'?w('أيام','Days'):w('مبلغ','Cash'),a.value,a.amount,a.reason]),currency));
  const leaveRows=Object.entries(state.leaveBalances?.[employee.id]||{}).map(([type,b])=>[type,b.available] as[string,number]);
  const out=section(selectedReportTitles.employee[ar?0:1]+' — '+employee.name,[w('البيان','Field'),w('القيمة الحالية','Current value')],[[w('الموظف','Employee'),employee.name],[w('البريد الإلكتروني','Email'),employee.email],[w('الوظيفة','Job title'),employee.title],[w('الفرع الحالي','Current branch'),state.branches.find(b=>b.id===employee.branchId)?.name||'—'],[w('الحالة الحالية','Current status'),employee.active?w('نشط','Active'):w('غير نشط','Inactive')],[w('رصيد الإجازات السنوية الحالي','Current annual leave balance'),state.leaveBalances?.[employee.id]?.annual?.available??employee.leaveBalance],[w('رصيد الأذونات الحالي بالساعات','Current permission balance (hours)'),employee.permissionBalance]],currency);
  if(leaveRows.length){const names:Record<string,[string,string]>={annual:['سنوي','Annual'],sick:['مرضي','Sick'],casual:['عارض','Casual'],unpaid:['بدون مرتب','Unpaid']};sections.push(section(w('أرصدة الإجازات الحالية','Current leave balances'),[w('نوع الإجازة','Leave type'),w('المتاح حاليًا','Currently available')],leaveRows.map(([t,v])=>[names[t]?.[ar?0:1]||t,v]),currency))}
  out.summary=[{label:w('سجلات الحضور والانصراف','Attendance records'),value:attendance.rows.length},{label:w('مرات التأخير','Late events'),value:late.rows.length},{label:w('دقائق التأخير','Late minutes'),value:sum(late.rows,7)},{label:w('صافي المستحقات للفترة','Period net payable'),value:sum(pay.rows,8)}];
  out.notes=[w('التقرير لشهور كاملة. بيانات الهوية والفرع والأرصدة حالية؛ التفاصيل اليومية تخص الفترة المختارة. الرواتب المفتوحة تقديرية والمقفولة مثبتة، والصرف موضح بشكل مستقل.','This report covers full months. Identity, branch and balances are current; daily details cover the selected period. Open payroll is provisional, closed payroll is frozen, and payment is shown separately.')];
  out.sections=sections;return out;
 }
 if(reportMonths(f.from,f.to).length!==1)throw Error('REPORT_SINGLE_MONTH');
 const selectedMonth=f.from.slice(0,7),previousMonth=previousReportMonth(selectedMonth),previousRange=monthRange(previousMonth),today=localDay(bundle.generatedAt,state.company.policy.timezone);
 if(selectedMonth>today.slice(0,7))throw Error('REPORT_FUTURE_MONTH');
 const currentTo=selectedMonth===today.slice(0,7)?today:f.to,previousTo=selectedMonth===today.slice(0,7)?previousMonth+'-'+String(Math.min(Number(today.slice(8)),Number(previousRange.to.slice(8)))).padStart(2,'0'):previousRange.to;
 const period=(from:string,to:string)=>({from,to,branch:f.branch,employee:f.employee,status:'all'});
 const currentOp=period(f.from,currentTo),previousOp=period(previousRange.from,previousTo);
 const op=(kind:ReportKind,which:typeof currentOp)=>buildReport(bundle,{...which,kind},lang);
 const currentAttendance=op('attendance',currentOp),previousAttendance=op('attendance',previousOp),currentLate=op('late',currentOp),previousLate=op('late',previousOp),currentLeave=op('leave',currentOp),previousLeave=op('leave',previousOp),currentPermissions=op('permissions',currentOp),previousPermissions=op('permissions',previousOp);
 const previousPay=base('payroll',previousRange),currentPay=validation;
 const statusIndex=8;
 const reqCount=(data:ReportData,status:string)=>data.rows.filter(r=>r[statusIndex]===reportStatus(status,lang)).length;
 const attendanceCount=(data:ReportData,kind:'present'|'absent')=>data.rows.filter(r=>kind==='present'?r[3]!=='—':r[5]===reportStatus('absent',lang)).length;
 const lateIds=(which:typeof currentOp)=>new Set(bundle.snapshots.flatMap(s=>s.state.records).filter(r=>r.day>=which.from&&r.day<=which.to&&r.inTime&&r.lateMinutes>(r.policy?.grace??0)&&employees.some(e=>e.id===r.employeeId)).map(r=>r.employeeId)).size;
 const metrics:{label:string;current:number;previous:number}[]=[
 {label:w('أيام الحضور المسجلة','Recorded attendance days'),current:attendanceCount(currentAttendance,'present'),previous:attendanceCount(previousAttendance,'present')},
 {label:w('أيام الغياب المسجلة دون الإجازات','Recorded absences excluding leave'),current:attendanceCount(currentAttendance,'absent'),previous:attendanceCount(previousAttendance,'absent')},
 {label:w('الموظفون المتأخرون','Employees with late events'),current:lateIds(currentOp),previous:lateIds(previousOp)},
 {label:w('مرات التأخير','Late events'),current:currentLate.rows.length,previous:previousLate.rows.length},
 {label:w('دقائق التأخير','Late minutes'),current:sum(currentLate.rows,7),previous:sum(previousLate.rows,7)},
 {label:w('طلبات الإجازات المعتمدة المتداخلة','Overlapping approved leave requests'),current:reqCount(currentLeave,'approved'),previous:reqCount(previousLeave,'approved')},
 {label:w('طلبات الإجازات المعلقة المتداخلة','Overlapping pending leave requests'),current:reqCount(currentLeave,'pending'),previous:reqCount(previousLeave,'pending')},
 {label:w('طلبات الأذونات المعتمدة المتداخلة','Overlapping approved permission requests'),current:reqCount(currentPermissions,'approved'),previous:reqCount(previousPermissions,'approved')},
 {label:w('طلبات الأذونات المعلقة المتداخلة','Overlapping pending permission requests'),current:reqCount(currentPermissions,'pending'),previous:reqCount(previousPermissions,'pending')},
 ...([3,4,5,6,7,8]as const).map(column=>({label:currentPay.headers[column]+' ('+currency+')',current:sum(currentPay.rows,column),previous:sum(previousPay.rows,column)}))];
 if(state.company.plan==='premium'){
  const loanState=state,loans=new Map((loanState.loans||[]).map(l=>[l.id,l])),ids=new Set(employees.map(e=>e.id));
  const installments=(loanState.loanInstallments||[]).filter(i=>ids.has(i.employeeId));
  for(const cur of new Set([currency,...[...loans.values()].map(l=>l.currency)])){
   const due=(month:string,paid:boolean)=>round(installments.filter(i=>i.month===month&&loans.get(i.loanId)?.currency===cur&&(!paid||!!i.paidAt)).reduce((n,i)=>n+i.amount,0));
   metrics.push({label:w('أقساط السلف المستحقة','Advance installments due')+' ('+cur+')',current:due(selectedMonth,false),previous:due(previousMonth,false)},{label:w('المسدد من أقساط الشهر حتى الآن','Monthly installments paid to date')+' ('+cur+')',current:due(selectedMonth,true),previous:due(previousMonth,true)},{label:w('المتبقي من أقساط الشهر','Unpaid monthly installments')+' ('+cur+')',current:round(due(selectedMonth,false)-due(selectedMonth,true)),previous:round(due(previousMonth,false)-due(previousMonth,true))});
  }
 }
 const out=section(selectedReportTitles.executive[ar?0:1],[w('المؤشر','Metric'),selectedMonth,previousMonth,w('الفرق العددي','Numeric change'),w('التغير النسبي','Percentage change')],metrics.map(m=>[m.label,m.current,m.previous,round(m.current-m.previous),m.previous===0?(m.current===0?'—':w('لا أساس سابق للمقارنة','No prior baseline')):String(round((m.current-m.previous)/Math.abs(m.previous)*100))+'%']),currency);
 out.summary=[{label:w('الموظفون الحاليون ضمن الفلتر','Current employees in filter'),value:employees.length},{label:w('النشطون حاليًا','Currently active'),value:employees.filter(e=>e.active).length},{label:w('الموظفون المتأخرون','Employees with late events'),value:lateIds(currentOp)},{label:state.closedMonths.includes(selectedMonth)?w('صافي مستحقات الشهر المثبتة','Frozen monthly net payable'):w('صافي مستحقات الشهر — تقديري','Monthly net payable — provisional'),value:sum(currentPay.rows,8)}];
 out.notes=[w('حالة الرواتب: ','Payroll status: ')+selectedMonth+' '+reportStatus(state.closedMonths.includes(selectedMonth)?'closed':'draft',lang)+' / '+previousMonth+' '+reportStatus(bundle.snapshots.find(x=>x.month===previousMonth)!.state.closedMonths.includes(previousMonth)?'closed':'draft',lang),w('الفترة التشغيلية: ','Operational period: ')+currentOp.from+' — '+currentOp.to+w('؛ مقارنة بـ ','; compared with ')+previousOp.from+' — '+previousOp.to,
 w('في الشهر الجاري نقارن حتى اليوم مع نفس عدد أيام الشهر السابق، بحد آخر يوم فيه. الرواتب والأقساط دائمًا لشهور كاملة، وليست لنفس الفترة اليومية.','For the current month, operations compare through today with the same day number of the previous month, capped at its final day. Payroll and installments always cover full months, not the daily comparison window.'),
 w('عدد الموظفين والفرع والأرصدة وحالات الطلبات والمسدد من الأقساط تعكس البيانات الحالية وقت التقرير؛ لا ندّعي أرصدة أو أعداد موظفين تاريخية غير محفوظة. أيام الغياب هي السجلات المحفوظة فقط وتستبعد الإجازات المعتمدة.','Headcount, branch, balances, request statuses and paid installments reflect current data at generation time; unavailable historical balances/headcounts are not inferred. Absences are saved records only and exclude approved leave.'),
 ...currentPay.notes];
 const branches=state.branches.filter(b=>f.branch==='all'||b.id===f.branch);
 const branchRows=branches.map(b=>{const attendance=op('attendance',{...currentOp,branch:b.id}),late=op('late',{...currentOp,branch:b.id}),pay=base('payroll',{branch:b.id});return[b.name,employees.filter(e=>e.branchId===b.id).length,attendanceCount(attendance,'present'),attendanceCount(attendance,'absent'),late.rows.length,sum(late.rows,7),sum(pay.rows,8)]});
 const ranking=new Map<string,{name:string;branch:string;events:number;minutes:number}>();
 for(const r of bundle.snapshots.flatMap(s=>s.state.records)){if(r.day<currentOp.from||r.day>currentOp.to||!r.inTime||r.lateMinutes<=(r.policy?.grace??0)||!employees.some(e=>e.id===r.employeeId))continue;const e=employees.find(e=>e.id===r.employeeId)!,row=ranking.get(e.id)||{name:e.name,branch:state.branches.find(b=>b.id===e.branchId)?.name||'—',events:0,minutes:0};row.events++;row.minutes+=r.lateMinutes;ranking.set(e.id,row)}
 out.sections=[section(w('تفصيل الفروع','Branch breakdown'),[w('الفرع الحالي','Current branch'),w('الموظفون الحاليون','Current employees'),w('أيام الحضور','Attendance days'),w('الغياب المسجل','Recorded absences'),w('مرات التأخير','Late events'),w('دقائق التأخير','Late minutes'),w('صافي راتب الشهر','Monthly net pay')],branchRows,currency),section(w('تفصيل الموظفين المتأخرين','Employees with late events'),[w('الموظف','Employee'),w('الفرع الحالي','Current branch'),w('مرات التأخير','Late events'),w('دقائق التأخير','Late minutes')],[...ranking.values()].sort((a,b)=>b.events-a.events||b.minutes-a.minutes||a.name.localeCompare(b.name)).map(r=>[r.name,r.branch,r.events,r.minutes]),currency),currentPay];
 return out;
}
