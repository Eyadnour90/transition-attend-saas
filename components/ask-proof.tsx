'use client';
import {useState} from 'react';
import type {ReportData} from '../lib/reports';
import {presets} from '../lib/ask-dialog';
import {getClient} from '../lib/client';
export const catalog=['كشف المتأخرين للشهر الجاري','كشف الحاضرين لهذا اليوم','كشف الغائبين ليوم امس','الخروج غير المسجل اليوم','مجموع وقت التأخير الشهري','طلبات الاجازة بانتظار الموافقة هذا الشهر','طلبات الاذن بانتظار الموافقة هذا الشهر','صافي مسير الشهر الجاري','استقطاعات الشهر بالكامل','موجز الادارة الشهري'];
export function Catalog({tenant}:{tenant:string}){
 const [ids,set]=useState<number[]>(),[msg,status]=useState('');
 async function apply(slot_id?:number,active?:boolean){
 status('جاري المراجعة…');
 try{const r=await getClient()!.rpc('hodoory_ask_catalog',{t:tenant,slot_id,active});
 if(r.error||!Array.isArray(r.data))throw Error();
 set(r.data);status('')}catch{status('تعذر تحميل القاموس')}
 }
 return <details className="ask-details" onToggle={e=>{if(e.currentTarget.open)void apply()}}><summary>قاموس اسأل حضوري العام</summary>
 <p>المصطلحات التالية ثابتة وتظهر بعد الاعتماد لكل الشركات. لا نشارك أسئلة الشركات.</p>{msg}
 {ids&&catalog.map((v,i)=><p key={v}>{v} ← {presets[i]} <button className="button small" disabled={!!msg} onClick={()=>{if(window.confirm(v+' ← '+presets[i]+' لكل الشركات؟'))void apply(i+1,!ids.includes(i+1))}}>{ids.includes(i+1)?'إلغاء التعميم':'اعتماد عام'}</button></p>)}</details>
}
export function Proof({report}:{report:ReportData}){
 const [open,toggle]=useState(false),[section,choose]=useState(0),[column,select]=useState(0),[other,pick]=useState(0),[query,search]=useState(''),[page,go]=useState(0),[reverse,sort]=useState(false),[op,change]=useState('value');
 const tables=[report,...report.sections||[]],table=tables[section]||report;
 const value=(row:ReportData['rows'][number])=>{
 const x=row[column],y=row[other];
 if(op==='value')return x;
 if(typeof x!=='number'||typeof y!=='number')return '—';
 const v=op==='diff'?x-y:op==='add'?x+y:op==='multiply'?x*y:op==='pct'?100*x/y:x/y;
 return Number.isFinite(v)?Math.round(v*100)/100:'—'
 };
 const rows=open?table.rows.map((row,i)=>({row,i,v:value(row)})).filter(x=>x.row.some(v=>String(v).includes(query))).sort((a,b)=>(reverse?-1:1)*(typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),'ar',{numeric:true}))):[];
 const numbers=rows.flatMap(x=>typeof x.v==='number'?[x.v]:[]);
 const total=numbers.reduce((a,b)=>a+b,0),fmt=(x:number)=>x.toLocaleString('ar-EG',{maximumFractionDigits:2});
 const choices=table.headers.map((h,i)=><option key={i} value={i}>{h}</option>);
 return <details className="ask-details" onToggle={e=>toggle(e.currentTarget.open)}><summary>تحقق من الأرقام واحسب من الجدول</summary>
 {open&&<><div className="ask-help-filters"><label>المصدر<select value={section} onChange={e=>{choose(+e.target.value);go(0);select(0);pick(0);change('value');search('')}}>{tables.map((t,i)=><option key={i} value={i}>{t.title}</option>)}</select></label>
 <label>بحث بكل الأعمدة<input value={query} onChange={e=>{search(e.target.value);go(0)}}/></label>
 <label>العمود<select value={column} onChange={e=>select(+e.target.value)}>{choices}</select></label>
 <label>العملية<select value={op} onChange={e=>change(e.target.value)}><option value="value">القيمة</option><option value="diff">طرح</option><option value="add">جمع</option><option value="multiply">ضرب</option><option value="ratio">قسمة</option><option value="pct">نسبة مئوية</option></select></label>
 {op!=='value'&&<label>العمود الثاني<select value={other} onChange={e=>pick(+e.target.value)}>{choices}</select></label>}
 <button className="button small" onClick={()=>sort(!reverse)}>{reverse?'تنازليًا':'تصاعديًا'}</button></div>
 <p>الصفوف المطابقة {rows.length} · القيم الرقمية {numbers.length} {numbers.length>0&&<>· المجموع {fmt(total)} · المتوسط {fmt(total/numbers.length)} · أقل {fmt(numbers.reduce((a,b)=>Math.min(a,b)))} · أعلى {fmt(numbers.reduce((a,b)=>Math.max(a,b)))}</>}</p>
 <small>تأكد من توافق الوحدات. الحساب من قيم الجدول المعروضة فقط. نتجاهل غير الرقمي والقسمة على صفر. التصفية هنا لا تغيّر التصدير.</small>
 {rows.slice(page*10,page*10+10).map(({row,i,v})=><details key={i}><summary>صف {i+1} · {row[0]} · {row[column]} {op!=='value'&&<> {({diff:'−',add:'+',multiply:'×',ratio:'÷',pct:'× 100 ÷'} as Record<string,string>)[op]} {row[other]} = {v}</>}</summary>{row.map((x,j)=><p key={j}>{table.headers[j]} — {x}</p>)}</details>)}
 <button className="button small" disabled={!page} onClick={()=>go(page-1)}>السابق</button> {page+1} <button className="button small" disabled={(page+1)*10>=rows.length} onClick={()=>go(page+1)}>التالي</button>
 </>}</details>
}
