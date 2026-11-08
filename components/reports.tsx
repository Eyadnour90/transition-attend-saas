'use client';
import dynamic from 'next/dynamic';
const AskHodoory=dynamic(()=>import('./ask-hodoory'),{loading:()=> <p role="status">جاري فتح اسأل حضوري…</p>});
import{useEffect,useRef,useState}from'react';
import{Clock3,CalendarDays,Wallet,FileSpreadsheet,FileDown,Search,LockKeyhole,Users,ChartNoAxesCombined}from'lucide-react';
import type{Snapshot,Lang}from'../lib/types';
import{monthRange,reportStatus,type ReportBundle,type ReportData}from'../lib/reports';
import{buildSelectedReport,reportReadRange,selectedReportTitles,type SelectedReportKind,type SelectedReportFilters}from'../lib/report-composites';
import ReportTable from './report-table';
import{companyReader}from'../lib/staff-access';
import{getClient}from'../lib/client';
import{readRequest}from'../lib/read-request';
type Result={data:ReportData;bundle:ReportBundle;filters:SelectedReportFilters};
function NormalReports({state,lang,month,review,logo}:{state:Snapshot;lang:Lang;month:string;review:boolean;logo:string}){
 const ar=lang==='ar',w=(a:string,b:string)=>ar?a:b;
 const[kind,setKind]=useState<SelectedReportKind>('attendance'),[mode,setMode]=useState('month'),[chosenMonth,setMonth]=useState(month),[from,setFrom]=useState(monthRange(month).from),[to,setTo]=useState(monthRange(month).to),[branch,setBranch]=useState('all'),[employee,setEmployee]=useState('all'),[status,setStatus]=useState('all'),[busy,setBusy]=useState(false),[exporting,setExporting]=useState(''),[error,setError]=useState(''),[result,setResult]=useState<Result|null>(null);
 const sequence=useRef(0);useEffect(()=>()=>{sequence.current++},[]);
 useEffect(()=>{sequence.current++;setResult(null);setError('');setBusy(false)},[state.company.id,state.me.id,state.me.role,lang]);
 const clear=()=>{sequence.current++;setResult(null);setError('')};
 const kinds=(Object.keys(selectedReportTitles)as SelectedReportKind[]),monthly=kind==='payroll'||kind==='loans'||kind==='employee',composite=kind==='employee'||kind==='executive',effectiveMode=kind==='executive'?'month':mode;
 const range=effectiveMode==='month'?monthRange(chosenMonth):monthly?{from:monthRange(from.slice(0,7)).from,to:monthRange(to.slice(0,7)).to}:{from,to};
 const filters:SelectedReportFilters={kind,...range,branch,employee,status};
 const statuses=kind==='late'?['late']:kind==='attendance'?['present','late','absent','leave','mission','open']:kind==='payroll'?['draft','closed','paid','unpaid']:kind==='loans'?['pending','approved','rejected','cancelled','disbursed','settled']:['pending','approved','rejected'];
 async function show(){
  if(busy)return;const id=++sequence.current;setBusy(true);setResult(null);setError('');
  try{if(kind==='employee'&&employee==='all')throw Error('REPORT_EMPLOYEE_REQUIRED');const readRange=reportReadRange(filters);let bundle:ReportBundle;if(review){const months=(await import('../lib/reports')).reportMonths(readRange.from,readRange.to);bundle={...readRange,generatedAt:new Date().toISOString(),snapshots:months.map(m=>({month:m,state}))}}else{const client=getClient();if(!client)throw Error('NOT_CONNECTED');const{data,error}=await readRequest(signal=>client.rpc(kind==='payroll'?'hodoory_ask_payroll':'hodoory_reports',kind==='payroll'?{p_tenant:state.company.id,p_from:readRange.from,p_to:readRange.to,p_branch:filters.branch==='all'?null:filters.branch,p_employee:filters.employee==='all'?null:filters.employee}:{p_tenant:state.company.id,p_from:readRange.from,p_to:readRange.to}).abortSignal(signal),30000);if(error)throw error;bundle=data as ReportBundle}
   const report=buildSelectedReport(bundle,filters,lang);if(id===sequence.current)setResult({data:report,bundle,filters:{...filters}});
  }catch(e){if(id===sequence.current){const message=e instanceof Error?e.message:String((e as{message?:string})?.message||e);setError(/REPORT_EMPLOYEE_REQUIRED/.test(message)?w('اختَر موظفًا واحدًا للتقرير الشامل.','Choose one employee for the complete report.'):/REPORT_FUTURE_MONTH/.test(message)?w('اختَر الشهر الجاري أو شهرًا سابقًا للملخص الإداري.','Choose the current month or a past month for the management summary.'):/INVALID_REPORT_RANGE/.test(message)?w('اختَر فترة صحيحة لا تتجاوز ٣٦٦ يومًا.','Choose a valid period of up to 366 days.'):w('تعذر تحميل التقرير كاملًا. حدّث الصفحة أو جرّب فترة أقصر. لن يتم عرض بيانات ناقصة.','The complete report could not be loaded. Refresh or try a shorter period. Partial results will not be shown.'))}}finally{if(id===sequence.current)setBusy(false)}
 }
 async function exportFile(format:'xlsx'|'pdf'){
  if(!result||exporting)return;setExporting(format);setError('');try{const exports=await import('../lib/report-export'),f=result.filters,branchName=state.branches.find(b=>b.id===f.branch)?.name||w('كل الفروع','All branches'),employeeName=state.employees.find(e=>e.id===f.employee)?.name||w('كل الموظفين','All employees'),ctx={company:state.company.name,logo,lang,from:f.from,to:f.to,generatedAt:result.bundle.generatedAt,filters:[branchName,employeeName,f.status==='all'?w('كل الحالات','All statuses'):reportStatus(f.status,lang)].join(' | ')};await(format==='xlsx'?exports.exportReportExcel:exports.exportReportPDF)(result.data,ctx)}catch{setError(w('تعذر إنشاء الملف. حاول مرة أخرى؛ التقرير ما زال محفوظًا أمامك.','The file could not be generated. Please retry; your report is still displayed.'))}finally{setExporting('')}
 }
 if(!companyReader(state))return null;
 return <section className="reports-center" aria-label={w('مركز التقارير','Report center')}>
 <div className="report-kinds">{kinds.map(k=>{const locked=k==='loans'&&state.company.plan!=='premium',Icon=k==='employee'?Users:k==='executive'?ChartNoAxesCombined:k==='payroll'||k==='loans'?Wallet:k==='leave'||k==='permissions'?CalendarDays:Clock3;return <button key={k}type="button"disabled={busy||!!exporting||locked}className={'report-kind '+(kind===k?'selected':'')}aria-pressed={kind===k}onClick={()=>{clear();setKind(k);setStatus('all');if(k==='executive')setMode('month')}}><Icon size={22}/><strong>{selectedReportTitles[k][ar?0:1]}</strong>{locked&&<small><LockKeyhole size={12}/>Premium</small>}</button>})}</div>
 <form className="report-filters"onSubmit={e=>{e.preventDefault();void show()}}>
 <fieldset disabled={busy||!!exporting}>
 <label>{w('الفترة','Period')}<select disabled={kind==='executive'}value={effectiveMode}onChange={e=>{clear();setMode(e.target.value)}}><option value="month">{w('شهر محدد','Month')}</option><option value="range">{w('من — إلى','Date range')}</option></select></label>
 {effectiveMode==='month'?<label>{w('الشهر','Month')}<input type="month"required min={kind==='executive'?'2000-02':'2000-01'}max={kind==='executive'?(state.attendanceDay||new Date().toISOString()).slice(0,7):'2099-12'}value={chosenMonth}onChange={e=>{if(e.target.value){clear();setMonth(e.target.value)}}}/></label>:<><label>{monthly?w('من شهر','From month'):w('من','From')}<input type={monthly?'month':'date'}required min={monthly?'2000-01':'2000-01-01'}max={monthly?'2099-12':'2099-12-31'}value={monthly?from.slice(0,7):from}onChange={e=>{if(e.target.value){clear();setFrom(monthly?monthRange(e.target.value).from:e.target.value)}}}/></label><label>{monthly?w('إلى شهر','To month'):w('إلى','To')}<input type={monthly?'month':'date'}required min={monthly?from.slice(0,7):from}max={monthly?'2099-12':'2099-12-31'}value={monthly?to.slice(0,7):to}onChange={e=>{if(e.target.value){clear();setTo(monthly?monthRange(e.target.value).to:e.target.value)}}}/></label></>}
 <label>{w('الفرع','Branch')}<select value={branch}onChange={e=>{clear();setBranch(e.target.value);setEmployee('all')}}><option value="all">{w('كل الفروع','All branches')}</option>{state.branches.map(b=><option key={b.id}value={b.id}>{b.name}</option>)}</select></label>
 <label>{w('الموظف','Employee')}<select required={kind==='employee'}value={employee}onChange={e=>{clear();setEmployee(e.target.value)}}><option value="all"disabled={kind==='employee'}>{kind==='employee'?w('اختَر موظفًا','Choose an employee'):w('كل الموظفين','All employees')}</option>{state.employees.filter(e=>branch==='all'||e.branchId===branch).map(e=><option key={e.id}value={e.id}>{e.name}{!e.active?w(' — غير نشط',' — inactive'):''}</option>)}</select></label>
 {!composite&&<label>{w('الحالة','Status')}<select value={status}onChange={e=>{clear();setStatus(e.target.value)}}><option value="all">{w('كل الحالات','All statuses')}</option>{statuses.map(s=><option value={s}key={s}>{reportStatus(s,lang)}</option>)}</select></label>}
 <button type="submit"className="button primary"><Search size={17}/>{busy?w('جاري قراءة التقرير…','Loading report…'):w('عرض التقرير','Show report')}</button>
 </fieldset>
 {kind==='executive'&&<p>{w('مقارنة تشغيلية مع الشهر السابق، ورواتب وأقساط لشهور كاملة.','Operational comparison with the previous month; payroll and installments cover full months.')}</p>}
 {monthly&&<p>{w('الرواتب والأقساط تُعرض لشهور كاملة لضمان تطابق الحسابات.','Payroll and installments use full months to keep accounting consistent.')}</p>}
 </form>
 {review&&<p className="report-note">{w('نسخة عرض: التقارير تعتمد على البيانات التجريبية التي أدخلتها فقط.','Presentation: reports use only your demo data.')}</p>}
 {error&&<p className="form-error"role="alert">{error}</p>}
 <div aria-live="polite"aria-busy={busy}>{result?<div className="report-result">
 <header><div><h2>{result.data.title}</h2><p>{result.filters.from} — {result.filters.to} · {w('آخر قراءة','Read at')} {new Date(result.bundle.generatedAt).toLocaleString(ar?'ar-EG':'en-GB')}</p></div><span>{result.data.currency}</span></header>
 <div className="report-summary">{result.data.summary.map((s,i)=><div key={i}><span>{s.label}</span><strong>{typeof s.value==='number'?s.value.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2}):s.value}</strong></div>)}</div>
 <ReportTable key={result.bundle.generatedAt}data={result.data}lang={lang}/>
 {result.data.sections?.map((section,index)=><section className="report-subsection"key={index}><header><h3>{section.title}</h3><span>{section.rows.length} {w('سجل','records')}</span></header>{section.summary.length>0&&<div className="report-section-summary">{section.summary.map((s,i)=><span key={i}>{s.label}: <b>{typeof s.value==='number'?s.value.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2}):s.value}</b></span>)}</div>}<ReportTable key={result.bundle.generatedAt+index}data={section}lang={lang}/>{section.notes.map(note=><p className="report-note"key={note}>{note}</p>)}</section>)}
 <div className="report-definitions">{result.data.notes.map(n=><p key={n}>{n}</p>)}</div>
 <footer className="report-downloads"><p>{w('التحميل يشمل كل النتائج المطابقة، وليس الصفحة المعروضة فقط.','Downloads include all matching results, not just the displayed page.')}</p><div><button className="button"disabled={!!exporting}onClick={()=>void exportFile('xlsx')}><FileSpreadsheet size={18}/>{exporting==='xlsx'?w('جاري التجهيز…','Preparing…'):w('تحميل Excel','Download Excel')}</button><button className="button primary"disabled={!!exporting}onClick={()=>void exportFile('pdf')}><FileDown size={18}/>{exporting==='pdf'?w('جاري تجهيز PDF…','Preparing PDF…'):w('تحميل PDF','Download PDF')}</button></div></footer>
 </div>:!busy&&<div className="report-placeholder"><FileSpreadsheet size={32}/><h2>{w('اختَر التقرير والفترة','Choose a report and period')}</h2><p>{w('اضغط «عرض التقرير» لقراءة البيانات، ثم حمّل Excel أو PDF.','Select Show report to load data, then download Excel or PDF.')}</p></div>}</div>
 </section>;
}

type ReportCenterProps={state:Snapshot;lang:Lang;month:string;review:boolean;logo:string};
export default function Reports(props:ReportCenterProps){
 const[tab,setTab]=useState<'normal'|'ask'>('normal'),[opened,setOpened]=useState(false);const select=(value:'normal'|'ask')=>{setTab(value);if(value==='ask')setOpened(true)};
 if(!companyReader(props.state))return null;
 return <div className="report-center-shell"><div className="report-mode-tabs"role="tablist"aria-label={props.lang==='ar'?'طرق عرض التقارير':'Report modes'}>{(['normal','ask']as const).map(mode=><button type="button"key={mode}id={'reports-tab-'+mode}role="tab"aria-selected={tab===mode}aria-controls={'reports-panel-'+mode}tabIndex={tab===mode?0:-1}className={tab===mode?'selected':''}onClick={()=>select(mode)}onKeyDown={event=>{let next:'normal'|'ask'|undefined;if(event.key==='ArrowLeft'||event.key==='ArrowRight')next=tab==='normal'?'ask':'normal';if(event.key==='Home')next='normal';if(event.key==='End')next='ask';if(next){event.preventDefault();select(next);document.getElementById('reports-tab-'+next)?.focus()}}}>{mode==='normal'?(props.lang==='ar'?'التقارير العادية':'Standard reports'):(props.lang==='ar'?'اسأل حضوري':'Ask Hodoory')}</button>)}</div><div role="tabpanel"id="reports-panel-normal"aria-labelledby="reports-tab-normal"hidden={tab!=='normal'}><NormalReports {...props}/></div><div role="tabpanel"id="reports-panel-ask"aria-labelledby="reports-tab-ask"hidden={tab!=='ask'}>{opened&&<AskHodoory {...props}/>}</div></div>;
}
