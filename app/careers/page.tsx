'use client';
import {useEffect,useState} from 'react';
import {getClient} from '../../lib/client';
type Job={id:string;title:string;description:string};
export default function Careers(){
 const [company,set]=useState(''),[jobs,update]=useState<Job[]>([]),[selected,select]=useState(''),[loaded,ready]=useState(false),[msg,tell]=useState(''),[busy,lock]=useState(false),[done,complete]=useState(false);
 const tenant=()=>new URLSearchParams(location.search).get('company');
 useEffect(()=>{let current=true;
 async function load(){
 const t=tenant();if(!t)throw Error();
 const r=await getClient()!.rpc('hodoory_careers',{t}).abortSignal(AbortSignal.timeout(18000));
 if(r.error)throw r.error;
 if(current){set(r.data.company||'');update(r.data.jobs)}
 }
 void load().catch(()=>{if(current)tell('تعذّر تحميل الوظائف. راجع الرابط والاتصال.')}).finally(()=>{if(current)ready(true)});
 return()=>{current=false}
 },[]);
 async function apply(form:HTMLFormElement){
 if(busy)return;lock(true);tell('');
 try{
 const input=new FormData(form),file=input.get('pdf') as File;
 if(file?.size&&(file.size>1048576||file.type!=='application/pdf')){tell('ارفع ملف PDF بحجم لا يتجاوز 1 ميجابايت.');return}
 // The CV goes to file storage through the careers-cv function, not into the database.
 const body=new FormData();body.set('tenant',tenant()||'');body.set('job',selected);body.set('name',String(input.get('name')||''));body.set('email',String(input.get('email')||''));body.set('resume',String(input.get('resume')||''));body.set('consent',String(input.has('accept')));
 if(file?.size)body.set('file',file,'cv.pdf');
 const r=await getClient()!.functions.invoke('careers-cv',{body});
 if(r.error||!(r.data as{ok?:boolean})?.ok)throw r.error||Error('APPLY');complete(true);form.reset()
 }catch{tell('لم يتأكد استلام الطلب. راجع البيانات وتأكد أن الوظيفة ما زالت متاحة ثم أعد المحاولة.')}finally{lock(false)}
 }
 return <main className="people5 career5" dir="rtl">
 <header><small>حضوري · فرص العمل</small><h1>{company||'الوظائف المتاحة'}</h1></header>
 {!loaded?<p>جارٍ التحميل…</p>:!jobs.length&&!msg?<p>لا توجد وظائف متاحة حاليًا.</p>:null}
 {done?<section role="status"><h2>تم استلام طلبك</h2><p>هتراجعه إدارة التوظيف في {company}.</p></section>:jobs.filter(j=>!selected||j.id===selected).map(j=><section key={j.id}>
 <h2>{j.title}</h2><p className="hr5-text">{j.description}</p>
 {selected?<form onSubmit={e=>{e.preventDefault();void apply(e.currentTarget)}}>
 <label>الاسم بالكامل<input name="name" required minLength={2} maxLength={100}/></label>
 <label>البريد الإلكتروني<input name="email" type="email" required maxLength={180}/></label>
 <label>ملخص الخبرات<textarea name="resume" required minLength={10} maxLength={12000}/></label>
 <label>السيرة الذاتية PDF · اختياري حتى 1 ميجابايت<input type="file" accept="application/pdf" name="pdf"/></label>
 <label><input type="checkbox" name="accept" required/> أوافق على مشاركة بياناتي مع {company} بغرض مراجعة طلب التوظيف.</label>
 <button disabled={busy} className="button primary">{busy?'جارٍ الإرسال…':'إرسال طلب التوظيف'}</button>
 <button type="button" disabled={busy} className="button" onClick={()=>{select('');tell('')}}>رجوع</button></form>:<button className="button primary" onClick={()=>select(j.id)}>التقديم للوظيفة</button>}
 </section>)}
 <p role="status">{msg}</p></main>
}
