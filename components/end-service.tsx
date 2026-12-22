'use client';
// «حاسبة نهاية الخدمة»: estimated dues when a contract ends, under Egyptian Labour Law 14 of 2025.
import{useMemo,useState}from'react';
import{Printer,Scale}from'lucide-react';
import{endOfService,type EndReason}from'../lib/end-service';
import type{Lang,Snapshot}from'../lib/types';

const REASONS:[EndReason,string,string][]=[
 ['resignation','استقالة الموظف','Employee resignation'],
 ['employer_notice','إنهاء من صاحب العمل لسبب مشروع مع إخطار','Employer ends it for a legitimate reason, with notice'],
 ['employer_no_notice','إنهاء من صاحب العمل لسبب مشروع من غير إخطار كامل','Employer ends it for a legitimate reason, without full notice'],
 ['unjustified','إنهاء من غير سبب مشروع (فصل تعسفي)','Termination without a legitimate reason'],
 ['fixed_term_end','انتهاء عقد محدد المدة في ميعاده','Fixed-term contract ends on time'],
 ['fixed_term_employer','صاحب العمل أنهى عقد محدد المدة أكتر من 5 سنين','Employer ends a fixed-term contract over 5 years'],
 ['retirement','بلوغ سن المعاش','Retirement age'],
];

export function EndService({lang,state}:{lang:Lang;state:Snapshot}){
 const ar=lang==='ar',L=ar?0:1,say=(a:string,b:string)=>ar?a:b;
 const today=new Date().toISOString().slice(0,10);
 const[emp,setEmp]=useState(''),[f,setF]=useState({start:'',end:today,wage:'',reason:'resignation' as EndReason,noticeDays:'90',leaveDays:'0',unpaidDays:'0',extras:'0',deductions:'0'});
 const set=(k:keyof typeof f,v:string)=>setF(x=>({...x,[k]:v}));
 const people=state.employees.filter(e=>e.role!=='owner');
 function choose(id:string){setEmp(id);const e=people.find(x=>x.id===id);if(e)setF(x=>({...x,wage:String(e.salary||''),leaveDays:String(Math.max(0,e.leaveBalance||0))}))}
 const res=useMemo(()=>{try{return endOfService({start:f.start,end:f.end,wage:Number(f.wage),reason:f.reason,noticeDays:Number(f.noticeDays)||0,leaveDays:Number(f.leaveDays)||0,unpaidDays:Number(f.unpaidDays)||0,extras:Number(f.extras)||0,deductions:Number(f.deductions)||0})}catch{return null}},[f]);
 const money=(n:number)=>n.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2})+(ar?' ج.م':' EGP');
 const needsNotice=['employer_notice','employer_no_notice','unjustified'].includes(f.reason);
 const name=people.find(e=>e.id===emp)?.name;
 return <section className="end-service">
  <div className="panel end-form">
   <h3><Scale size={18}/> {say('بيانات الموظف وانتهاء العقد','Employee and contract end')}</h3>
   <div className="form-grid">
    <label>{say('الموظف (اختياري)','Employee (optional)')}<select value={emp}onChange={e=>choose(e.target.value)}><option value="">{say('— اكتب البيانات بإيدك —','— Enter details manually —')}</option>{people.map(e=><option key={e.id}value={e.id}>{e.name}</option>)}</select></label>
    <label>{say('سبب انتهاء العقد','Reason the contract ended')}<select value={f.reason}onChange={e=>set('reason',e.target.value)}>{REASONS.map(r=><option key={r[0]}value={r[0]}>{r[L+1]}</option>)}</select></label>
    <label>{say('تاريخ بداية العمل','Start date')}<input type="date"value={f.start}onChange={e=>set('start',e.target.value)}/></label>
    <label>{say('آخر يوم عمل','Last working day')}<input type="date"value={f.end}onChange={e=>set('end',e.target.value)}/></label>
    <label>{say('الأجر الشهري الشامل (جنيه)','Monthly total wage (EGP)')}<input type="number"min="0"inputMode="decimal"value={f.wage}onChange={e=>set('wage',e.target.value)}/></label>
    <label>{say('رصيد الإجازات اللي مااتاخدتش (يوم)','Unused leave balance (days)')}<input type="number"min="0"value={f.leaveDays}onChange={e=>set('leaveDays',e.target.value)}/></label>
    <label>{say('أيام اشتغلها ولسه ماقبضهاش','Worked days not yet paid')}<input type="number"min="0"value={f.unpaidDays}onChange={e=>set('unpaidDays',e.target.value)}/></label>
    {needsNotice&&<label>{say('أيام الإخطار اللي اتدّتله فعلًا (من 90)','Notice days actually given (of 90)')}<input type="number"min="0"max="90"value={f.noticeDays}onChange={e=>set('noticeDays',e.target.value)}/></label>}
    <label>{say('مستحقات تانية (أوفر تايم، عمولات…)','Other dues (overtime, commissions…)')}<input type="number"min="0"value={f.extras}onChange={e=>set('extras',e.target.value)}/></label>
    <label>{say('خصومات (سلف أو أقساط باقية)','Deductions (remaining advances)')}<input type="number"min="0"value={f.deductions}onChange={e=>set('deductions',e.target.value)}/></label>
   </div>
   <p className="hint">{say('الأجر اليومي = الأجر الشهري ÷ 30. لو الموظف اتختار من القايمة، المرتب ورصيد الإجازات بيتملوا لوحدهم وتقدر تعدّلهم.','Daily wage = monthly wage ÷ 30. Picking an employee fills in the salary and leave balance, which you can edit.')}</p>
  </div>
  <div className="panel end-result printable">
   {!res?<p className="hint">{say('اكتب تاريخ البداية وآخر يوم والأجر عشان تظهر النتيجة.','Enter the start date, last day and wage to see the result.')}</p>:<>
    <div className="end-head"><div><small>{say('مستحقات نهاية الخدمة التقديرية','Estimated end-of-service dues')}{name?' · '+name:''}</small><strong>{money(res.total)}</strong></div><button className="button no-print"onClick={()=>window.print()}><Printer size={16}/>{say('طباعة','Print')}</button></div>
    <p className="end-span">{say(`مدة الخدمة: ${res.years} سنة و${res.months} شهر و${res.days} يوم · الأجر اليومي ${money(res.daily)}`,`Service: ${res.years} years, ${res.months} months, ${res.days} days · daily wage ${money(res.daily)}`)}</p>
    <div className="ledger">{res.lines.map(l=><div key={l.key}><span>{ar?l.ar:l.en}{l.minimum&&<em> {say('(حد أدنى)','(minimum)')}</em>}{(ar?l.noteAr:l.noteEn)&&<small>{ar?l.noteAr:l.noteEn}</small>}</span><b>{money(l.amount)}</b></div>)}{!res.lines.length&&<div><span>{say('مفيش مستحقات مالية بالبيانات دي','No dues with these details')}</span><b>—</b></div>}</div>
    <ul className="end-notes">{res.warnings.map((w,i)=><li key={i}>{ar?w.ar:w.en}</li>)}</ul>
    <p className="hint">{say('الحساب ده تقديري حسب قانون العمل 14 لسنة 2025، ومش استشارة قانونية. في أي خلاف أو قضية راجع محامي عمالي.','This is an estimate under Labour Law 14 of 2025 and not legal advice. For any dispute, consult a labour lawyer.')}</p>
   </>}
  </div>
 </section>
}
