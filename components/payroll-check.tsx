import type {Lang,Snapshot,Employee} from '../lib/types';
import type {payrollCheck} from '../lib/payroll-check';
export default function PayrollCheck({items,s,lang,open,confirm=false}:{items:ReturnType<typeof payrollCheck>;s:Snapshot;lang:Lang;open?:(employee:Employee,section:string)=>void;confirm?:boolean}){
 const t=(a:string,b:string)=>lang==='ar'?a:b;
 const names={checkout:t('انصراف غير مسجل','Missing checkout'),extra:t('إضافي غير معتمد','Unapproved overtime'),request:t('طلب معلّق','Pending request'),waiver:t('طلب إعفاء','Pending waiver'),salary:t('راجع الراتب الأساسي','Check base salary'),negative:t('صافي سالب','Negative net pay')};
 return <div className="guide"><strong>{t('مراجعة قبل إقفال الشهر','Pre-close review')} · {items.length}</strong>
 <p>{items.length?t('راجع البنود قبل الإقفال. لا تتغير المبالغ تلقائيًا.','Review before closing. No automatic adjustments.'):t('لم تظهر تنبيهات في السجلات المعروضة.','No flags in the records shown.')}</p>
 {!!items.length&&<div className="guide-list">{items.map(({id,day,kind,value},i)=>{
 const e=s.employees.find(e=>e.id===id);
 const section=kind==='request'?'requests':kind==='extra'||kind==='checkout'||kind==='waiver'?'attendance':kind==='salary'?'employees':'payroll';
 return <div key={i}><span>{e?.name||'—'} · {day}<br/>{names[kind]} {value!==undefined&&<b>{value} {kind==='extra'?t('دقيقة','min'):t('جنيه','EGP')}</b>}</span>
 {open&&e&&<button type="button" className="button small" onClick={()=>open(e,section)}>{t('مراجعة','Review')}</button>}</div>
 })}</div>}
 {confirm&&!!items.length&&<label><input type="checkbox" required name="confirmReview"/>{t('راجعت التنبيهات وأريد إقفال الشهر','I reviewed the flags and want to close this month')}</label>}
 </div>
}
