'use client';
// «حاسبة نهاية الخدمة»: بتحسب مستحقات كل موظف حسب سياسة نهاية الخدمة اللي الشركة حطتها (تبويب «سياسة الشركة»).
import{useEffect,useMemo,useState}from'react';
import{Printer,Scale,Settings2,Save,RotateCcw}from'lucide-react';
import{endOfService,normalizeEndPolicy,DEFAULT_END_POLICY,END_REASONS,type EndReason,type EndPolicy,type EndRule}from'../lib/end-service';
import{getClient}from'../lib/client';
import type{Lang,Snapshot}from'../lib/types';

const REASON_LABEL:Record<EndReason,[string,string]>={
 resignation:['استقالة الموظف','Employee resignation'],
 employer_notice:['إنهاء من الشركة مع إخطار','Company ends it, with notice'],
 employer_no_notice:['إنهاء من الشركة من غير إخطار كامل','Company ends it, without full notice'],
 unjustified:['فصل من غير سبب','Dismissal without cause'],
 fixed_term_end:['انتهاء عقد محدد المدة في ميعاده','Fixed-term contract ends on time'],
 fixed_term_employer:['الشركة أنهت عقد محدد المدة قبل ميعاده','Company ends a fixed-term contract early'],
 retirement:['بلوغ سن المعاش','Retirement age'],
};

export function EndService({lang,state,review=false}:{lang:Lang;state:Snapshot;review?:boolean}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
 const today=new Date().toISOString().slice(0,10);
 const[tab,setTab]=useState<'calc'|'policy'>('calc');
 const[policy,setPolicy]=useState<EndPolicy>(DEFAULT_END_POLICY),[saved,setSaved]=useState(false),[loading,setLoading]=useState(!review),[draft,setDraft]=useState<EndPolicy>(DEFAULT_END_POLICY),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(review){setLoading(false);return}let live=true;const c=getClient();if(!c){setLoading(false);return}
  void Promise.resolve(c.rpc('hodoory_end_service',{t:state.company.id,p_action:'get',p_body:{}})).then(({data,error})=>{if(!live)return;if(!error&&data?.policy){const p=normalizeEndPolicy(data.policy);setPolicy(p);setDraft(p);setSaved(true)}setLoading(false)},()=>{if(live)setLoading(false)});
  return()=>{live=false}},[review,state.company.id]);
 const[emp,setEmp]=useState(''),[f,setF]=useState({start:'',end:today,wage:'',reason:'resignation' as EndReason,noticeDays:'0',leaveDays:'0',unpaidDays:'0',extras:'0',deductions:'0'});
 const set=(k:keyof typeof f,v:string)=>setF(x=>({...x,[k]:v}));
 const people=state.employees.filter(e=>e.role!=='owner');
 function choose(id:string){setEmp(id);const e=people.find(x=>x.id===id);if(e)setF(x=>({...x,wage:String(e.salary||''),leaveDays:String(Math.max(0,e.leaveBalance||0)),start:x.start}))}
 const res=useMemo(()=>{try{return endOfService({start:f.start,end:f.end,wage:Number(f.wage),reason:f.reason,noticeDays:Number(f.noticeDays)||0,leaveDays:Number(f.leaveDays)||0,unpaidDays:Number(f.unpaidDays)||0,extras:Number(f.extras)||0,deductions:Number(f.deductions)||0},policy)}catch{return null}},[f,policy]);
 const money=(n:number)=>n.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2})+(ar?' ج.م':' EGP');
 const rule=policy.rules[f.reason];
 const askNotice=rule.notice&&policy.noticeDays>0||f.reason==='resignation'&&policy.resignDeduct&&policy.resignNoticeDays>0;
 const noticeMax=f.reason==='resignation'?policy.resignNoticeDays:policy.noticeDays;
 const name=people.find(e=>e.id===emp)?.name;
 const setD=(k:keyof EndPolicy,v:unknown)=>setDraft(x=>({...x,[k]:v}));
 const setR=(r:EndReason,k:keyof EndRule,v:unknown)=>setDraft(x=>({...x,rules:{...x.rules,[r]:{...x.rules[r],[k]:v}}}));
 async function save(){const p=normalizeEndPolicy(draft);setBusy(true);setMsg('');
  if(review){setPolicy(p);setDraft(p);setSaved(true);setMsg(say('اتطبّقت على الحاسبة. في العرض التجريبي مش بتتحفظ.','Applied. Not saved in the demo.'));setBusy(false);return}
  const c=getClient();if(!c){setBusy(false);return}
  try{const{data,error}=await c.rpc('hodoory_end_service',{t:state.company.id,p_action:'save',p_body:{policy:p}});if(error)throw error;const n=normalizeEndPolicy(data?.policy);setPolicy(n);setDraft(n);setSaved(true);setMsg(say('اتحفظت سياسة نهاية الخدمة، والحاسبة بقت ماشية عليها.','End-of-service policy saved.'))}
  catch(e){setMsg(/FORBIDDEN/.test(String((e as Error)?.message))?say('مش عندك صلاحية تعدّل السياسة.','You cannot change this policy.'):/SUBSCRIPTION/.test(String((e as Error)?.message))?say('الاشتراك متوقف، فمش هينفع الحفظ.','The subscription is inactive.'):say('ماقدرناش نحفظ. جرّب تاني.','Could not save. Try again.'))}
  finally{setBusy(false)}}
 const n=(v:number)=>String(v);
 return <section className="end-wrap">
  <div className="section-tabs end-tabs"><button className={tab==='calc'?'selected':''}onClick={()=>setTab('calc')}><Scale size={15}/>{say('الحاسبة','Calculator')}</button><button className={tab==='policy'?'selected':''}onClick={()=>setTab('policy')}><Settings2 size={15}/>{say('سياسة الشركة','Company policy')}</button></div>
  {tab==='calc'?<div className="end-service">
  <div className="panel end-form">
   <h3><Scale size={18}/> {say('بيانات الموظف وانتهاء العقد','Employee and contract end')}</h3>
   {!loading&&!saved&&<p className="end-policy-hint">{say('الشركة لسه ماحطتش سياسة نهاية الخدمة، فالحاسبة شغّالة بالقيم الافتراضية. ظبّطها من تبويب «سياسة الشركة».','No company policy yet, so the default values are used. Set it in «Company policy».')} <button className="text-button"onClick={()=>setTab('policy')}>{say('ظبّط السياسة','Set the policy')}</button></p>}
   <div className="form-grid">
    <label>{say('الموظف (اختياري)','Employee (optional)')}<select value={emp}onChange={e=>choose(e.target.value)}><option value="">{say('— اكتب البيانات بإيدك —','— Enter details manually —')}</option>{people.map(e=><option key={e.id}value={e.id}>{e.name}</option>)}</select></label>
    <label>{say('سبب انتهاء العقد','Reason the contract ended')}<select value={f.reason}onChange={e=>set('reason',e.target.value)}>{END_REASONS.map(r=><option key={r}value={r}>{REASON_LABEL[r][ar?0:1]}</option>)}</select></label>
    <label>{say('تاريخ بداية العمل','Start date')}<input type="date"value={f.start}onChange={e=>set('start',e.target.value)}/></label>
    <label>{say('آخر يوم عمل','Last working day')}<input type="date"value={f.end}onChange={e=>set('end',e.target.value)}/></label>
    <label>{say('الأجر الشهري (جنيه)','Monthly wage (EGP)')}<input type="number"min="0"inputMode="decimal"value={f.wage}onChange={e=>set('wage',e.target.value)}/></label>
    {policy.leavePayout&&<label>{say('رصيد الإجازات اللي مااتاخدتش (يوم)','Unused leave balance (days)')}<input type="number"min="0"value={f.leaveDays}onChange={e=>set('leaveDays',e.target.value)}/></label>}
    <label>{say('أيام اشتغلها ولسه ماقبضهاش','Worked days not yet paid')}<input type="number"min="0"value={f.unpaidDays}onChange={e=>set('unpaidDays',e.target.value)}/></label>
    {askNotice&&<label>{say(`أيام الإخطار اللي اتدّت فعلًا (من ${n(noticeMax)})`,`Notice days actually given (of ${n(noticeMax)})`)}<input type="number"min="0"max={noticeMax}value={f.noticeDays}onChange={e=>set('noticeDays',e.target.value)}/></label>}
    <label>{say('مستحقات تانية (أوفر تايم، عمولات…)','Other dues (overtime, commissions…)')}<input type="number"min="0"value={f.extras}onChange={e=>set('extras',e.target.value)}/></label>
    <label>{say('خصومات (سلف أو أقساط باقية)','Deductions (remaining advances)')}<input type="number"min="0"value={f.deductions}onChange={e=>set('deductions',e.target.value)}/></label>
   </div>
   <p className="hint">{say(`الأجر اليومي = الأجر الشهري ÷ ${n(policy.divisor)} (من سياسة الشركة). لو الموظف اتختار من القايمة، المرتب ورصيد الإجازات بيتملوا لوحدهم وتقدر تعدّلهم.`,`Daily wage = monthly wage ÷ ${n(policy.divisor)} (company policy). Picking an employee fills in the salary and leave balance.`)}</p>
  </div>
  <div className="panel end-result printable">
   {!res?<p className="hint">{say('اكتب تاريخ البداية وآخر يوم والأجر عشان تظهر النتيجة.','Enter the start date, last day and wage to see the result.')}</p>:<>
    <div className="end-head"><div><small>{say('مستحقات نهاية الخدمة','End-of-service dues')}{name?' · '+name:''}</small><strong>{money(res.total)}</strong></div><button className="button no-print"onClick={()=>window.print()}><Printer size={16}/>{say('طباعة','Print')}</button></div>
    <p className="end-span">{say(`مدة الخدمة: ${res.years} سنة و${res.months} شهر و${res.days} يوم · الأجر اليومي ${money(res.daily)} · ${REASON_LABEL[f.reason][0]}`,`Service: ${res.years} years, ${res.months} months, ${res.days} days · daily wage ${money(res.daily)} · ${REASON_LABEL[f.reason][1]}`)}</p>
    <div className="ledger">{res.lines.map(l=><div key={l.key}><span>{ar?l.ar:l.en}{(ar?l.noteAr:l.noteEn)&&<small>{ar?l.noteAr:l.noteEn}</small>}</span><b>{money(l.amount)}</b></div>)}{!res.lines.length&&<div><span>{say('مفيش مستحقات مالية بالبيانات دي','No dues with these details')}</span><b>—</b></div>}</div>
    {res.warnings.length>0&&<ul className="end-notes">{res.warnings.map((w,i)=><li key={i}>{ar?w.ar:w.en}</li>)}</ul>}
    <p className="hint">{say(`محسوبة حسب سياسة نهاية الخدمة في ${state.company.name}${saved?'':' (القيم الافتراضية)'}.`,`Calculated with ${state.company.name}'s end-of-service policy${saved?'':' (default values)'}.`)}</p>
   </>}
  </div>
 </div>:
 <div className="panel end-policy">
  <h3><Settings2 size={18}/> {say('سياسة نهاية الخدمة في الشركة','Company end-of-service policy')}</h3>
  <p className="hint">{say('الحاسبة بتمشي على القواعد دي لكل الموظفين. غيّر اللي يناسب لايحة شركتك واحفظ.','The calculator follows these rules for every employee. Change them to match your company rules and save.')}</p>
  <div className="form-grid">
   <label>{say('الأجر اليومي = الأجر الشهري ÷','Daily wage = monthly wage ÷')}<input type="number"min="1"max="31"value={draft.divisor}onChange={e=>setD('divisor',Number(e.target.value))}/></label>
   <label>{say('مهلة الإخطار لما الشركة تنهي العقد (يوم)','Notice when the company ends the contract (days)')}<input type="number"min="0"value={draft.noticeDays}onChange={e=>setD('noticeDays',Number(e.target.value))}/></label>
   <label className="end-check"><input type="checkbox"checked={draft.leavePayout}onChange={e=>setD('leavePayout',e.target.checked)}/>{say('رصيد الإجازات اللي مااتاخدتش بيتصرف فلوس','Unused leave is paid out')}</label>
   {draft.leavePayout&&<label>{say('أقصى أيام إجازة بتتصرف (0 = من غير حد)','Max leave days paid (0 = no limit)')}<input type="number"min="0"value={draft.leaveCap}onChange={e=>setD('leaveCap',Number(e.target.value))}/></label>}
   <label>{say('مهلة إخطار الاستقالة من الموظف (يوم)','Resignation notice from the employee (days)')}<input type="number"min="0"value={draft.resignNoticeDays}onChange={e=>setD('resignNoticeDays',Number(e.target.value))}/></label>
   <label className="end-check"><input type="checkbox"checked={draft.resignDeduct}onChange={e=>setD('resignDeduct',e.target.checked)}/>{say('لو الموظف ماادّاش الإخطار كامل، الأيام الناقصة تتخصم من مستحقاته','Deduct missed resignation notice from dues')}</label>
   <label>{say('المستحقات بتتصرف خلال (يوم عمل، 0 = مايتكتبش)','Dues paid within (working days, 0 = hide)')}<input type="number"min="0"value={draft.payDays}onChange={e=>setD('payDays',Number(e.target.value))}/></label>
  </div>
  <h4>{say('المكافأة حسب سبب انتهاء العقد','Award by reason')}</h4>
  <p className="hint">{say('المكافأة = عدد شهور من الأجر عن كل سنة خدمة. ممكن تحط نسبة لحد عدد سنين ونسبة تانية بعدها، وأقل مدة خدمة تستحق، ونسبة من المكافأة (مثلًا الاستقالة 50٪).','Award = months of wage per year of service: one rate up to a number of years and another after, a minimum service, and a percentage of the award.')}</p>
  <div className="table-wrap"><table className="end-rules"><thead><tr><th>{say('السبب','Reason')}</th><th>{say('شهر عن كل سنة','Months per year')}</th><th>{say('لحد كام سنة (0 = كل المدة)','Up to years (0 = all)')}</th><th>{say('بعدها شهر عن كل سنة','After that, months per year')}</th><th>{say('أقل مدة (سنين)','Min. years')}</th><th>{say('نسبة من المكافأة ٪','% of award')}</th><th>{say('مقابل الإخطار','Notice pay')}</th></tr></thead>
  <tbody>{END_REASONS.map(r=>{const x=draft.rules[r];return <tr key={r}><th>{REASON_LABEL[r][ar?0:1]}</th>
   <td data-l={say('شهر عن كل سنة','Months per year')}><input type="number"min="0"step="0.25"aria-label={say('شهر عن كل سنة','Months per year')}value={x.rateFirst}onChange={e=>setR(r,'rateFirst',Number(e.target.value))}/></td>
   <td data-l={say('لحد كام سنة','Up to years')}><input type="number"min="0"aria-label={say('لحد كام سنة','Up to years')}value={x.threshold}onChange={e=>setR(r,'threshold',Number(e.target.value))}/></td>
   <td data-l={say('بعدها','After that')}><input type="number"min="0"step="0.25"aria-label={say('بعدها','After that')}disabled={!x.threshold}value={x.threshold?x.rateAfter:x.rateFirst}onChange={e=>setR(r,'rateAfter',Number(e.target.value))}/></td>
   <td data-l={say('أقل مدة','Min. years')}><input type="number"min="0"aria-label={say('أقل مدة','Min. years')}value={x.minYears}onChange={e=>setR(r,'minYears',Number(e.target.value))}/></td>
   <td data-l={say('نسبة','Percent')}><input type="number"min="0"max="100"aria-label={say('نسبة','Percent')}value={x.percent}onChange={e=>setR(r,'percent',Number(e.target.value))}/></td>
   <td data-l={say('مقابل الإخطار','Notice pay')}><input type="checkbox"aria-label={say('مقابل الإخطار','Notice pay')}checked={x.notice}onChange={e=>setR(r,'notice',e.target.checked)}/></td></tr>})}</tbody></table></div>
  <label className="end-note">{say('ملاحظة بتظهر تحت كل حساب ومطبوعة (اختياري)','Note shown under every calculation (optional)')}<textarea rows={2}maxLength={600}value={draft.note}onChange={e=>setD('note',e.target.value)}/></label>
  <div className="end-actions"><button className="button primary"disabled={busy}onClick={()=>void save()}><Save size={16}/>{say('احفظ السياسة','Save policy')}</button><button className="button"disabled={busy}onClick={()=>setDraft(DEFAULT_END_POLICY)}><RotateCcw size={16}/>{say('رجّع القيم الافتراضية','Reset to defaults')}</button>{msg&&<small role="status">{msg}</small>}</div>
 </div>}
 </section>
}
