'use client';
import {useEffect,useState} from 'react';
import type {Snapshot} from '../lib/types';
import {options} from '../lib/ask-insights';
import {askLocalDay} from '../lib/ask-hodoory-language';
import {runLab} from './ask-lab';

// Opt-in, visible only in the owner's own workspace. No report or amount is cached.
export default function AskWatch({s,open}:{s:Snapshot;open:()=>void}){
 const key='ask-watch/'+s.company.id+'/'+s.me.id;
 const [on,enable]=useState(false),[finance,money]=useState(false),[budget,limit]=useState(0);
 const [alerts,set]=useState<string[]>([]),[busy,working]=useState(false),[rev,refresh]=useState(0),[asOf,stamp]=useState('');
 const [warning,warn]=useState('');
 useEffect(()=>{
 try{
 const pref=JSON.parse(localStorage.getItem(key)||'{}');
 enable(pref.on===true);money(pref.money===true);limit(Number.isFinite(pref.budget)&&pref.budget>=0?pref.budget:0)
 }catch{}
 },[key]);
 useEffect(()=>{
 if(!on||s.me.role!=='owner')return;
 let active=true,pending=false,last=0;
 async function update(){
 if(!active||pending||document.visibilityState!=='visible'||Date.now()-last<15*60*1000)return;
 pending=true;last=Date.now();working(true);warn('');
 const now=new Date().toISOString();
 try{
 const res=await runLab(s,options(s),now,'ملخص الصباح',false);
 if(!active)return;
 const list=[...res.prompts];
 if(res.answer.ok&&res.answer.report.notes.some(x=>x.includes('لم تُقرأ العقود')))list.push('العقود غير متاحة في هذا الفحص.');
 if(finance){
 try{
 const result=await runLab(s,{...options(s),mode:'money',budget},now,'مراجعة المسير',false);
 if(!active)return;
 if(result.prompts.length)list.push(...result.prompts.map(x=>'المراجعة المالية — '+x))
 }catch{list.push('تعذرت مراجعة المسير. راجع التوقعات المالية مباشرة.')}
 }
 if(active){set(list);stamp(askLocalDay(now,s.company.policy.timezone)+' · '+new Date(now).toLocaleTimeString('ar-EG',{timeZone:s.company.policy.timezone}))}
 }catch{if(active){set([]);stamp('');warn('تعذر تحديث المتابعة. راجع التقارير داخل اسأل حضوري.')}}finally{pending=false;if(active)working(false)}
 }
 void update();const timer=setInterval(update,15*60*1000);document.addEventListener('visibilitychange',update);
 return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',update)}
 },[on,finance,rev,key]);
 function save(next:boolean,financial:boolean,n:number){
 if(!Number.isFinite(n)||n<0||n>1e9){warn('راجع مبلغ الميزانية.');return}
 try{localStorage.setItem(key,JSON.stringify({on:next,money:next&&financial,budget:next?n:0}))}catch{warn('لا يمكن حفظ إعدادات هذا الجهاز.');return}
 enable(next);money(next&&financial);limit(next?n:0);set([]);stamp('');warn('');working(false);refresh(x=>x+1)
 }
 if(s.me.role!=='owner')return null;
 return <section className="guide" aria-label="متابعة اسأل حضوري" dir="rtl">
 <details open={on}><summary>متابعة اسأل حضوري {on?' · '+alerts.length+' ملاحظة':''}</summary>
 <p>عند التفعيل نراجع الحضور والطلبات والعقود عند عرض الرئيسية ثم كل ١٥ دقيقة وهي مفتوحة. المتابعة على هذا الجهاز فقط. لا نرسل رسائل للموظفين.</p>
 <form key={rev+'-'+finance+'-'+on} onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);save(true,d.has('money'),Number(d.get('budget'))||0)}}>
 <label><input type="checkbox" name="money" defaultChecked={finance}/>عرض تنبيهات مراجعة الرواتب والميزانية هنا للمالك</label>
 <label>حد الميزانية الشهري الاختياري ({s.company.policy.currency})<input name="budget" type="number" min="0" step="any" max="1000000000" defaultValue={budget||''}/></label>
 <button type="submit" className="button small" disabled={busy}>{on?'حفظ وتحديث':'تفعيل المتابعة'}</button>
 {on&&<button type="button" className="button small" onClick={()=>save(false,false,0)}>إيقاف المتابعة</button>}
 </form>
 {busy&&<p role="status">مراجعة السجلات…</p>}{warning&&<p role="alert">{warning}</p>}
 {on&&asOf&&<><small>آخر فحص {asOf}</small>
 {alerts.length?<ol>{alerts.map((x,i)=><li key={i}>{x}</li>)}</ol>:<p>لم تظهر تنبيهات ضمن الفحوص المتاحة.</p>}
 <button className="button small" onClick={open}>فتح التقارير</button></>}
 </details></section>
}
