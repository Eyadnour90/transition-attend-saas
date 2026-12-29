'use client';
// «السلامة وإصابات العمل»: incidents, work injuries, near misses and hazards, with corrective actions.
// Work injuries must be reported to social insurance immediately; unreported ones stay flagged in red.
import{useCallback,useEffect,useMemo,useState}from'react';
import{AlertTriangle,CheckCheck,LoaderCircle,Pencil,Plus,RotateCcw,ShieldCheck,X}from'lucide-react';
import{getClient}from'../lib/client';
import{errorText}from'../lib/i18n';
import type{Lang,Snapshot}from'../lib/types';

type Kind='injury'|'commute'|'disease'|'near_miss'|'hazard';type Sev='low'|'medium'|'high'|'critical';
export type Incident={id:string;branchId?:string|null;employeeId?:string|null;kind:Kind;severity:Sev;occurredAt:string;place:string;description:string;immediateAction:string;correctiveAction:string;ownerName:string;dueOn?:string|null;lostDays:number;insuranceReportedOn?:string|null;status:'open'|'closed';createdAt:string;closedAt?:string|null;reportedBy?:string};
const KINDS:Record<Kind,[string,string]>={injury:['إصابة عمل','Work injury'],commute:['إصابة في الطريق للشغل أو منه','Commuting injury'],disease:['مرض مهني','Occupational illness'],near_miss:['حادثة كانت هتحصل (بدون إصابة)','Near miss'],hazard:['خطر في مكان العمل','Workplace hazard']};
const SEVS:Record<Sev,[string,string]>={low:['بسيط','Low'],medium:['متوسط','Medium'],high:['خطير','High'],critical:['خطير جدًا','Critical']};
export const needsInsurance=(x:Pick<Incident,'kind'|'insuranceReportedOn'>)=>['injury','commute','disease'].includes(x.kind)&&!x.insuranceReportedOn;
const local=(iso:string)=>{const d=new Date(iso);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)};

async function call<T>(tenant:string,action:string,body:Record<string,unknown>={}):Promise<T>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.rpc('hodoory_safety',{p_tenant:tenant,p_action:action,p_body:body});if(error)throw error;return data as T}

export function Safety({lang,state,review}:{lang:Lang;state:Snapshot;review?:boolean}){
 const ar=lang==='ar',L=ar?0:1,say=(a:string,b:string)=>ar?a:b,tenant=state.company.id;
 const[items,setItems]=useState<Incident[]>([]),[canManage,setCan]=useState(false),[loading,setLoading]=useState(!review),[msg,setMsg]=useState(''),[edit,setEdit]=useState<Partial<Incident>|null>(null),[busy,setBusy]=useState(false),[filter,setFilter]=useState<'open'|'all'|'injuries'>('open');
 const load=useCallback(async()=>{if(review)return;try{const r=await call<{items:Incident[];canManage:boolean}>(tenant,'list');setItems(r.items);setCan(r.canManage)}catch(e){setMsg(errorText(e,lang))}finally{setLoading(false)}},[tenant,review,lang]);
 useEffect(()=>{void load()},[load]);
 useEffect(()=>{if(!edit)return;const k=(e:KeyboardEvent)=>{if(e.key==='Escape')setEdit(null)};addEventListener('keydown',k);return()=>removeEventListener('keydown',k)},[edit]);
 const year=String(new Date().getFullYear());
 const stats=useMemo(()=>({open:items.filter(x=>x.status==='open').length,injuries:items.filter(x=>['injury','commute','disease'].includes(x.kind)&&x.occurredAt.startsWith(year)).length,lost:items.filter(x=>x.occurredAt.startsWith(year)).reduce((n,x)=>n+x.lostDays,0),unreported:items.filter(needsInsurance).length,overdue:items.filter(x=>x.status==='open'&&x.dueOn&&x.dueOn<new Date().toISOString().slice(0,10)).length}),[items,year]);
 const shown=items.filter(x=>filter==='all'||(filter==='open'?x.status==='open':['injury','commute','disease'].includes(x.kind)));
 const emp=(id?:string|null)=>state.employees.find(e=>e.id===id)?.name,branch=(id?:string|null)=>state.branches.find(b=>b.id===id)?.name;
 const hours=(iso:string)=>{const h=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/3600000));if(!ar)return h+(h===1?' hour':' hours');return h<1?'أقل من ساعة':h===1?'ساعة':h===2?'ساعتين':h<=10?h+' ساعات':h+' ساعة'};
 async function save(form:HTMLFormElement){
  const d=Object.fromEntries(new FormData(form))as Record<string,string>;setBusy(true);setMsg('');
  try{await call(tenant,'save',{...d,id:edit?.id||'',occurredAt:new Date(d.occurredAt).toISOString()});setEdit(null);setMsg(say('اتحفظ.','Saved.'));await load()}
  catch(e){setMsg(/INVALID_INPUT/.test(String((e as Error)?.message))?say('راجع النوع والتاريخ والوصف (التاريخ مايكونش في المستقبل).','Check the type, date and description (no future dates).'):errorText(e,lang))}finally{setBusy(false)}
 }
 async function status(x:Incident,action:'close'|'reopen'){setBusy(true);try{await call(tenant,action,{id:x.id});await load()}catch(e){setMsg(errorText(e,lang))}finally{setBusy(false)}}
 const staff=state.employees.filter(e=>e.active&&e.role!=='owner'),f=edit||{};
 return <section className="safety">
  <div className="panel safety-intro"><ShieldCheck size={20}/><p>{say('سجّل هنا أي إصابة عمل أو حادثة أو خطر في مكان الشغل، والإجراء اللي اتاخد عشان ماتتكررش. إصابة العمل (حتى في الطريق للشغل أو منه، والمرض المهني) لازم صاحب العمل يبلّغ بيها الهيئة القومية للتأمين الاجتماعي فور وقوعها، وحضوري بينبّهك لحد ما تسجّل تاريخ الإبلاغ.','Record any work injury, incident or workplace hazard and the action taken so it does not happen again. Work injuries (including commuting injuries and occupational illness) must be reported by the employer to the National Organization for Social Insurance immediately; Hodoory keeps alerting you until you enter the reporting date.')}</p></div>
  {review?<p className="notice-box">{say('السجل ده بيشتغل في الحساب الحقيقي بس.','This register works in a real account only.')}</p>:<>
  <div className="stats safety-stats">
   <article className={(stats.unreported?'danger ':'')+'kpi-go'}role="button"tabIndex={0}onClick={()=>setFilter('injuries')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('injuries')}}}><small>{say('إصابات لسه ماتبلّغتش التأمينات','Injuries not yet reported')}</small><b>{stats.unreported}</b></article>
   <article className="kpi-go"role="button"tabIndex={0}onClick={()=>setFilter('open')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('open')}}}><small>{say('مفتوحة','Open')}</small><b>{stats.open}</b></article>
   <article className="kpi-go"role="button"tabIndex={0}onClick={()=>setFilter('injuries')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('injuries')}}}><small>{say(`إصابات ${year}`,`Injuries in ${year}`)}</small><b>{stats.injuries}</b></article>
   <article><small>{say(`أيام عمل ضاعت ${year}`,`Days lost in ${year}`)}</small><b>{stats.lost}</b></article>
   {stats.overdue>0&&<article className="danger"><small>{say('إجراءات اتأخرت عن ميعادها','Overdue actions')}</small><b>{stats.overdue}</b></article>}
  </div>
  <div className="table-toolbar"><div className="section-tabs">{(['open','injuries','all']as const).map(k=><button key={k}className={filter===k?'selected':''}onClick={()=>setFilter(k)}>{({open:say('المفتوحة','Open'),injuries:say('الإصابات','Injuries'),all:say('الكل','All')})[k]}</button>)}</div><button className="button primary"onClick={()=>setEdit({kind:'injury',severity:'low',occurredAt:new Date().toISOString()})}><Plus size={16}/>{say('تسجيل حادثة','Record incident')}</button></div>
  {loading?<p className="hint"><LoaderCircle className="spin"size={16}/></p>:!shown.length?<div className="panel empty"><b>{say('مفيش حاجة هنا','Nothing here')}</b><span>{say('ربنا يحفظ الجميع. أي حادثة أو خطر سجّله على طول.','Stay safe. Record any incident or hazard right away.')}</span></div>:
  <div className="safety-list">{shown.map(x=><article key={x.id}className={'panel safety-card '+x.severity+(x.status==='closed'?' closed':'')}>
   <div className="safety-top"><span className={'chip sev-'+x.severity}>{SEVS[x.severity][L]}</span><b>{KINDS[x.kind][L]}</b><small>{new Date(x.occurredAt).toLocaleString(ar?'ar-EG':'en-GB',{dateStyle:'medium',timeStyle:'short'})}</small>{x.status==='closed'&&<span className="chip">{say('مقفولة','Closed')}</span>}</div>
   {needsInsurance(x)&&<p className="safety-alert"><AlertTriangle size={16}/>{say(`لسه ماتبلّغتش التأمينات · من ${hours(x.occurredAt)}`,`Not reported to social insurance · ${hours(x.occurredAt)}`)}</p>}
   <p>{x.description}</p>
   <dl>{emp(x.employeeId)&&<><dt>{say('الموظف','Employee')}</dt><dd>{emp(x.employeeId)}</dd></>}{(branch(x.branchId)||x.place)&&<><dt>{say('المكان','Place')}</dt><dd>{[branch(x.branchId),x.place].filter(Boolean).join(' · ')}</dd></>}
    {x.immediateAction&&<><dt>{say('اللي اتعمل وقتها','Immediate action')}</dt><dd>{x.immediateAction}</dd></>}{x.correctiveAction&&<><dt>{say('الإجراء التصحيحي','Corrective action')}</dt><dd>{x.correctiveAction}{x.ownerName?' · '+x.ownerName:''}{x.dueOn?' · '+say('قبل ','by ')+x.dueOn:''}</dd></>}
    {x.lostDays>0&&<><dt>{say('أيام غياب بسببها','Days lost')}</dt><dd>{x.lostDays}</dd></>}{x.insuranceReportedOn&&<><dt>{say('اتبلّغت التأمينات','Reported to insurance')}</dt><dd>{x.insuranceReportedOn}</dd></>}{x.reportedBy&&<><dt>{say('سجّلها','Recorded by')}</dt><dd>{x.reportedBy}</dd></>}</dl>
   <div className="safety-actions"><button className="button"disabled={busy}onClick={()=>setEdit(x)}><Pencil size={15}/>{say('تعديل','Edit')}</button>{canManage&&(x.status==='open'?<button className="button"disabled={busy}onClick={()=>void status(x,'close')}><CheckCheck size={15}/>{say('اتحلّت، اقفلها','Resolved, close')}</button>:<button className="button"disabled={busy}onClick={()=>void status(x,'reopen')}><RotateCcw size={15}/>{say('إعادة فتح','Reopen')}</button>)}</div>
  </article>)}</div>}
  </>}
  {msg&&<p role="status"className="notice-box">{msg}</p>}
  {edit&&<div className="dialog-backdrop"role="presentation"onClick={e=>{if(e.target===e.currentTarget)setEdit(null)}}><div className="dialog wide"role="dialog"aria-modal="true"aria-label={say('تسجيل حادثة','Record incident')}>
   <header><h2>{edit.id?say('تعديل الحادثة','Edit incident'):say('تسجيل حادثة','Record incident')}</h2><button className="icon-btn"aria-label={say('إغلاق','Close')}onClick={()=>setEdit(null)}><X size={18}/></button></header>
   <form onSubmit={e=>{e.preventDefault();void save(e.currentTarget)}}className="safety-form">
    <div className="form-grid">
     <label>{say('النوع','Type')}<select name="kind"defaultValue={f.kind}>{Object.entries(KINDS).map(([k,v])=><option key={k}value={k}>{v[L]}</option>)}</select></label>
     <label>{say('الخطورة','Severity')}<select name="severity"defaultValue={f.severity}>{Object.entries(SEVS).map(([k,v])=><option key={k}value={k}>{v[L]}</option>)}</select></label>
     <label>{say('حصلت إمتى','When')}<input name="occurredAt"type="datetime-local"required defaultValue={f.occurredAt?local(f.occurredAt):''}/></label>
     <label>{say('الفرع','Branch')}<select name="branchId"defaultValue={f.branchId||''}><option value="">—</option>{state.branches.map(b=><option key={b.id}value={b.id}>{b.name}</option>)}</select></label>
     <label>{say('الموظف المصاب (لو فيه)','Injured employee (if any)')}<select name="employeeId"defaultValue={f.employeeId||''}><option value="">—</option>{staff.map(e=><option key={e.id}value={e.id}>{e.name}</option>)}</select></label>
     <label>{say('المكان بالتحديد','Exact place')}<input name="place"maxLength={200}defaultValue={f.place||''}placeholder={say('مثلًا: المخزن، خط الإنتاج 2','e.g. warehouse, line 2')}/></label>
    </div>
    <label>{say('إيه اللي حصل؟','What happened?')}<textarea name="description"required minLength={3}maxLength={2000}rows={3}defaultValue={f.description||''}/></label>
    <label>{say('اللي اتعمل وقتها (إسعاف، مستشفى…)','Immediate action (first aid, hospital…)')}<textarea name="immediateAction"maxLength={1000}rows={2}defaultValue={f.immediateAction||''}/></label>
    <label>{say('الإجراء التصحيحي عشان ماتتكررش','Corrective action to prevent it')}<textarea name="correctiveAction"maxLength={1000}rows={2}defaultValue={f.correctiveAction||''}/></label>
    <div className="form-grid">
     <label>{say('مسؤول الإجراء','Action owner')}<input name="ownerName"maxLength={120}defaultValue={f.ownerName||''}/></label>
     <label>{say('ميعاد تنفيذ الإجراء','Action due date')}<input name="dueOn"type="date"defaultValue={f.dueOn||''}/></label>
     <label>{say('أيام غياب بسببها','Days lost')}<input name="lostDays"type="number"min="0"max="3650"defaultValue={f.lostDays??0}/></label>
     <label>{say('تاريخ إبلاغ التأمينات','Reported to social insurance on')}<input name="insuranceReportedOn"type="date"defaultValue={f.insuranceReportedOn||''}/></label>
    </div>
    <div className="safety-buttons"><button className="button primary"disabled={busy}>{busy?<LoaderCircle className="spin"size={16}/>:<CheckCheck size={16}/>}{say('حفظ','Save')}</button><button type="button"className="button"onClick={()=>setEdit(null)}>{say('إلغاء','Cancel')}</button></div>
   </form>
  </div></div>}
 </section>
}
