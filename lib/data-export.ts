// Turns the data-rights exports (whole company, or one person's own data) into an Excel workbook:
// one sheet per dataset, readable column names, employee names next to their IDs, a cover sheet.
import type{Lang}from'./types';
type Row=Record<string,unknown>;
const LABELS:Record<string,[string,string]>={
 employees:['الموظفين','Employees'],branches:['الفروع','Branches'],members:['الحسابات','Accounts'],employee_profiles:['الملفات الشخصية','Profiles'],
 employee_schedules:['جداول العمل','Schedules'],employee_history:['سجل تغييرات الموظفين','Employee history'],employee_documents:['المستندات','Documents'],
 policy_versions:['سياسات الدوام','Work policies'],company_holidays:['إجازات الشركة','Company holidays'],records:['الحضور والانصراف','Attendance'],
 requests:['الطلبات','Requests'],adjustments:['البدلات والخصومات','Adjustments'],closed_payroll:['الرواتب المقفولة','Closed payroll'],month_locks:['الشهور المقفولة','Closed months'],
 hourly_rates:['أجر الساعة','Hourly rates'],salary_disbursements:['صرف الرواتب','Salary payments'],employee_loans:['السلف','Loans'],loan_installments:['أقساط السلف','Loan installments'],
 leave_openings:['أرصدة الإجازات','Leave balances'],leave_adjustments:['تعديلات الأرصدة','Leave adjustments'],deduction_waivers:['طلبات إلغاء الخصم','Deduction waivers'],
 custody_assets:['العهد','Custody'],custody_events:['حركة العهد','Custody events'],clock_rules:['قواعد البصمة','Clock rules'],shift_deputies:['النواب','Deputies'],
 hr_service_tickets:['طلبات مكتب الموارد البشرية','HR desk tickets'],hr_service_messages:['رسائل مكتب الموارد البشرية','HR desk messages'],
 hr5_units:['الأقسام','Units'],hr5_people:['الهيكل الوظيفي','Org chart'],hr5_cases:['التحقيقات والحالات','HR cases'],hr5_reviews:['التقييمات','Reviews'],
 hr5_vacancies:['الوظائف المتاحة','Vacancies'],hr5_candidates:['المتقدمين','Candidates'],pay4_inputs:['مدخلات الرواتب','Payroll inputs'],pay4_claims:['المطالبات','Claims'],
 pay4_runs:['دورات الرواتب','Payroll runs'],pay4_log:['سجل الرواتب','Payroll log'],finance_readers:['صلاحيات المالية','Finance access'],manager_readers:['صلاحيات المدير الذكي','Manager access'],
 tickets:['تذاكر الدعم','Support tickets'],messages:['رسائل الدعم','Support messages'],notices:['التنبيهات','Notices'],audit:['سجل التغييرات','Audit log'],
 data_requests:['طلبات البيانات','Data requests'],terms_acceptances:['الموافقة على الشروط','Terms acceptance'],transition_salary_history:['تاريخ الرواتب','Salary history'],
 billing_attempts:['المدفوعات','Payments'],
 account:['الحساب','Account'],employee:['بياناتي','My details'],profile:['ملفي الشخصي','My profile'],salaries:['رواتبي','My salaries'],loans:['سلفي','My loans'],
 installments:['أقساطي','My installments'],leaveOpenings:['أرصدة إجازاتي','My leave balances'],documents:['مستنداتي','My documents'],custody:['عهدي','My custody'],
 schedules:['جداول عملي','My schedules'],history:['سجل تغييراتي','My history'],dataRequests:['طلبات بياناتي','My data requests'],
};
export const datasetLabel=(key:string,lang:Lang)=>LABELS[key]?.[lang==='ar'?0:1]||key;
const isObj=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const cell=(v:unknown)=>v==null?'':typeof v==='object'?JSON.stringify(v):typeof v==='boolean'?(v?'✓':'✗'):v as string|number;
// One level of nested objects becomes columns (payload.name -> name), deeper values become JSON text.
export function flatten(row:Row):Row{const out:Row={};for(const[k,v]of Object.entries(row)){if(isObj(v)&&['payload','profile','snapshot'].includes(k)){for(const[k2,v2]of Object.entries(v))out[k2 in row||k2 in out?k+'.'+k2:k2]=v2}else out[k]=v}return out}
export function toRows(value:unknown):Row[]{if(Array.isArray(value))return value.filter(isObj).map(flatten);if(isObj(value))return[flatten(value)];return[]}
const ID_KEYS=['employee_id','employee','employeeId','principal','deputy','manager'];
export async function buildWorkbook(datasets:Record<string,unknown>,opts:{lang:Lang;company:string;generatedAt:string;title:string;note:string}){
 const{default:ExcelJS}=await import('exceljs/dist/exceljs.bare.min.js');const wb=new ExcelJS.Workbook();wb.creator='Hodoory';wb.created=new Date(opts.generatedAt);
 const ar=opts.lang==='ar',names=new Map<string,string>();
 for(const e of toRows(datasets.employees))if(typeof e.id==='string'&&typeof e.name==='string')names.set(e.id,e.name);
 const entries=Object.entries(datasets).map(([k,v])=>[k,toRows(v)]as const).filter(([,rows])=>rows.length>0);
 const cover=wb.addWorksheet(ar?'عن الملف':'About',{views:[{rightToLeft:ar}]});
 cover.addRow([opts.title]);cover.addRow([opts.company]);cover.addRow([ar?'تاريخ الإصدار':'Generated at',new Date(opts.generatedAt).toLocaleString(ar?'ar-EG-u-nu-latn':'en-GB',{timeZone:'Africa/Cairo'})]);cover.addRow([]);
 cover.addRow([ar?'البيانات':'Dataset',ar?'عدد الصفوف':'Rows']);for(const[k,rows]of entries)cover.addRow([datasetLabel(k,opts.lang),rows.length]);cover.addRow([]);cover.addRow([opts.note]);
 cover.getColumn(1).width=42;cover.getColumn(2).width=16;cover.getRow(1).font={bold:true,size:14};cover.getRow(5).font={bold:true};
 const used=new Set<string>([cover.name]);
 for(const[k,rows]of entries){
  let name=datasetLabel(k,opts.lang).replace(/[\\/\[\]:*?]/g,' ').slice(0,31);for(let i=2;used.has(name);i++)name=(datasetLabel(k,opts.lang).slice(0,27)+' '+i);used.add(name);
  const sheet=wb.addWorksheet(name,{views:[{rightToLeft:ar,state:'frozen',ySplit:1}]});
  const cols:string[]=[];for(const r of rows)for(const c of Object.keys(r))if(!cols.includes(c))cols.push(c);
  const withName=cols.find(c=>ID_KEYS.includes(c));const header=withName&&!cols.includes('name')?[...cols,ar?'اسم الموظف':'Employee name']:cols;
  sheet.addRow(header);
  for(const r of rows){const line=cols.map(c=>cell(r[c]));if(header.length>cols.length)line.push(names.get(String(r[withName!]))||'');sheet.addRow(line)}
  sheet.getRow(1).font={bold:true};sheet.columns.forEach(c=>{c.width=20});sheet.autoFilter={from:{row:1,column:1},to:{row:1,column:header.length}};
 }
 return wb.xlsx.writeBuffer();
}
export function downloadWorkbook(buffer:ArrayBuffer,name:string){const url=URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
