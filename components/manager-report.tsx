'use client';
import {useState,useEffect,useRef,useMemo} from 'react';
import {getClient} from '../lib/client';
import {insights,type Digest} from '../lib/manager-report';
import type {Snapshot} from '../lib/types';

async function fetchManager(t:string,report=false){
 const r=await getClient()!.rpc('hodoory_manager',{t,report}).abortSignal(AbortSignal.timeout(20000));
 if(r.error)throw r.error;return r.data
}
export function useManagerAccess(s:Snapshot|null,hidden:boolean,finance=false){
 const role=s?.me.role,key=!hidden&&s&&(role==='owner'||role==='hr')?s.company.id+':'+s.me.id+':'+role:'';
 const [access,set]=useState<{key:string;allowed:boolean;readers:string[]}>();
 useEffect(()=>{
 if(!s||!key){set(undefined);return}
 let active=true;
 const load=()=>(finance?fetchFinanceAccess(s.company.id):fetchManager(s.company.id)).then(v=>{if(active)set({...v,key})}).catch(()=>{if(active)set(undefined)});
 void load();window.addEventListener('focus',load);const timer=setInterval(load,60000);
 return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load)}
 },[key,s,finance]);
 return {visible:!!key&&(role==='owner'||access?.key===key&&access.allowed),readers:access?.key===key?access.readers:undefined}
}
async function fetchFinanceAccess(t:string){
 const r=await getClient()!.rpc('hodoory_finance_access',{t,m:null}).abortSignal(AbortSignal.timeout(15000));
 if(r.error)throw r.error;return r.data
}
export function FinanceGrant({granted,ar}:{granted?:boolean;ar:boolean}){
 const [choice,set]=useState<boolean>(),dialog=useRef<HTMLDialogElement>(null);
 return <fieldset className="guide finance-grant"><legend>{ar?'المراجعة والتوقعات المالية · خاصة بالمالك':'Financial audit and forecasts · owner only'}</legend>
 <p>{ar?'مستقلة عن المدير الذكي وعن تحديد الكل. تتيح قراءة النتائج المالية ومحاكاة السيناريوهات وتصدير التقارير. لا تمنح تعديل الرواتب أو اعتمادها.':'Separate from Smart manager and Select all. Allows viewing, exporting and simulating only.'}</p>
 <label><input type="checkbox" disabled={granted===undefined} checked={choice??granted??false} onChange={e=>{if(e.target.checked)dialog.current?.showModal();else set(false)}}/>{ar?'السماح بقراءة المراجعة والتوقعات المالية':'Allow financial audit and forecast access'}</label>
 {granted===undefined&&<p role="alert">{ar?'الصلاحية غير متاحة الآن. حدّث الصفحة وأعد فتح الملف.':'Refresh and reopen the employee file.'}</p>}
 {choice!==undefined&&choice!==granted&&<input type="hidden" name="financeAccess" value={choice?'confirm_financial_read_only':'revoke'}/>}
 <dialog ref={dialog} className="manager-warning" aria-labelledby="finance-grant-title" onCancel={()=>set(false)}>
 <h3 id="finance-grant-title">{ar?'انتبه، دي بيانات مالية خاصة بصاحب الشركة':'Sensitive owner financial data'}</h3>
 <p>{ar?'لو وافقت وحفظت، موظف الـHR ده هيقدر يشوف رواتب الموظفين والخصومات وتكلفة كل الفروع، ويصدّر نتائج المراجعة والتوقعات. سحب الصلاحية لاحقًا لا يمسح الملفات اللي نزّلها. هل توافق؟':'Saving this permission exposes salaries, deductions and costs across all branches and enables report downloads. Revoking access cannot recall downloaded files. Continue?'}</p>
 <button type="button" className="button" onClick={()=>{set(false);dialog.current?.close()}}>{ar?'إلغاء ومواصلة الخصوصية':'Keep private'}</button>
 <button type="button" className="button warn-confirm" onClick={()=>{set(true);dialog.current?.close()}}>{ar?'أوافق على الاطلاع المالي':'Allow financial access'}</button>
 </dialog></fieldset>
}
export function ManagerGrant({granted,ar}:{granted?:boolean;ar:boolean}){
 const [choice,set]=useState<boolean>(),dialog=useRef<HTMLDialogElement>(null);
 return <fieldset className="guide"><legend>{ar?'المدير الذكي · للمالك فقط افتراضيًا':'Smart manager · owner only by default'}</legend>
 <p>{ar?'صلاحية مستقلة عن تحديد الكل. تعرض تحليلات الموظفين والفروع والطلبات وشؤون الفريق في الشركة كلها. لا تمنح تعديلًا أو اعتمادًا.':'Separate from Select all. Company-wide employee, branch, request and HR insights. Read only.'}</p>
 <label><input type="checkbox" disabled={granted===undefined} checked={choice??granted??false} onChange={e=>{if(e.target.checked)dialog.current?.showModal();else set(false)}}/>{ar?'السماح للـHR بقراءة المدير الذكي':'Grant HR read access'}</label>
 {granted===undefined&&<p role="alert">{ar?'تعذر التحقق من الصلاحية. افتح الملف مجددًا بعد التحديث.':'Refresh before changing access.'}</p>}
 {choice!==undefined&&choice!==granted&&<input type="hidden" name="managerAccess" value={choice?'confirm_read_only':'revoke'}/>}
 <dialog ref={dialog} className="manager-warning" aria-labelledby="manager-grant-title" onCancel={()=>set(false)}>
 <h3 id="manager-grant-title">{ar?'خلي بالك، التقرير ده خاص بيك كصاحب الشركة':'Owner-only report'}</h3>
 <p>{ar?'الموظف ده هيشوف أسماء وتحليلات كل الفروع، منها الغياب والأداء والعقود والتوظيف. هل توافق على منحه القراءة فقط عند الحفظ؟':'This exposes company-wide names, attendance, performance, contract and hiring insights. Allow read-only access on save?'}</p>
 <button type="button" className="button" onClick={()=>{set(false);dialog.current?.close()}}>{ar?'لا، خليه خاص بيا':'Keep private'}</button>
 <button type="button" className="button warn-confirm" onClick={()=>{set(true);dialog.current?.close()}}>{ar?'أوافق على القراءة فقط':'Allow read only'}</button>
 </dialog></fieldset>
}
export default function ManagerReport({tenant,owner}:{tenant:string;owner:boolean}){
 const [data,set]=useState<Digest>(),[fail,error]=useState(false),[q,search]=useState(''),[group,filter]=useState(''),[urgent,limit]=useState(false),[page,move]=useState(0),[version,bump]=useState(0);
 useEffect(()=>{let alive=true;error(false);set(undefined);fetchManager(tenant,true).then(v=>{if(alive)set(v)}).catch(()=>{if(alive)error(true)});return()=>{alive=false}},[tenant,version]);
 const all=useMemo(()=>data?insights(data):[],[data]);
 const hits=all.filter(x=>(!group||x.group===group)&&(!urgent||x.attention)&&(!q.trim()||[x.title,x.id,...x.details].join(' ').includes(q.trim())));
 const change=()=>move(0);
 const refresh=<button type="button" className="button" onClick={()=>{change();bump(v=>v+1)}}>تحديث التقرير</button>;
 if(!data)return <div role="status">{fail?'تعذر عرض التقرير. تحقق من الاتصال وصلاحيتك.':'جارٍ قراءة سجلات الشركة…'}{fail&&refresh}</div>;
 return <section className="manager-view people5" dir="rtl">
 <section className="manager-intro"><small>{owner?'خاص بصاحب الشركة · مشاركة اختيارية للقراءة فقط':'صلاحية قراءة فقط'} · {data.date}</small>
 <h2>ملخص الشركة</h2><p>{data.summary.replace('افتح المدير الذكي للتفاصيل.','')}</p>{refresh}</section>
 <details><summary>تقارير الصباح السابقة · آخر ٣٠ تقريرًا</summary>{!data.days.length&&<p>يصل أول تقرير للمالك داخل حضوري عند أول تشغيل للمتابعة بعد ٩ صباحًا بتوقيت الشركة.</p>}
 {data.days.map(x=><article key={x.day}><b>{x.day}</b><p>{x.summary}</p></article>)}</details>
 <p>آخر أيام مكتملة حسب توقيت الشركة. الأرقام من الوقائع المسجلة فقط. الغياب يستبعد الإجازة المعتمدة والمأمورية الكاملة. نقص الخروج قد يشمل وردية ليلية. اتجاهات الطلبات حسب تاريخ التقديم بجميع الحالات. المؤشرات قد تتداخل ولا تُجمع.</p>
 <div className="manager-tools"><label>ابحث باسم موظف أو تحليل<input type="search" value={q} onChange={e=>{search(e.target.value);change()}}/></label>
 <label>المجال<select value={group} onChange={e=>{filter(e.target.value);change()}}><option value="">كل المجالات</option>{Array.from(new Set(all.map(x=>x.group))).map(g=><option key={g}>{g}</option>)}</select></label>
 <label><input type="checkbox" checked={urgent} onChange={e=>{limit(e.target.checked);change()}}/> للمراجعة فقط ({all.filter(x=>x.attention).length})</label></div>
 <strong role="status">{hits.length} من {all.length} تحليل · البحث يُظهر البطاقات المطابقة بإجماليات الشركة</strong>
 <div className="manager-grid">{hits.slice(page*12,page*12+12).map(x=><details key={x.id} className={x.attention?'needs-review':''}>
 <summary><small>{x.group} · {x.id} {x.attention?'· للمراجعة':''}</small><strong>{x.title}</strong><b>{x.value}</b><span>{x.reason}</span></summary>
 <p>{x.details.length?x.action:'لا توجد وقائع مطابقة في السجلات المتاحة.'}</p>
 <div className="manager-evidence">{x.details.map((line,i)=><div key={i}>{line}</div>)}</div>
 </details>)}</div>
 <div><button type="button" className="button" disabled={page===0} onClick={()=>move(page-1)}>السابق</button> {page+1} / {Math.max(1,Math.ceil(hits.length/12))} <button type="button" className="button" disabled={(page+1)*12>=hits.length} onClick={()=>move(page+1)}>التالي</button></div>
 </section>
}
