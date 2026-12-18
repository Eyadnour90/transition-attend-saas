import {useState,useEffect} from 'react';
import {getClient} from '../lib/client';
import type {Snapshot,RecordRow,Notice} from '../lib/types';
import {flexibleSchedule} from '../lib/flexible-hours';
type Info={enabled:boolean;rights:string[];assigned:Record<string,string[]>;items:{name:string;id:string;start:string;end:string;kind:string;minutes:number;reason:string;note?:string}[]};
export function ReviewChain({s,ar,refresh}:{s:Snapshot;ar:boolean;refresh:()=>Promise<void>}){
 const t=(a:string,b:string)=>ar?a:b;
 const [info,set]=useState<Info>(),[msg,note]=useState(''),[busy,lock]=useState(false),[person,pick]=useState('');
 const role=s.me.role,owner=role==='owner';
 const targets=s.employees.filter(e=>e.active&&(owner?['hr','manager'].includes(e.role):role==='hr'?e.role==='manager':role==='manager'&&e.role==='employee'&&e.branchId===s.me.branchId));
 const labels:Record<string,string>={arrival:t('تأخير','Late arrival'),departure:t('انصراف','Early departure'),remote:t('عمل عن بُعد','Remote'),mission:t('مأمورية','Mission')};
 async function run(act='list',p:Record<string,unknown>={}){
 lock(true);note('');
 try{
 const res=await getClient()!.rpc('hodoory_reviews',{co:s.company.id,act,p});
 if(res.error)throw res.error;
 set(res.data);if(act!=='list'){note(t('تم الحفظ','Saved'));await refresh()}
 }catch(e){note((e as Error).message==='CUSTOM_ROUTE'?t('الشركة لها مسار تصديق خاص','This company has a custom workflow'):t('تعذّر التنفيذ. تحقق من صلاحياتك وتعيين مدير مفوض لكل نوع في كل فرع.','Check permissions and manager coverage for every type and branch.'))}finally{lock(false)}
 }
 useEffect(()=>{void run()},[s.company.id]);
 return <section className="guide"><h3>{t('مسار التصديق والتفويض','Endorsements and delegation')}</h3>
 {role!=='employee'&&<p>{t('مراجع الفريق إن وُجد، ثم مدير الفرع، ثم الموارد البشرية المفوّضة، ثم صاحب الصلاحية النهائية. يمكنك تفويض ما تملكه فقط.','Team reviewer if assigned, branch manager, delegated HR, then final approval. Only granted actions can be delegated.')}</p>}
 {info&&role!=='employee'&&<><p>{info.enabled?t('التصديق متعدد المراحل مفعّل','Multi-stage review on'):t('التصديق متعدد المراحل غير مفعّل','Optional review off')}</p>
 {targets.length>0&&info.rights.length>0&&<form key={person+JSON.stringify(info.assigned)} onSubmit={e=>{e.preventDefault();void run('set',{employee:person,rights:new FormData(e.currentTarget).getAll('rights')})}}>
 <select required value={person} onChange={e=>pick(e.target.value)} aria-label={t('المفوّض','Reviewer')}><option value="">{t('اختر من تفوّضه','Choose reviewer')}</option>{targets.map(e=><option key={e.id} value={e.id}>{e.name} · {s.branches.find(b=>b.id===e.branchId)?.name} · {e.role}</option>)}</select>
 {person&&<div className="guide-actions">{info.rights.map(k=><label key={k}><input type="checkbox" name="rights" value={k} defaultChecked={info.assigned[person]?.includes(k)}/>{labels[k]}</label>)}<button disabled={busy} className="button primary">{t('حفظ التفويض','Save delegation')}</button></div>}
 </form>}
 {owner&&<button className="button" disabled={busy} onClick={()=>{if(confirm(t('تأكد من تسجيل دخول مدير مفوض بكل الأنواع في كل فرع. عند الإيقاف يمكن للمالك مراجعة الطلبات المتبقية.','Assign all types to branch managers first. Pending items can be released by the owner after disabling.')))void run('policy',{enabled:!info.enabled})}}>{info.enabled?t('إيقاف التصديق المتعدد','Disable stages'):t('تفعيل التصديق المتعدد','Enable stages')}</button>}</>}
 <button disabled={busy} className="button" onClick={()=>run()}>{t('تحديث','Refresh')}</button><p role="status">{msg}</p>
 {info?.items.map(x=><form className="guide" key={x.id} onSubmit={e=>{e.preventDefault();const a=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;void run(a.value,{id:x.id,reason:new FormData(e.currentTarget).get('reason')})}}>
 <b>{x.name} · {labels[x.kind]}</b><p>{x.start} — {x.end} {['arrival','departure'].includes(x.kind)?Math.floor(x.minutes/60)+':'+String(x.minutes%60).padStart(2,'0'):''}</p><p>{x.reason}</p><p>{x.note}</p>
 <textarea required maxLength={500} name="reason" placeholder={t('سبب القرار','Decision reason')}/>
 <div className="guide-actions"><button disabled={busy} className="button primary" value="pass">{t('تصديق وإرسال','Endorse and send')}</button><button disabled={busy} className="button" value="reject">{t('رفض','Reject')}</button></div></form>)}
 {info&&!info.items.length&&<p>{t('لا توجد طلبات تنتظر تصديقك','No endorsements pending')}</p>}</section>
}
export function NoticeCenter({items,ar,mark}:{items:Notice[];ar:boolean;mark:(id:string)=>Promise<void>}){
 const t=(a:string,b:string)=>ar?a:b;
 const [rows,set]=useState(items),[filter,select]=useState('all'),[err,error]=useState(false);
 const groups={all:t('الكل','All'),unread:t('غير مقروء','Unread'),important:t('مهم','Important'),clock:t('الحضور','Attendance'),finance:t('ماليات','Finance'),requests:t('الطلبات','Requests'),other:t('أخرى','Other')};
 function category(n:Notice){return /تذكير الحضور|الانصراف|يُسجل|check.in|check.out/i.test(n.title)?'clock':/راتب|خصم|سلفة|payroll|loan|waiver/i.test(n.title)?'finance':/طلب|مراجع|جهاز|request|review/i.test(n.title)?'requests':'other'}
 const important=(n:Notice)=>/رفض|لم يُسجل|خصم|جهاز|فشل|انتهاء|missing|failed|device|rejected|expir/i.test(n.title);
 const visible=rows.filter(n=>filter==='all'||(filter==='unread'?!n.read:filter==='important'?important(n):category(n)===filter));
 return <div className="guide"><div className="guide-actions">{Object.entries(groups).map(([k,name])=><button key={k} className={'button small '+(filter===k?'primary':'')} onClick={()=>select(k)}>{name} {k==='unread'?rows.filter(n=>!n.read).length:''}</button>)}</div>
 {err&&<p role="alert">{t('تعذّر تحديث حالة القراءة','Could not update status')}</p>}
 {!visible.length&&<p>{t('لا توجد إشعارات هنا','No notifications here')}</p>}
 {visible.map(n=><div className={'notice-item '+(!n.read?'unread':'')} key={n.id}><small>{groups[category(n)]} · {new Date(n.at).toLocaleString(ar?'ar-EG':'en-GB')}</small><b>{important(n)?'● ':''}{n.title}</b><p>{n.body}</p>{!n.read&&<button className="button small" onClick={async()=>{try{error(false);await mark(n.id);set(old=>old.map(x=>x.id===n.id?{...x,read:true}:x))}catch{error(true)}}}>{t('تحديد كمقروء','Mark as read')}</button>}</div>)}</div>
}
export function PayDay({s,r,ar}:{s:Snapshot;r:RecordRow;ar:boolean}){
 const t=(a:string,b:string)=>ar?a:b,wd=new Date(r.day+'T12:00Z').getUTCDay();
 const permissions=s.requests.filter(x=>x.employeeId===r.employeeId&&x.start<=r.day&&x.end>=r.day&&['arrival','departure','leave','remote','mission'].includes(x.kind)&&(!x.weekdays?.length||x.weekdays.includes(wd))&&x.status!=='cancelled');
 const w=s.waiverRequests?.find(x=>x.recordId===r.id);
 return <span style={{display:'grid',textAlign:'start',gap:4}}><b>{r.day} · {r.inTime||t('غياب','Absent')} — {r.outTime||'…'}</b>
 {r.policy&&<small>{t('الدوام','Shift')} {r.policy.start} — {flexibleSchedule(r.policy,r.inTime).expectedOutTime} · {t('السماح','Grace')} {r.policy.grace} {t('د','min')}</small>}
 <small>{t('التأخير المحسوب','Counted delay')} {r.lateMinutes||0} {t('دقيقة','min')} · {t('إضافي','Overtime')} {r.overtime||0} {s.company.policy.currency||'EGP'} {r.overtime>0&&!r.overtimeApproved?t('غير معتمد','Unapproved'):''}</small>
 {permissions.map(x=><small key={x.id}>{({arrival:t('إذن حضور','Arrival'),departure:t('إذن انصراف','Departure'),remote:t('عمل عن بعد','Remote'),leave:t('إجازة','Leave'),mission:t('مأمورية','Mission')} as Record<string,string>)[x.kind]} {['arrival','departure'].includes(x.kind)?Math.floor(x.minutes/60)+':'+String(x.minutes%60).padStart(2,'0'):''} · {x.status==='approved'?t('معتمد','Approved'):x.status==='rejected'?t('مرفوض','Rejected'):t('لم يُعتمد بعد','Not yet approved')}</small>)}
 {w&&<small>{t('التظلم','Grievance')} · {w.status==='approved'?t('مقبول','Approved'):w.status==='rejected'?t('مرفوض','Rejected'):t('قيد المراجعة','Under review')}</small>}
 </span>
}
