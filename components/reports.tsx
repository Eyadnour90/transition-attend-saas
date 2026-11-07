'use client';
import{useEffect,useRef,useState}from'react';
import{Clock3,CalendarDays,Wallet,FileSpreadsheet,FileDown,Search,ChevronLeft,ChevronRight,LockKeyhole}from'lucide-react';
import type{Snapshot,Lang}from'../lib/types';
import{buildReport,monthRange,reportTitles,reportStatus,type ReportKind,type ReportBundle,type ReportData,type ReportFilters}from'../lib/reports';
import{companyReader}from'../lib/staff-access';
import{getClient}from'../lib/client';
import{readRequest}from'../lib/read-request';
type Result={data:ReportData;bundle:ReportBundle;filters:ReportFilters};
export default function Reports({state,lang,month,review,logo}:{state:Snapshot;lang:Lang;month:string;review:boolean;logo:string}){
 const ar=lang==='ar',w=(a:string,b:string)=>ar?a:b;
 const[kind,setKind]=useState<ReportKind>('attendance'),[mode,setMode]=useState('month'),[chosenMonth,setMonth]=useState(month),[from,setFrom]=useState(monthRange(month).from),[to,setTo]=useState(monthRange(month).to),[branch,setBranch]=useState('all'),[employee,setEmployee]=useState('all'),[status,setStatus]=useState('all'),[busy,setBusy]=useState(false),[exporting,setExporting]=useState(''),[error,setError]=useState(''),[result,setResult]=useState<Result|null>(null),[page,setPage]=useState(0);
 const sequence=useRef(0);useEffect(()=>()=>{sequence.current++},[]);
 useEffect(()=>{sequence.current++;setResult(null);setError('');setBusy(false)},[state.company.id,state.me.id,state.me.role,lang]);
 const clear=()=>{sequence.current++;setResult(null);setError('');setPage(0)};
 const kinds=(Object.keys(reportTitles)as ReportKind[]),monthly=kind==='payroll'||kind==='loans';
 const range=mode==='month'?monthRange(chosenMonth):monthly?{from:monthRange(from.slice(0,7)).from,to:monthRange(to.slice(0,7)).to}:{from,to};
 const filters:ReportFilters={kind,...range,branch,employee,status};
 const statuses=kind==='late'?['late']:kind==='attendance'?['present','late','absent','leave','open']:kind==='payroll'?['draft','closed','paid','unpaid']:kind==='loans'?['pending','approved','rejected','cancelled','disbursed','settled']:['pending','approved','rejected'];
 async function show(){
  if(busy)return;const id=++sequence.current;setBusy(true);setResult(null);setError('');setPage(0);
  try{let bundle:ReportBundle;if(review){const months=(await import('../lib/reports')).reportMonths(range.from,range.to);bundle={...range,generatedAt:new Date().toISOString(),snapshots:months.map(m=>({month:m,state}))}}else{const client=getClient();if(!client)throw Error('NOT_CONNECTED');const{data,error}=await readRequest(signal=>client.rpc('hodoory_reports',{p_tenant:state.company.id,p_from:range.from,p_to:range.to}).abortSignal(signal),30000);if(error)throw error;bundle=data as ReportBundle}
   const report=buildReport(bundle,filters,lang);if(id===sequence.current)setResult({data:report,bundle,filters:{...filters}});
  }catch(e){if(id===sequence.current){const message=e instanceof Error?e.message:String((e as{message?:string})?.message||e);setError(/INVALID_REPORT_RANGE/.test(message)?w('اختَر فترة صحيحة لا تتجاوز ٣٦٦ يومًا.','Choose a valid period of up to 366 days.'):w('تعذر تحميل التقرير كاملًا. حدّث الصفحة أو جرّب فترة أقصر. لن يتم عرض بيانات ناقصة.','The complete report could not be loaded. Refresh or try a shorter period. Partial results will not be shown.'))}}finally{if(id===sequence.current)setBusy(false)}
 }
 async function exportFile(format:'xlsx'|'pdf'){
  if(!result||exporting)return;setExporting(format);setError('');try{const exports=await import('../lib/report-export'),f=result.filters,branchName=state.branches.find(b=>b.id===f.branch)?.name||w('كل الفروع','All branches'),employeeName=state.employees.find(e=>e.id===f.employee)?.name||w('كل الموظفين','All employees'),ctx={company:state.company.name,logo,lang,from:f.from,to:f.to,generatedAt:result.bundle.generatedAt,filters:[branchName,employeeName,f.status==='all'?w('كل الحالات','All statuses'):reportStatus(f.status,lang)].join(' | ')};await(format==='xlsx'?exports.exportReportExcel:exports.exportReportPDF)(result.data,ctx)}catch{setError(w('تعذر إنشاء الملف. حاول مرة أخرى؛ التقرير ما زال محفوظًا أمامك.','The file could not be generated. Please retry; your report is still displayed.'))}finally{setExporting('')}
 }
 if(!companyReader(state))return null;
 return <section className="reports-center" aria-label={w('مركز التقارير','Report center')}>
 <div className="report-kinds">{kinds.map(k=>{const locked=k==='loans'&&state.company.plan!=='premium',Icon=k==='payroll'||k==='loans'?Wallet:k==='leave'||k==='permissions'?CalendarDays:Clock3;return <button key={k}type="button"disabled={busy||!!exporting||locked}className={'report-kind '+(kind===k?'selected':'')}aria-pressed={kind===k}onClick={()=>{clear();setKind(k);setStatus('all')}}><Icon size={22}/><strong>{reportTitles[k][ar?0:1]}</strong>{locked&&<small><LockKeyhole size={12}/>Premium</small>}</button>})}</div>
 <form className="report-filters"onSubmit={e=>{e.preventDefault();void show()}}>
 <fieldset disabled={busy||!!exporting}>
 <label>{w('الفترة','Period')}<select value={mode}onChange={e=>{clear();setMode(e.target.value)}}><option value="month">{w('شهر محدد','Month')}</option><option value="range">{w('من — إلى','Date range')}</option></select></label>
 {mode==='month'?<label>{w('الشهر','Month')}<input type="month"required min="2000-01"max="2099-12"value={chosenMonth}onChange={e=>{if(e.target.value){clear();setMonth(e.target.value)}}}/></label>:<><label>{monthly?w('من شهر','From month'):w('من','From')}<input type={monthly?'month':'date'}required min={monthly?'2000-01':'2000-01-01'}max={monthly?'2099-12':'2099-12-31'}value={monthly?from.slice(0,7):from}onChange={e=>{if(e.target.value){clear();setFrom(monthly?monthRange(e.target.value).from:e.target.value)}}}/></label><label>{monthly?w('إلى شهر','To month'):w('إلى','To')}<input type={monthly?'month':'date'}required min={monthly?from.slice(0,7):from}max={monthly?'2099-12':'2099-12-31'}value={monthly?to.slice(0,7):to}onChange={e=>{if(e.target.value){clear();setTo(monthly?monthRange(e.target.value).to:e.target.value)}}}/></label></>}
 <label>{w('الفرع','Branch')}<select value={branch}onChange={e=>{clear();setBranch(e.target.value);setEmployee('all')}}><option value="all">{w('كل الفروع','All branches')}</option>{state.branches.map(b=><option key={b.id}value={b.id}>{b.name}</option>)}</select></label>
 <label>{w('الموظف','Employee')}<select value={employee}onChange={e=>{clear();setEmployee(e.target.value)}}><option value="all">{w('كل الموظفين','All employees')}</option>{state.employees.filter(e=>branch==='all'||e.branchId===branch).map(e=><option key={e.id}value={e.id}>{e.name}{!e.active?w(' — غير نشط',' — inactive'):''}</option>)}</select></label>
 <label>{w('الحالة','Status')}<select value={status}onChange={e=>{clear();setStatus(e.target.value)}}><option value="all">{w('كل الحالات','All statuses')}</option>{statuses.map(s=><option value={s}key={s}>{reportStatus(s,lang)}</option>)}</select></label>
 <button type="submit"className="button primary"><Search size={17}/>{busy?w('جاري قراءة التقرير…','Loading report…'):w('عرض التقرير','Show report')}</button>
 </fieldset>
 {monthly&&<p>{w('الرواتب والأقساط تُعرض لشهور كاملة لضمان تطابق الحسابات.','Payroll and installments use full months to keep accounting consistent.')}</p>}
 </form>
 {review&&<p className="report-note">{w('نسخة عرض: التقارير تعتمد على البيانات التجريبية التي أدخلتها فقط.','Presentation: reports use only your demo data.')}</p>}
 {error&&<p className="form-error"role="alert">{error}</p>}
 <div aria-live="polite"aria-busy={busy}>{result?<div className="report-result">
 <header><div><h2>{result.data.title}</h2><p>{result.filters.from} — {result.filters.to} · {w('آخر قراءة','Read at')} {new Date(result.bundle.generatedAt).toLocaleString(ar?'ar-EG':'en-GB')}</p></div><span>{result.data.currency}</span></header>
 <div className="report-summary">{result.data.summary.map((s,i)=><div key={i}><span>{s.label}</span><strong>{typeof s.value==='number'?s.value.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2}):s.value}</strong></div>)}</div>
 <div className="table-scroll"><table><thead><tr>{result.data.headers.map((h,i)=><th key={i}scope="col">{h}</th>)}</tr></thead><tbody>{result.data.rows.slice(page*50,(page+1)*50).map((row,i)=><tr key={page*50+i}>{row.map((cell,j)=><td key={j}>{typeof cell==='number'?cell.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2}):cell}</td>)}</tr>)}</tbody></table>{!result.data.rows.length&&<p className="empty">{w('لا توجد نتائج للفترة والفلاتر المحددة.','No results for this period and filters.')}</p>}</div>
 {result.data.rows.length>50&&<div className="report-pagination"><button className="button small"disabled={!page}onClick={()=>setPage(p=>p-1)}aria-label={w('الصفحة السابقة','Previous page')}><ChevronRight size={16}/></button><span>{page+1} / {Math.ceil(result.data.rows.length/50)} · {result.data.rows.length} {w('سجل','records')}</span><button className="button small"disabled={(page+1)*50>=result.data.rows.length}onClick={()=>setPage(p=>p+1)}aria-label={w('الصفحة التالية','Next page')}><ChevronLeft size={16}/></button></div>}
 <div className="report-definitions">{result.data.notes.map(n=><p key={n}>{n}</p>)}</div>
 <footer className="report-downloads"><p>{w('التحميل يشمل كل النتائج المطابقة، وليس الصفحة المعروضة فقط.','Downloads include all matching results, not just the displayed page.')}</p><div><button className="button"disabled={!!exporting}onClick={()=>void exportFile('xlsx')}><FileSpreadsheet size={18}/>{exporting==='xlsx'?w('جاري التجهيز…','Preparing…'):w('تحميل Excel','Download Excel')}</button><button className="button primary"disabled={!!exporting}onClick={()=>void exportFile('pdf')}><FileDown size={18}/>{exporting==='pdf'?w('جاري تجهيز PDF…','Preparing PDF…'):w('تحميل PDF','Download PDF')}</button></div></footer>
 </div>:!busy&&<div className="report-placeholder"><FileSpreadsheet size={32}/><h2>{w('اختَر التقرير والفترة','Choose a report and period')}</h2><p>{w('اضغط «عرض التقرير» لقراءة البيانات، ثم حمّل Excel أو PDF.','Select Show report to load data, then download Excel or PDF.')}</p></div>}</div>
 </section>;
}
