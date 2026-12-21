'use client';
// «بياناتي والخصوصية»: employee data rights (law 151/2020) and the owner's full company export.
// Everyone: see and download what the company holds about them, ask for a copy/correction/deletion.
// Owner/HR: answer requests with a reason. Owner: export every company dataset in one Excel file.
import{useCallback,useEffect,useState}from'react';
import{CheckCheck,Download,FileSpreadsheet,LoaderCircle,ShieldCheck,X}from'lucide-react';
import{dataRights}from'../lib/transport';
import{errorText}from'../lib/i18n';
import{buildWorkbook,datasetLabel,downloadWorkbook}from'../lib/data-export';
import type{Lang}from'../lib/types';

type Kind='copy'|'correct'|'delete';
type DataRequest={id:string;kind:Kind;details:string;status:'pending'|'done'|'refused';response?:string|null;createdAt:string;decidedAt?:string|null;name?:string;email?:string;decidedBy?:string|null};
type Mine={generatedAt:string;employee?:{name?:string}|null;dataRequests:DataRequest[]}&Record<string,unknown>;
const ERR:Record<string,[string,string]>={TOO_MANY_PENDING:['عندك 3 طلبات لسه مستنية رد. استنى الرد الأول.','You already have 3 pending requests. Please wait for a reply.'],
 DETAILS_REQUIRED:['اكتب بالتفصيل إيه اللي عايز تصحيحه أو حذفه.','Describe what should be corrected or deleted.'],REASON_REQUIRED:['اكتب سبب الرفض للموظف.','Write the reason for the employee.'],
 ALREADY_DECIDED:['الطلب ده اتردّ عليه قبل كده.','This request was already answered.'],RATE_LIMITED:['استنى دقيقة قبل التصدير تاني.','Please wait a minute before exporting again.']};
const say=(lang:Lang,ar:string,en:string)=>lang==='ar'?ar:en;
const message=(e:unknown,lang:Lang)=>{const raw=e instanceof Error?e.message:String((e as{message?:string})?.message||e);for(const[k,v]of Object.entries(ERR))if(raw.includes(k))return v[lang==='ar'?0:1];return errorText(e,lang)};
const kindText=(k:Kind,lang:Lang)=>({copy:say(lang,'نسخة من بياناتي','A copy of my data'),correct:say(lang,'تصحيح بيانات','Correct my data'),delete:say(lang,'حذف بيانات','Delete my data')})[k];
const statusText=(s:DataRequest['status'],lang:Lang)=>({pending:say(lang,'مستني رد','Pending'),done:say(lang,'اتنفّذ','Completed'),refused:say(lang,'اترفض','Declined')})[s];
const when=(v:string|null|undefined,lang:Lang)=>v?new Date(v).toLocaleDateString(lang==='ar'?'ar-EG-u-nu-latn':'en-GB',{timeZone:'Africa/Cairo',day:'numeric',month:'short',year:'numeric'}):'';
const SUMMARY:[string,string,string][]=[['records','أيام حضور مسجّلة','Attendance days'],['requests','طلبات','Requests'],['documents','مستندات','Documents'],['salaries','رواتب مصروفة','Salary payments'],['loans','سلف','Loans'],['custody','عهد','Custody items'],['history','تغييرات في ملفك','Profile changes']];

export function DataPrivacy({lang,tenantId,company,owner,hr,hasEmployee,review}:{lang:Lang;tenantId:string;company:string;owner:boolean;hr:boolean;hasEmployee:boolean;review:boolean}){
 const manager=owner||hr;
 const[mine,setMine]=useState<Mine|null>(null),[inbox,setInbox]=useState<DataRequest[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[note,setNote]=useState(''),[error,setError]=useState('');
 const[kind,setKind]=useState<Kind>('copy'),[details,setDetails]=useState(''),[deciding,setDeciding]=useState<{id:string;status:'done'|'refused'}|null>(null),[reply,setReply]=useState('');
 const load=useCallback(async()=>{if(review){setLoading(false);return}setLoading(true);setError('');try{
  const[m,l]=await Promise.all([hasEmployee?dataRights<Mine>(tenantId,'mine'):Promise.resolve(null),manager?dataRights<DataRequest[]>(tenantId,'list'):Promise.resolve([])]);
  setMine(m);setInbox(l||[]);
 }catch(e){setError(message(e,lang))}finally{setLoading(false)}},[tenantId,hasEmployee,manager,lang,review]);
 useEffect(()=>{void load()},[load]);
 async function act(key:string,fn:()=>Promise<void>){if(busy)return;setBusy(key);setError('');setNote('');try{await fn()}catch(e){setError(message(e,lang))}finally{setBusy('')}}
 const downloadMine=()=>act('mine',async()=>{const data=mine||await dataRights<Mine>(tenantId,'mine');const{generatedAt,dataRequests:_d,photos,...rest}=data as Mine&{photos?:number};
  const buffer=await buildWorkbook(rest,{lang,company,generatedAt,title:say(lang,'نسخة من بياناتي','A copy of my data')+' · '+(data.employee?.name||''),
   note:say(lang,`صور الحضور (${photos||0}) والمستندات نفسها مش جوه الملف، وتقدر تفتحها من حضوري. لو عايز نسخة منها اطلبها من هنا.`,`Attendance photos (${photos||0}) and document files are not inside this file; open them in Hodoory or request a copy here.`)});
  downloadWorkbook(buffer as ArrayBuffer,'hodoory-my-data-'+generatedAt.slice(0,10)+'.xlsx');setNote(say(lang,'نزل ملف بياناتك.','Your data file was downloaded.'))});
 const exportCompany=()=>act('company',async()=>{const data=await dataRights<{company:string;generatedAt:string;tables:Record<string,unknown[]>}>(tenantId,'company_export');
  const buffer=await buildWorkbook(data.tables,{lang,company:data.company||company,generatedAt:data.generatedAt,title:say(lang,'كل بيانات الشركة من حضوري','All company data from Hodoory'),
   note:say(lang,'الملف ده فيه كل بيانات شركتك في حضوري. الصور والمستندات نفسها مش جوه الملف وبتتفتح من حضوري. احفظه في مكان آمن لأن فيه بيانات شخصية للموظفين.','This file holds all your company data in Hodoory. Photos and document files stay in Hodoory. Keep it safe: it contains employees’ personal data.')});
  downloadWorkbook(buffer as ArrayBuffer,'hodoory-company-data-'+data.generatedAt.slice(0,10)+'.xlsx');setNote(say(lang,'نزل ملف كل بيانات الشركة.','The full company file was downloaded.'))});
 const send=()=>act('send',async()=>{await dataRights(tenantId,'create',{kind,details:details.trim()});setDetails('');setKind('copy');setNote(say(lang,'طلبك اتبعت، وهيوصلك تنبيه أول ما يترد عليه.','Request sent. You will be notified when it is answered.'));await load()});
 const decide=()=>act('decide',async()=>{if(!deciding)return;await dataRights(tenantId,'decide',{id:deciding.id,status:deciding.status,response:reply.trim()});setDeciding(null);setReply('');setNote(say(lang,'الرد اتسجّل ووصل للموظف.','Answer saved and sent to the employee.'));await load()});
 if(review)return <div className="sub-page"><div className="sub-box"><h4><ShieldCheck size={16}/>{say(lang,'بياناتي والخصوصية','My data & privacy')}</h4><p>{say(lang,'الصفحة دي متاحة بعد الدخول على حساب حقيقي.','Available on a real account.')}</p></div></div>;
 const pending=inbox.filter(r=>r.status==='pending');
 return <div className="sub-page privacy-page">
  {loading&&<div className="sub-loading"><LoaderCircle className="spin"size={15}/>{say(lang,'بنجهّز بياناتك…','Loading…')}</div>}
  {error&&<p className="form-error"role="alert">{error}</p>}{note&&<p className="privacy-note"role="status">{note}</p>}
  {hasEmployee&&<section className="sub-box">
   <h4><ShieldCheck size={16}/>{say(lang,'بياناتي','My data')}</h4>
   <p>{say(lang,'من حقك حسب قانون حماية البيانات الشخصية تعرف الشركة شايلة عنك إيه، وتاخد نسخة منه، وتطلب تصحيح أي حاجة غلط أو حذف اللي مش لازم يفضل.','Under data protection law you can see what the company holds about you, get a copy, and ask to correct anything wrong or delete what is not needed.')}</p>
   {mine&&<div className="privacy-stats">{SUMMARY.map(([k,a,e])=>{const v=mine[k];const n=Array.isArray(v)?v.length:0;return <span key={k}><b>{n}</b>{say(lang,a,e)}</span>})}</div>}
   <button className="button primary"disabled={!!busy||loading}onClick={downloadMine}>{busy==='mine'?<LoaderCircle className="spin"size={15}/>:<Download size={15}/>}{say(lang,'نزّل كل بياناتي (Excel)','Download all my data (Excel)')}</button>
  </section>}
  {hasEmployee&&<section className="sub-box">
   <h4>{say(lang,'طلب جديد على بياناتي','New request about my data')}</h4>
   <div className="privacy-kinds">{(['copy','correct','delete']as Kind[]).map(k=><label key={k}className={kind===k?'selected':''}><input type="radio"name="privacy-kind"checked={kind===k}onChange={()=>setKind(k)}/>{kindText(k,lang)}</label>)}</div>
   <textarea className="privacy-text"rows={3}maxLength={1000}value={details}onChange={e=>setDetails(e.target.value)}placeholder={kind==='copy'?say(lang,'اختياري: محتاج نسخة من إيه بالظبط؟','Optional: what exactly do you need?'):say(lang,'اكتب إيه اللي غلط أو عايز يتحذف، وليه.','Describe what is wrong or should be deleted, and why.')}/>
   {kind==='delete'&&<p className="sub-hint">{say(lang,'فيه بيانات القانون بيلزم الشركة تحتفظ بيها (زي سجلات الرواتب والحضور لفترة)، ودي ممكن الطلب يترفض فيها مع ذكر السبب.','Some data must be kept by law (such as payroll and attendance records for a period); such requests may be declined with a reason.')}</p>}
   <button className="button"disabled={!!busy||(kind!=='copy'&&details.trim().length<5)}onClick={send}>{busy==='send'?<LoaderCircle className="spin"size={15}/>:<ShieldCheck size={15}/>}{say(lang,'ابعت الطلب','Send request')}</button>
   {!!mine?.dataRequests.length&&<div className="table-wrap"><table className="sub-table"><thead><tr><th>{say(lang,'الطلب','Request')}</th><th>{say(lang,'التاريخ','Date')}</th><th>{say(lang,'الحالة','Status')}</th><th>{say(lang,'الرد','Answer')}</th></tr></thead><tbody>
    {mine.dataRequests.map(r=><tr key={r.id}><td>{kindText(r.kind,lang)}</td><td>{when(r.createdAt,lang)}</td><td><span className={'privacy-status '+r.status}>{statusText(r.status,lang)}</span></td><td className="privacy-wrap">{r.response||'—'}</td></tr>)}
   </tbody></table></div>}
  </section>}
  {manager&&<section className="sub-box">
   <h4>{say(lang,'طلبات الموظفين على بياناتهم','Employee data requests')}{pending.length>0&&<span className="privacy-count">{pending.length}</span>}</h4>
   <p>{say(lang,'الشركة مسؤولة قانونًا ترد على كل طلب. نفّذ التصحيح أو الحذف من ملف الموظف، وبعدين علّم الطلب «اتنفّذ». ولو هترفض، اكتب السبب للموظف. كل رد بيتسجّل في سجل التغييرات.','The company must answer every request. Make the correction or deletion in the employee file, then mark it completed; if you decline, write the reason. Every answer is recorded in the audit log.')}</p>
   {inbox.length===0?<p className="sub-hint">{say(lang,'مفيش طلبات لحد دلوقتي.','No requests yet.')}</p>:<div className="table-wrap"><table className="sub-table"><thead><tr><th>{say(lang,'الموظف','Employee')}</th><th>{say(lang,'الطلب','Request')}</th><th>{say(lang,'التفاصيل','Details')}</th><th>{say(lang,'التاريخ','Date')}</th><th>{say(lang,'الحالة','Status')}</th><th/></tr></thead><tbody>
    {inbox.map(r=><tr key={r.id}><td>{r.name||r.email||'—'}</td><td>{kindText(r.kind,lang)}</td><td className="privacy-wrap">{r.details||'—'}</td><td>{when(r.createdAt,lang)}</td><td><span className={'privacy-status '+r.status}>{statusText(r.status,lang)}</span>{r.response&&<small className="privacy-wrap"> · {r.response}</small>}</td>
     <td>{r.status==='pending'&&<div className="sub-row"><button className="button"disabled={!!busy}onClick={()=>{setDeciding({id:r.id,status:'done'});setReply('')}}><CheckCheck size={14}/>{say(lang,'اتنفّذ','Done')}</button><button className="button"disabled={!!busy}onClick={()=>{setDeciding({id:r.id,status:'refused'});setReply('')}}><X size={14}/>{say(lang,'رفض','Decline')}</button></div>}</td></tr>)}
   </tbody></table></div>}
   {deciding&&<div className="privacy-decide">
    <b>{deciding.status==='done'?say(lang,'تأكيد التنفيذ','Confirm completed'):say(lang,'سبب الرفض','Reason for declining')}</b>
    <textarea className="privacy-text"rows={2}maxLength={1000}value={reply}onChange={e=>setReply(e.target.value)}placeholder={deciding.status==='done'?say(lang,'اختياري: رسالة للموظف','Optional: a note for the employee'):say(lang,'السبب اللي هيوصل للموظف','The reason the employee will see')}/>
    <div className="sub-row"><button className="button primary"disabled={!!busy||(deciding.status==='refused'&&reply.trim().length<5)}onClick={decide}>{busy==='decide'?<LoaderCircle className="spin"size={15}/>:<CheckCheck size={15}/>}{say(lang,'حفظ الرد','Save answer')}</button><button className="button"disabled={!!busy}onClick={()=>setDeciding(null)}>{say(lang,'إلغاء','Cancel')}</button></div>
   </div>}
  </section>}
  {owner&&<section className="sub-box">
   <h4><FileSpreadsheet size={16}/>{say(lang,'تصدير كل بيانات الشركة','Export all company data')}</h4>
   <p>{say(lang,'ملف Excel واحد فيه كل بيانات شركتك في حضوري: الموظفين والفروع والحضور والطلبات والرواتب والسلف والعهد والمستندات (القايمة) والتنبيهات وسجل التغييرات والمدفوعات. البيانات بتاعتك، وتقدر تاخدها في أي وقت.','One Excel file with all your company data in Hodoory: employees, branches, attendance, requests, payroll, loans, custody, document list, notices, audit log and payments. It is your data and you can take it any time.')}</p>
   <p className="sub-hint">{say(lang,`فيه بيانات شخصية للموظفين، فاحفظه في مكان آمن. مرة واحدة كل دقيقة. البيانات: ${['employees','records','requests','closed_payroll','employee_loans','custody_assets','audit'].map(k=>datasetLabel(k,lang)).join('، ')}… وغيرها.`,'Contains employees’ personal data, keep it safe. Once a minute.')}</p>
   <button className="button primary"disabled={!!busy}onClick={exportCompany}>{busy==='company'?<LoaderCircle className="spin"size={15}/>:<Download size={15}/>}{say(lang,'نزّل كل بيانات الشركة (Excel)','Download all company data (Excel)')}</button>
  </section>}
 </div>;
}
