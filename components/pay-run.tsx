'use client';
import {useState,useRef} from 'react';
import type {Snapshot} from '../lib/types';
import {getClient} from '../lib/client';
import {groups,labels,fieldType,slip,transferRows,journal,csv,type Fields,type Run,type Line} from '../lib/pay-run';
type Props={s:Snapshot;month:string;logo:string};
const stage:Record<string,string>={draft:'مسودة',submitted:'بانتظار المراجع',reviewed:'بانتظار المالك',approved:'معتمد',returned:'مرتجع للتعديل',closed:'مقفول'};
const context=({s,month,logo}:Props)=>({company:s.company.name,logo,lang:'ar' as const,from:month+'-01',to:new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10),generatedAt:new Date().toISOString(),filters:month});
export function PayPDF({s,month,logo,name,line}:{name:string;line:Line}&Props){
 const [msg,set]=useState('');
 async function print(){
 set('جارٍ تجهيز الملف…');
 try{
 const {exportReportPDF}=await import('../lib/report-export');
 const closed=s.closedMonths.includes(month);
 await exportReportPDF({title:'مفردات مرتب · '+name+' · '+month,headers:['البند','القيمة'],rows:slip(line),currency:s.company.policy.currency,summary:[{label:'حالة المسير',value:closed?'مقفول':'مسودة غير معتمدة'},{label:'صافي المستحق',value:line.net}],notes:['التفاصيل أسفل الصافي داخلة في الإجماليات.','اعتماد مسؤول الموارد البشرية ____________________']},context({s,month,logo}));set('')
 }catch{set('تعذر تجهيز الملف')}
 }
 return <><button type="button" className="button" onClick={()=>void print()}>مفردات المرتب PDF</button><span role="status">{msg}</span></>
}
const ruleLabels={minimum:'أقل أجر تأميني',maximum:'أقصى أجر تأميني',employee:'حصة الموظف %',employer:'حصة الشركة %',fund:'الصندوق %',exemption:'الإعفاء الشخصي السنوي'};
const lists={cuts:'الحدود العليا للشرائح السنوية',rates:'نسب الشرائح % بالترتيب، بما فيها الشريحة الأخيرة',skip:'حدود الدخل لاستبعاد الشرائح الأولى بالتتابع'};
function scheduleValues(form:HTMLFormElement){
 const data=new FormData(form),settings:Record<string,number|number[]>={};
 for(const k of Object.keys(ruleLabels))settings[k]=Number(data.get(k));
 for(const k of Object.keys(lists)){
  const value=String(data.get(k)??'').trim();
  const parts=value?value.split(/[,،]/).map(s=>s.trim()):[];
  if(parts.some(x=>!/^\d+(\.\d+)?$/.test(x)))throw Error('اكتب القيم بأرقام إنجليزية وافصل بينها بفاصلة.');
  settings[k]=parts.map(Number)
 }
 return settings
}
export default function PayRun({s,month,logo,reload}:Props&{reload:()=>Promise<void>}){
 const owner=['owner','platform_owner'].includes(s.me.role),[run,set]=useState<Run>(),[who,pick]=useState(''),[busy,lock]=useState(false),[msg,tell]=useState(''),[reviewer,assign]=useState(''),[reason,note]=useState(''),dirty=useRef(false);
 const editor=useRef<HTMLFormElement>(null);
 function copy(fields:Fields){
 for(const [key,v]of Object.entries(fields)){
 const input=editor.current?.elements.namedItem(key);
 if(input instanceof HTMLInputElement)input.value=v==null?'':String(v)
 }
 dirty.current=true;tell('تم ملء الحقول. راجع القيم ثم احفظ الشهر.')
 }
 const chosen=run?.rows.find(x=>x.employee===who);
 async function rpc(op:string,args:Record<string,unknown>={}){
 const {data,error}=await getClient()!.rpc('payroll_four',{t:s.company.id,m:month,op,args}).abortSignal(AbortSignal.timeout(20000));
 if(error)throw Error(error.message);return data
 }
 async function act(fn:()=>Promise<void>){
 if(busy)return;lock(true);tell('');
 try{await fn()}catch(e){
 const code=(e as Error).message;
 tell(({FORBIDDEN:'المراجعة غير مسندة لحسابك.',STALE_PAY:'اتغيرت البيانات. حدّث المسير قبل الحفظ.',INVALID_INSURED:'راجع حدود الأجر التأميني السارية للشهر.',GRADE_RANGE:'الأجر خارج حدود الشريحة.',MONTH_CLOSED:'الشهر مقفول.',REFERENCE_REQUIRED:'أضف مرجع المخالفة أو المصروف أو الشهر السابق.',DAILY_HOURLY_CONFLICT:'ألغِ الأجر بالساعة لهذا الشهر قبل تسجيل أجر يومي.',EGP_REQUIRED:'حسابات مصر متاحة بالجنيه المصري فقط.',PAST_RULE:'اختر الشهر الحالي أو شهرًا قادمًا.',INSURANCE_CONFLICT:'فيه أجور تأمينية خارج الحدود الجديدة. راجعها قبل الحفظ.',INVALID_RULE:'راجع ترتيب الحدود والنسب. عدد النسب لازم يزيد عن عدد حدود الشرائح بواحد.',END_DATE_REQUIRED:'أدخل آخر يوم عمل.',INVALID_BANK:'راجع اسم البنك ورقم الحساب.',INVALID_DATE:'راجع تواريخ الخدمة والتغييرات.'} as Record<string,string>)[code]||(/^[\u0600-\u06ff]/.test(code)?code:'تعذر التنفيذ. راجع البيانات وحدّث المسير.'))
 }finally{lock(false)}
 }
 async function load(id=who){
 const next:Run=await rpc('view',{employee:id||null});set(next);pick(id);assign(next.reviewer||'');dirty.current=false
 }
 function canLeave(){return !dirty.current||confirm('تجاهل التعديلات غير المحفوظة؟')}
 async function change(op:string){
 if(dirty.current)throw Error('احفظ التعديلات أولًا');
 await rpc(op,{reviewer,reason,signature:run?.signature});await load();note('');tell('اتحدثت حالة المسير')
 }
 async function save(form:HTMLFormElement){
 if(!chosen)return;
 const items:Fields={};
 for(const [k,x] of new FormData(form)){
 const v=String(x).trim();if(v)items[k]=k==='tax'?true:fieldType(k)==='number'?Number(v):v
 }
 await rpc('save',{scheduleVersion:run?.schedule?.version,items,employee:who,revision:chosen.revision});dirty.current=false;
 await load();await reload();tell('تم حفظ مكونات الشهر وإعادة حساب الصافي')
 }
 async function download(kind:string){
 if(!run?.locked)throw Error('أقفل الشهر أولًا');
 const cur=s.company.policy.currency;
 const rows=kind==='journal'?journal(run,month,cur):transferRows(run,cur);
 if(kind==='xlsx'){
 const {default:Excel}=await import('exceljs/dist/exceljs.bare.min.js');
 const book=new Excel.Workbook(),sheet=book.addWorksheet('Transfers');
 sheet.addRows(rows);sheet.getColumn(4).numFmt='@';sheet.getColumn(4).width=38;
 const blob=new Blob([await book.xlsx.writeBuffer() as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 file(blob,'transfers-'+month+'.xlsx')
 }else file(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}),kind+'-'+month+'.csv')
 }
 function file(blob:Blob,name:string){const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)}
 const btn=(label:string,fn:()=>Promise<void>,disabled=false)=><button className="button" type="button" disabled={busy||disabled} onClick={()=>void act(fn)}>{label}</button>;
 return <details className="pay-run payroll-four" onToggle={ev=>{if(ev.currentTarget.open&&!run)void act(()=>load())}}>
 <summary>إدارة مسير الرواتب · {month}</summary>
 <p role="status">{busy?'جارٍ التحديث…':msg}</p>
 {btn('تحديث المسير',async()=>{if(canLeave())await load()})}
 {run&&<>
 <strong> {stage[run.stage]} · {run.rows.length} موظف</strong>
 {run.schedule&&<section key={month+'-'+run.schedule.version}>
 <p>قواعد مصر · سارية من {run.schedule.starts} · الأجر التأميني من {run.schedule.minimum} إلى {run.schedule.maximum} جنيه</p>
 {!run.locked&&month.slice(0,4)>run.schedule.starts.slice(0,4)&&<p role="alert">القواعد مرحّلة من سنة سابقة. راجع النسب والشرائح قبل اعتماد الرواتب.</p>}
 {owner&&!run.locked&&month>=(run.currentMonth||month)&&<details>
 <summary>إعدادات الضرائب والتأمينات للشركة</summary>
 <p>يبدأ السريان من أول شهر المسير المحدد ({month}) حتى التعديل التالي. لتغيير البداية اختَر شهرًا آخر من الرواتب. الحفظ يعيد حساب المسيرات المتأثرة ويتطلب إعادة مراجعتها.</p>
 <form onSubmit={ev=>{ev.preventDefault();const form=ev.currentTarget;void act(async()=>{
  if(dirty.current)throw Error('احفظ تعديلات الموظف أولًا.');
  const settings=scheduleValues(form);
  if(!confirm('اعتماد قواعد الشركة ابتداءً من '+month+' وإعادة حساب المسيرات المتأثرة؟'))return;
  await rpc('schedule',{version:run.schedule?.version,settings});await load();await reload();tell('تم حفظ القواعد للشركة من '+month)
 })}}>
 <fieldset disabled={busy}>
 {(Object.keys(ruleLabels) as (keyof typeof ruleLabels)[]).map(k=><label key={k}>{ruleLabels[k]}<input name={k} type="number" min="0" step="any" max={['employee','employer','fund'].includes(k)?100:1000000000} required defaultValue={run.schedule![k]}/></label>)}
 <p>اكتب الأرقام بالإنجليزية وافصل بفاصلة. رتّب الحدود تصاعديًا. اترك حدود الاستبعاد فارغة لإلغائها.</p>
 {(Object.keys(lists) as (keyof typeof lists)[]).map(k=><label key={k}>{lists[k]}<input dir="ltr" name={k} required={k==='rates'} defaultValue={run.schedule![k].join(', ')}/></label>)}
 <button className="button" type="submit">حفظ قواعد {month}</button>
 </fieldset></form></details>}
 </section>}
 {run.note&&<p>{run.note}</p>}
 <div className="table-scroll"><table><thead><tr>{['الموظف','الصافي','السابق المقفول','الفرق','تكلفة الشركة','المراجعة'].map(x=><th key={x}>{x}</th>)}</tr></thead>
 <tbody>{run.rows.map(x=><tr key={x.employee}><td>{btn(x.name,async()=>{if(canLeave())await load(x.employee)})}</td><td>{x.line.net}</td><td>{x.previous??'—'}</td><td>{x.previous==null?'—':(x.line.net-x.previous).toFixed(2)}</td><td>{x.line.employerCost??'—'}</td><td>{x.line.pending||x.line.net<0?'راجع السجل':'—'}</td></tr>)}</tbody></table></div>
 {chosen&&<div key={chosen.employee+'-'+chosen.revision}>
 <h3>{chosen.name} · {month}</h3>
 <div className="pay-fields">{slip(chosen.line).map(([k,v])=><span key={String(k)}>{k} <b>{v}</b></span>)}</div>
 <PayPDF s={s} month={month} logo={logo} name={chosen.name} line={chosen.line}/>
 {owner&&!run.locked&&<form ref={editor} onChange={()=>{dirty.current=true}} onSubmit={ev=>{ev.preventDefault();const form=ev.currentTarget;void act(()=>save(form))}}>
 <p>القيم لهذا الشهر فقط. الأساسي الفارغ يستخدم مرتب الموظف. التناسب بعدد أيام التقويم شاملًا أول وآخر يوم. البدلات مبالغ الشهر الفعلية، والزيادة تخص كامل الأساسي قبل التناسب.</p>
 {run.lastTerms&&btn('نسخ آخر أساسي بعد الزيادة والبدلات والحساب',async()=>{if(confirm('استبدال الحقول المتطابقة بالقيم السابقة؟'))copy(run.lastTerms!)})}
 {!!run.templates?.length&&<select aria-label="تطبيق شريحة محفوظة" value="" onChange={e=>{if(e.target.value)copy(run.templates![+e.target.value])}}><option value="">تطبيق شريحة محفوظة</option>{run.templates.map((v,i)=><option key={i} value={i}>{v.grade}</option>)}</select>}
 {groups.map(([title,...keys])=><details key={title}><summary>{title}</summary>
 {keys.includes('taxable')&&<><label><input type="checkbox" name="tax" defaultChecked={chosen.items.tax===true}/>تقدير ضريبة مصر والصندوق لشهر {month}</label><p>تقدير سنوي لدخل ثابت. راجع الدخل الخاضع ومبلغ الضريبة قبل الاعتماد. الأجر التأميني اختياري وفق حدود الشهر.</p></>}
 <div className="pay-fields">{keys.map(k=><label key={k}>{labels[k]}<input name={k} type={fieldType(k)} min={fieldType(k)==='number'?0:undefined} step={fieldType(k)==='number'?'.01':undefined} defaultValue={String(chosen.items[k]??'')} autoComplete="off"/></label>)}</div></details>)}
 <button disabled={busy} className="button primary">حفظ مكونات الشهر</button></form>}
 {owner&&<details><summary>سجل تغيرات الأجر والترقيات</summary>{run.history?.map((h,i)=><div key={i}><b>{h.period} · {new Date(h.at_time).toLocaleString('ar-EG')}</b>{Array.from(new Set([...Object.keys(h.prior||{}),...Object.keys(h.updated||{})])).filter(k=>h.prior?.[k]!==h.updated?.[k]).map(k=><p key={k}>{labels[k]||k} · {String(h.prior?.[k]??'—')} ← {String(h.updated?.[k]??'—')}</p>)}</div>)}</details>}
 </div>}
 {!run.locked&&owner&&<><p>إرسال المسير يفعّل المراجعة لهذا الشهر. أي تعديل بعد المراجعة يستدعي إعادة الاعتماد.</p>
 <select value={reviewer} aria-label="مراجع الرواتب" onChange={e=>assign(e.target.value)}><option value="">اختَر HR مفوّضًا بإقفال الشهر</option>{run.reviewers?.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 {btn('إرسال للمراجعة',()=>change('submit'),!reviewer)}{run.stage==='reviewed'&&btn('اعتماد المالك',()=>change('approve'))}</>}
 {!owner&&run.stage==='submitted'&&<><input placeholder="ملاحظات المراجعة" value={reason} onChange={e=>note(e.target.value)}/>{btn('تمت المراجعة',()=>change('review'))}{btn('إرجاع للتعديل',()=>change('reject'),!reason.trim())}</>}
 {owner&&run.locked&&<><p>ملفات التحويل عامة للمراجعة. طابق الأعمدة مع نموذج البنك قبل الاستخدام. لا يتم إرسال أموال.</p>{btn('تحويلات Excel',()=>download('xlsx'))}{btn('تحويلات CSV',()=>download('transfers'))}{btn('قيود محاسبية CSV',()=>download('journal'))}</>}
 </>}
 </details>
}

type Claim={employee:string;id:string;ref:string;amount:number;decision?:string;status:string};
export function ExpenseClaims({s,month,reload}:Omit<Props,'logo'>&{reload:()=>Promise<void>}){
 const owner=['owner','platform_owner'].includes(s.me.role);
 const [list,update]=useState<Claim[]>([]),[busy,lock]=useState(false),[error,report]=useState('');
 const closed=s.closedMonths.includes(month);
 async function request(op:string,args:Record<string,unknown>={}){
 const response=await getClient()!.rpc('payroll_claim',{t:s.company.id,m:month,op,args}).abortSignal(AbortSignal.timeout(18000));
 if(response.error)throw Error(response.error.code);return response.data
 }
 async function perform(op:string,form?:HTMLFormElement,id?:string){
 if(busy)return;lock(true);report('');
 try{
 if(form){const data=new FormData(form);await request(op,{id:id||crypto.randomUUID(),note:data.get('note'),amount:Number(data.get('amount'))});form.reset()}
 update(await request('list'));
 if(op==='approve')await reload()
 }catch(e){report((e as Error).message==='23505'?'مرجع المصروف مسجل بالفعل.':'تعذر إتمام العملية. حدّث القائمة وراجع حالة الشهر.')}finally{lock(false)}
 }
 return <details className="pay-run expenses-four" onToggle={e=>{if(e.currentTarget.open)void perform('list')}}>
 <summary>طلبات استرداد المصروفات · {month}</summary>
 <button type="button" className="button" disabled={busy} onClick={()=>void perform('list')}>تحديث الطلبات</button>
 <p role="status">{busy?'جارٍ التحديث…':error}</p>
 {!owner&&!closed&&<form onSubmit={e=>{e.preventDefault();void perform('add',e.currentTarget)}}>
 <label>مبلغ الإيصال <input type="number" required name="amount" min=".01" step=".01"/></label>
 <label>المرجع ووصف المصروف <input name="note" required maxLength={180}/></label>
 <button className="button primary" disabled={busy}>إرسال للمراجعة</button></form>}
 {list.map(x=><section key={x.id}>
 <b>{s.employees.find(e=>e.id===x.employee)?.name} · {x.amount} {s.company.policy.currency}</b>
 <p>{x.ref} · {x.status==='approved'?'معتمد':x.status==='rejected'?'مرفوض':'قيد المراجعة'} {x.decision}</p>
 {owner&&!closed&&x.status==='pending'&&<form onSubmit={e=>{e.preventDefault();const action=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value;if(action)void perform(action,e.currentTarget,x.id)}}>
 <input required name="note" placeholder="سبب القرار" maxLength={180}/>
 <button className="button" value="approve" disabled={busy}>اعتماد وإضافة للمسير</button><button className="button" value="reject" disabled={busy}>رفض المصروف</button></form>}
 </section>)}
 </details>
}
