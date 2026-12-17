import {useState,useEffect} from 'react';
import type {Snapshot,Lang} from '../lib/types';
export default function SetupGuide({s,lang,go}:{s:Snapshot;lang:Lang;go:(step:string)=>void}){
 const t=(a:string,b:string)=>lang==='ar'?a:b;
 const {company:c}=s,key='hodoory-setup-v1:'+c.id+':'+s.me.id;
 const team=s.employees.filter(e=>e.active&&e.role!=='owner').length;
 const steps=[
 {id:'identity',title:t('اسم الشركة وشعارها','Company identity'),hint:c.name,ok:!!c.name.trim()},
 {id:'branches',title:t('الفروع ونطاق الحضور','Branches and attendance radius'),hint:s.branches.map(b=>b.name).join(' · ')||t('أضف أول فرع','Add a branch'),ok:!!s.branches.length},
 {id:'policy',title:t('الدوام والإجازات والخصومات','Hours, leave and deductions'),hint:c.policy.start+' – '+c.policy.end+' · '+c.policy.weekdays.length+t(' أيام عمل',' working days'),ok:c.setupDone&&!!c.policy.weekdays.length},
 {id:'employees',title:t('إضافة الفريق أو استيراده','Add or import staff'),hint:team+t(' موظف نشط',' active employees'),ok:team>0},
 {id:'attendance',title:c.plan==='premium'?t('اختبار الكاميرا والموقع','Test camera and location'):t('مراجعة الحضور اليدوي','Review manual attendance'),hint:t('راجع جاهزية الفرع قبل التعميم','Check readiness before rollout'),ok:true}];
 const [step,setStep]=useState(0);
 useEffect(()=>{try{const n=Number(localStorage.getItem(key));if(Number.isInteger(n)&&n>=0&&n<=5)setStep(n)}catch{}},[key]);
 const index=steps.findIndex((x,i)=>i<step&&!x.ok),at=index>=0?index:step;
 function change(n:number){try{localStorage.setItem(key,String(n))}catch{}setStep(n);if(n<5)go(steps[n].id)}
 const current=steps[at];
 return <details className="guide" open={!c.setupDone||at>0&&at<5}>
 <summary>{t('دليل إعداد الشركة','Company setup guide')} · {at}/5</summary>
 <progress value={at} max={5}/>
 {current?<><h3>{at+1}. {current.title}</h3><p>{current.hint}</p>
 <p>{t('احفظ أي تغييرات في القسم، ثم أكّد مراجعة الخطوة هنا. يُحفظ تقدّم الدليل على هذا الجهاز.','Save changes in the section, then confirm this step here. Progress is local to this device.')}</p>
 <div className="guide-actions">
 {at>0&&<button className="button" onClick={()=>change(at-1)}>{t('السابق','Back')}</button>}
 <button className="button" onClick={()=>go(current.id)}>{t('فتح الخطوة','Open step')}</button>
 <button className="button primary" disabled={!current.ok} onClick={()=>change(at+1)}>{at===4?t('إنهاء الدليل','Finish guide'):t('راجعت الخطوة، التالي','Reviewed, next')}</button>
 </div></>:<><p>{t('اكتملت مراجعة إعداد الشركة','Setup review completed')}</p><button className="button" onClick={()=>change(0)}>{t('إعادة الدليل','Restart guide')}</button></>}
 </details>
}
