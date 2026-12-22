'use client';
import {useEffect,useState,useRef} from 'react';
import {getClient} from '../lib/client';
import type {Snapshot,Lang} from '../lib/types';
import {kinds as label,groups,chart,fillTemplate,stageList,type PeopleData,type CaseRow,type Detail,type Candidate} from '../lib/people-five';
import EmployeeCustody from './employee-custody';
type Fields=Record<string,unknown>;
const sections:Record<string,string>={org:'الهيكل التنظيمي',service:'دورة العمل',custody:'العُهد',docs:'المستندات والمزايا',performance:'الأداء والتدريب',hiring:'التوظيف'};
const errors:Record<string,string>={FORBIDDEN:'ليس لديك صلاحية لتنفيذ الإجراء.',MANAGER_CYCLE:'لا يمكن ربط المدير بموظف تابع له بشكل دائري.',INVALID_UNIT:'راجع القسم والفريق والوصف الوظيفي.',SIGN_REQUIRED:'بانتظار توقيع الموظف.',CLEARANCE_BLOCKED:'مطلوب إخلاء طرف موقّع بعد الطلب وإرجاع كل العُهد.',INVALID_STAGE:'راجع تسلسل المقابلات.',STALE_APPLICATION:'تغيّرت حالة المرشح. حدّث البيانات.',INVALID_BONUS:'راجع قيمة الحافز ودرجة المدير.',MANAGER_REQUIRED:'التقييم يحتاج درجة من المدير المباشر.',MONTH_CLOSED:'شهر الحافز مقفول.',DUPLICATE_EMPLOYEE:'البريد مسجّل بالفعل.',PLAN_LIMIT:'وصلت لحد الموظفين في باقتك.',DETAIL_REQUIRED:'أكمل تفاصيل المرحلة قبل الحفظ.',INVALID_BRANCH:'اختَر الفرع.',GOAL_REQUIRED:'أدخل قيمة مستهدفة أكبر من صفر.',DATES_REQUIRED:'أدخل تاريخ البداية والنهاية.',BODY_REQUIRED:'أضف التفاصيل أولًا.'};
export default function PeopleFive({s,lang,day,logo,reload}:{s:Snapshot;lang:Lang;day:string;logo:string;reload:()=>Promise<void>}){
 const [data,set]=useState<PeopleData>(),[tab,go]=useState('org'),[person,pick]=useState(''),[kind,choose]=useState(''),[pending,lock]=useState(false),[msg,tell]=useState(''),[filter,search]=useState(''),[status,stage]=useState(''),[detail,inspect]=useState<Detail>(),[dept,department]=useState(''),[body,write]=useState('');
 const working=useRef(false),banner=useRef<HTMLParagraphElement>(null);
 const tenant=s.company.id;
 async function rpc(op:string,p:Fields={}){
 const res=await getClient()!.rpc('hodoory_people',{t:tenant,op,p}).abortSignal(AbortSignal.timeout(24000));
 if(res.error)throw Error(res.error.message);return res.data
 }
 async function load(){
 const d:PeopleData=await rpc('view');set(d);pick(prev=>d.staff.some(x=>x.id===prev)?prev:d.me||d.staff[0]?.id||'')
 }
 async function act(fn:()=>Promise<void>){
 if(working.current)return;working.current=true;lock(true);tell('');
 try{await fn()}catch(e){tell(errors[(e as Error).message]||'تعذر التنفيذ. راجع البيانات والصلاحيات ثم حدّث القائمة.');banner.current?.scrollIntoView({block:'nearest'})}finally{working.current=false;lock(false)}
 }
 useEffect(()=>{void act(load)},[]);
 const save=async(op:string,p:Fields,form?:HTMLFormElement)=>{
 await rpc(op,p);form?.reset();write('');inspect(undefined);await load();
 if(['hire','award','archive','decide'].includes(op))await reload();
 tell('تم الحفظ');banner.current?.scrollIntoView({block:'nearest'})
 };
 const button=(title:string,action:()=>Promise<void>,main=false)=><button type="button" className={'button'+(main?' primary':'')} disabled={pending} onClick={()=>void act(action)}>{title}</button>;
 const submit=(op:string,extra:Fields={},question?:string)=>(ev:React.FormEvent<HTMLFormElement>)=>{
 ev.preventDefault();if(question&&!confirm(question))return;
 const el=ev.currentTarget,fields:Fields=Object.fromEntries([...new FormData(el)].filter(([,v])=>String(v).trim()!==''));
 if(fields.interview)fields.interview=new Date(String(fields.interview)).toISOString();
 void act(()=>save(op,{...fields,...extra},el))
 };
 const valid=(title:string)=><button type="submit" className="button primary" disabled={pending}>{title}</button>;
 const notice=<p role="status" ref={banner}>{pending?'جارٍ التنفيذ…':msg}</p>;
 if(!data)return <div className="people5">{notice}{!pending&&button('إعادة المحاولة',load)}</div>;
 const d=data,who=d.staff.find(x=>x.id===person),org=who?.org;
 const name=(id?:string)=>d.staff.find(x=>x.id===id)?.name||'—',unit=(id?:string)=>d.units.find(x=>x.id===id)?.name||'—';
 const people=(exclude?:string)=>d.staff.filter(x=>x.id!==exclude).map(x=><option key={x.id} value={x.id}>{x.name}</option>);
 const branches=<label>الفرع<select name="branch" required defaultValue=""><option value="">اختر الفرع</option>{s.branches.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>;
 const area=(title:string,required=false)=><label>{title}<textarea name="body" maxLength={10000} required={required}/></label>;
 const options=(codes:string[])=>codes.map(k=><option key={k} value={k}>{label[k]}</option>);
 const units=(k:string)=>d.units.filter(x=>x.kind===k).map(x=><option key={x.id} value={x.id}>{x.name}</option>);
 const input=(n:string,t:string,required=false,type='text')=><label>{t}<input type={type} name={n} required={required} maxLength={160}/></label>;
 const number=(n:string,t:string,required=false,max=10000000)=><label>{t}<input name={n} type="number" min="0" max={max} step={n==='score'?'1':'.01'} required={required}/></label>;
 async function pdf(title:string,employee:string,text:string,signature?:CaseRow['signature']){
 const {exportReportPDF}=await import('../lib/report-export');
 const rows=(text.match(/[^\n]{1,100}/gu)||[]).map(x=>[x]);
 await exportReportPDF({title,headers:['التفاصيل'],rows,summary:[{label:'الاسم',value:employee}],currency:s.company.policy.currency,notes:signature?['إقرار داخل حضوري · '+signature.name+' · '+new Date(signature.at).toLocaleString('ar-EG'),signature.sha256]:[]},
 {company:s.company.name,logo,lang:'ar',from:day,to:day,generatedAt:new Date().toISOString(),filters:employee})
 }
 const selectStaff=<label>الموظف<select value={person} onChange={ev=>{pick(ev.target.value);choose('');write('');department('')}}>{people()}</select></label>;
 function organization(){
 return <>
 <div className="hr5-tree">{chart(d.staff).map(({member:a,depth})=><button key={a.id} type="button" aria-pressed={a.id===person} style={{marginInlineStart:Math.min(depth,6)*16}} onClick={()=>{pick(a.id);department('')}}>
 <strong>{depth?'↳ ':''}{a.name}</strong> · {a.org?.job?unit(a.org.job):a.title} <small>{unit(a.org?.department)} · {unit(a.org?.team)} · {unit(a.org?.level_id)}</small>
 </button>)}</div>
 <details><summary>دليل الوظائف والوحدات</summary>{d.units.map(x=><article key={x.id}><b>{label[x.kind]} · {x.name}</b><p>{x.description}</p>
 {d.admin&&<details><summary>تعديل</summary><form onSubmit={submit('unit',{id:x.id,kind:x.kind,department:x.parent})}><input aria-label="الاسم" required name="title" defaultValue={x.name}/><textarea name="body" defaultValue={x.description}/>{valid('تحديث')}</form></details>}</article>)}</details>
 {d.admin&&<><details><summary>إضافة قسم أو فريق أو وظيفة أو درجة أو مركز تكلفة</summary>
 <form onSubmit={submit('unit')}><label>النوع<select name="kind">{options(['department','team','job','level','cost'])}</select></label>
 {input('title','الاسم',true)}<label>القسم التابع له الفريق<select name="department"><option value="">بدون</option>{units('department')}</select></label>
 {area('الوصف والمسؤوليات')}{valid('إضافة للوحدات')}</form></details>
 <details><summary>تسكين {name(person)} وتحديد المدير</summary><form key={person} onSubmit={submit('assign',{employee:person})}>
 <label>المدير المباشر<select name="manager" defaultValue={org?.manager||''}><option value="">بدون</option>{people(person)}</select></label>
 <label>القسم<select name="department" defaultValue={org?.department||''} onChange={ev=>department(ev.target.value)}><option value="">بدون</option>{units('department')}</select></label>
 <label>الفريق<select name="team" key={dept} defaultValue={org?.team||''}><option value="">بدون</option>{d.units.filter(x=>x.kind==='team'&&x.parent===(dept||org?.department)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
 {(['job','level','cost'] as const).map(k=><label key={k}>{label[k]}<select name={k} defaultValue={org?.[k==='level'?'level_id':k]||''}><option value="">بدون</option>{units(k)}</select></label>)}
 {valid('حفظ التسكين')}</form></details></>}
 {d.owner&&<details><summary>صلاحيات الأقسام والفرق</summary>
 <form onSubmit={submit('scope',{employee:person,status:'grant'})}><label>القسم أو الفريق<select name="department" required>{units('department')}{units('team')}</select></label><label>الصلاحية<select name="kind">{options(['people','performance'])}</select></label>{valid('منح الصلاحية')}</form>
 {d.rights.filter(g=>g.employee===person).map(g=><p key={g.unit+g.scope}>{unit(g.unit)} · {label[g.scope]} {button('سحب',()=>save('scope',{employee:person,department:g.unit,kind:g.scope,status:'revoke'}))}</p>)}</details>}
 </>
 }
 const allowed=(groups[tab]||[]).filter(k=>d.admin||tab==='performance'&&who?.performance&&person!==d.me||who?.people&&['probation','onboard','clearance'].includes(k)||person===d.me&&['resign','transfer','change'].includes(k));
 const current=allowed.includes(kind)?kind:allowed[0],metric=(k:string)=>['monthly','quarterly','kpi'].includes(k);
 function creator(){
 if(!current||!who)return null;
 return <details><summary>إضافة · {who.name}</summary>
 <form key={person+current} onSubmit={submit('create',{employee:person,kind:current})}>
 <label>نوع الإجراء<select value={current} onChange={e=>{choose(e.target.value);write('')}}>{options(allowed)}</select></label>
 {input('title',current==='change'?'المسمى الجديد':'العنوان',true)}
 {current==='transfer'&&branches}
 {['experience','letter','warning','contract','clearance'].includes(current)&&<label>استخدام نموذج<select value="" onChange={e=>{const tpl=d.cases.find(x=>x.id===e.target.value);if(tpl)write(fillTemplate(tpl.body,s.company.name,who!,day))}}><option value="">نص مخصص</option>{d.cases.filter(x=>x.kind==='template').map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}
 {current==='template'&&<small>{'المتغيرات المتاحة {{الشركة}}، {{الموظف}}، {{الوظيفة}}، {{التاريخ}}'}</small>}
 <label>التفاصيل<textarea name="body" value={body} onChange={e=>write(e.target.value)} maxLength={10000} required/></label>
 {input('starts','من',metric(current)||['contract','probation'].includes(current),'date')}{input('until','إلى',metric(current)||['contract','probation'].includes(current),'date')}
 {metric(current)&&number('target','القيمة المستهدفة',true)}
 {d.admin&&number('amount',metric(current)?'الحد الأقصى للحافز عند تقييم 100%':'القيمة إن وجدت')}
 {valid('تسجيل الإجراء')}</form></details>
 }
 function card(x:CaseRow){
 const subject=d.staff.find(a=>a.id===x.employee),open=x.status==='open',goal=metric(x.kind),doc=['contract','letter','experience','warning','clearance'].includes(x.kind);
 const manage=d.admin||tab==='performance'&&subject?.performance||x.kind==='onboard'&&subject?.people;
 const id=x.id;
 return <article key={id}>
 <small>{label[x.kind]} · {name(x.employee)} · {label[x.status]}</small>
 <h3>{x.title}</h3><p className="hr5-text">{x.body}</p>
 <p>{x.starts} {x.until_date&&' حتى '+x.until_date} {s.branches.find(a=>a.id===x.branch)?.name}</p>
 {!!x.target&&<p>المستهدف {x.target}</p>}
 {!!x.amount&&<p>{goal?'سقف الحافز':'القيمة'} {x.amount} {s.company.policy.currency}</p>}
 {x.decision&&<p>{x.status==='awarded'?'الحافز المضاف':'القرار'} · {x.decision}</p>}
 {x.signature&&<small>إقرار إلكتروني من {x.signature.name} · {new Date(x.signature.at).toLocaleString('ar-EG')} · {x.signature.sha256}</small>}
 {doc&&button('تنزيل PDF',()=>pdf(x.title,name(x.employee),[x.body,x.starts,x.until_date,x.amount!=null?x.amount+" "+s.company.policy.currency:""].filter(Boolean).join("\n"),x.signature))}
 {doc&&open&&x.employee===d.me&&!x.signature&&button('توقيع إلكتروني',async()=>{if(confirm('توقيع إقرار بحسابك على النص الحالي؟'))await save('sign',{id,confirm:true})},true)}
 {x.reviews.map((a,j)=><p key={j}>{label[a.kind]} · {a.score}/100 · {a.note}</p>)}
 {goal&&open&&x.canScore&&<form onSubmit={submit('score',{id})}>{number('score','تقييم '+label[x.canScore],true,100)}{area('الملاحظات',true)}{valid('حفظ التقييم')}</form>}
 {goal&&open&&x.employee!==d.me&&subject?.performance&&<form onSubmit={submit('invite',{id})}><label>تقييم 360°<select name="manager" required>{people(x.employee)}</select></label>{valid('دعوة زميل')}</form>}
 {open&&manage&&(d.owner||x.employee!==d.me)&&<div>
 {(d.owner||!['transfer','change'].includes(x.kind))&&button('اعتماد',async()=>{if(confirm('اعتماد '+x.title+' وتنفيذ الإجراء؟'))await save('decide',{id,status:'done'})},true)}
 {button('رفض',async()=>{const reason=prompt('سبب الرفض')?.trim();if(reason)await save('decide',{id,status:'rejected',body:reason})})}</div>}
 {d.owner&&x.status==='done'&&goal&&!!x.amount&&button('إضافة الحافز للراتب',async()=>{if(confirm('إضافة نسبة تقييم المدير من سقف الحافز لشهر '+x.until_date?.slice(0,7)+'؟'))await save('award',{id,confirm:true})})}
 {d.owner&&x.status==='done'&&['terminate','resign'].includes(x.kind)&&button('إنهاء الخدمة بعد إخلاء الطرف',async()=>{if(confirm('تعطيل حساب '+name(x.employee)+'؟'))await save('archive',{id,confirm:true})})}
 </article>
 }
 async function download(id:string){
 const r=await getClient()!.functions.invoke('careers-cv',{body:{action:'download',tenant,id}});if(r.error||!r.data?.pdf)throw Error(lang==='ar'?'تعذّر تحميل السيرة الذاتية.':'Could not download the CV.');const pdf:string=r.data.pdf;
 const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(pdf),c=>c.charCodeAt(0))],{type:'application/pdf'}));
 const a=document.createElement('a');a.href=url;a.download='CV-'+id+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 function application(a:Detail){
 const {id,revision}=a,next=stageList[stageList.indexOf(a.stage)+1];
 return <article key={id}><h3>{a.name} · {label[a.stage]}</h3><p>{a.email}</p><p className="hr5-text">{a.resume}</p>
 {a.pdf&&button('تحميل السيرة الذاتية',()=>download(id))}
 {a.interview&&<p>المقابلة · {new Date(a.interview).toLocaleString()}</p>}
 {a.score!=null&&<p>الدرجة {a.score}/100</p>}
 {a.offer&&<><p className="hr5-text">{a.offer}</p>{button('تنزيل عرض العمل',()=>pdf('عرض عمل',a.name,a.offer))}</>}
 {a.history.map((h,i)=><p key={i}>{new Date(h.at).toLocaleString()} · {label[h.details.status||'']} {h.details.notes}</p>)}
 {next==='hired'?d.owner&&<form onSubmit={submit('hire',{id,revision,confirm:true},'إنشاء ملف موظف بالفرع والوظيفة وبدء الاستقبال؟')}>{number('amount','الراتب',true)}{number('leave','رصيد الإجازات')}{number('permissions','رصيد الأذونات')}{valid('تعيين الموظف')}</form>:next&&<form onSubmit={submit('stage',{id,revision,status:next})}>
 <label>التصنيف<input name="category" defaultValue={a.category||''} maxLength={80}/></label>
 {area(next==='accepted'?'توثيق قبول المرشح للعرض':'ملاحظات المرحلة',true)}
 {next==='interview'&&input('interview','موعد المقابلة بالتوقيت المحلي',true,'datetime-local')}
 {next==='evaluated'&&number('score','التقييم',true,100)}
 {next==='offer'&&<label>نص العرض<textarea name="offer" maxLength={10000} required/></label>}
 {valid('حفظ · '+label[next])}</form>}
 {next&&button('رفض المرشح',async()=>{const reason=prompt('سبب الرفض')?.trim();if(reason)await save('stage',{id,revision,status:'rejected',body:reason,category:a.category})})}
 </article>
 }
 function hiring(){
 const url='/careers/?company='+tenant;
 return <><a href={url} target="_blank" rel="noreferrer">صفحة التوظيف العامة ↗</a>
 {button('نسخ الرابط',async()=>{await navigator.clipboard.writeText(location.origin+url);tell('تم النسخ')})}
 <form onSubmit={submit('publish')}>{input('title','الوظيفة الشاغرة',true)}{branches}{area('وصف الوظيفة',true)}{valid('نشر الوظيفة')}</form>
 {d.jobs?.map(j=><details key={j.id}><summary>{j.title} · {j.active?'متاحة':'مغلقة'}</summary><p>{j.description}</p>{button(j.active?'إغلاق':'إعادة فتح',()=>save('vacancy',{id:j.id,active:!j.active}))}</details>)}
 <h3>المتقدمون</h3><input aria-label="بحث" placeholder="الاسم أو التصنيف أو الوظيفة" value={filter} onChange={e=>search(e.target.value)}/>
 <select aria-label="مرحلة التقديم" value={status} onChange={e=>stage(e.target.value)}><option value="">كل المراحل</option>{options([...stageList,'rejected'])}</select>
 {d.candidates?.map(a=>{
 const title=d.jobs?.find(j=>j.id===a.vacancy)?.title||'';
 if(status&&status!==a.stage||![a.name,a.category,title].join(' ').toLowerCase().includes(filter.toLowerCase()))return null;
 return <div key={a.id}>{button([a.name,title,label[a.stage],a.category].filter(Boolean).join(' · '),async()=>inspect({...a,...await rpc('candidate',{id:a.id})}))}{detail?.id===a.id&&application(detail)}</div>
 })}</>
 }
 const rows=d.cases.filter(x=>groups[tab]?.includes(x.kind)&&(x.employee===person||x.kind==='template'));
 return <section className="people5" dir="rtl"><h2>شؤون الموظفين</h2>
 <div className="hr5-tabs">{Object.entries(sections).filter(([k])=>d.admin||!['custody','hiring'].includes(k)).map(([k,v])=><button key={k} type="button" aria-pressed={k===tab} onClick={()=>{go(k);choose('');write('');inspect(undefined);tell('')}}>{v}</button>)}{button('تحديث',load)}</div>
 {notice}
 {tab==='hiring'?d.admin&&hiring():tab==='custody'?d.admin&&<EmployeeCustody state={s} lang={lang} review={false}/>:<>
 {selectStaff}
 {tab==='org'?organization():<div key={tab+person}>
 {tab==='performance'&&d.cases.filter(x=>metric(x.kind)&&x.canScore&&x.status==='open'&&x.employee!==person&&!x.reviews.some(r=>r.kind===x.canScore)).map(x=><div key={x.id}>{button('بانتظار تقييمي · '+name(x.employee)+' · '+x.title,async()=>{pick(x.employee);write('')})}</div>)}
 {creator()}{rows.length?rows.map(card):<p>لا توجد سجلات متاحة للموظف هنا.</p>}</div>}</>}
 </section>
}
