'use client';
import {useEffect,useMemo,useState} from 'react';
import {getClient} from '../lib/client';
import {loadWorkspace} from '../lib/transport';
import {csv,type Run} from '../lib/pay-run';
import {audit,defaults,forecast,fmt,shift,sum,severity,type Data,type Period,type Plan} from '../lib/finance-review';
import type {CaseRow} from '../lib/people-five';

export async function read(t:string,m:string,signal:AbortSignal,ask=false):Promise<Data>{
 const client=getClient()!;
 const payroll=async(month:string):Promise<Run>=>{
 if(s?.me.role==='hr'){
 const delegated=await client.rpc('hodoory_finance_access',{t,m:month}).abortSignal(signal);
 if(delegated.error||!delegated.data?.rows)throw Error('ACCESS');
 return delegated.data
 }
 const result=await (ask?client.rpc('hodoory_ask_read',{src:'forecast',p_tenant:t,p_from:month+'-01'}):client.rpc('payroll_four',{t,m:month,op:'view',args:{}})).abortSignal(signal);
 if(result.error||!result.data?.rows)throw Error('RUN');return result.data
 };
 const s=await loadWorkspace(t,m,true);
 if(!s||s.company.id!==t||!['owner','hr'].includes(s.me.role)||signal.aborted)throw Error('ACCESS');
 const run=await payroll(m),past:Period[]=[],missing:string[]=[];
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:s.company.policy.timezone||'Africa/Cairo'}).format(new Date());
 const people=s.me.role==='hr'?null:await client.rpc('hodoory_people',{t,op:'view',p:{}}).abortSignal(signal);
 const contracts=!people?(run as Run&{contracts:Data['contracts']}).contracts:people.error||!people.data?.owner?null:(people.data.cases as CaseRow[]).filter(x=>x.kind==='contract'&&x.status==='done'&&x.signature&&x.until_date).map(x=>({employee:x.employee,starts:x.starts,until_date:x.until_date!}));
 const months=[...new Set([shift(m,-1),...s.closedMonths.filter(x=>x<m).sort().reverse().slice(0,6)])].slice(0,6);
 for(const month of months){
 if(signal.aborted)throw Error('ABORTED');
 try{const p=await payroll(month);if(p.locked)past.push({month,rows:p.rows})}catch(e){if(s.me.role==='hr')throw e;missing.push(month)}
 }
 return {s,run,month:m,today,past,contracts,missing}
}
function download(rows:(string|number)[][],file:string){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}));a.download=file+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
const fields:[Exclude<keyof Plan,'renew'>,string,number,number][]=[
 ['raise','زيادة الأساسي للمستمرين %',0,300],['hires','موظفون جدد',0,10000],['salary','متوسط أجر الموظف الجديد',0,10000000],['departures','مغادرات بمتوسط التكلفة',0,10000],['ot','تغيّر الإضافي %',-100,500],['insurance','عبء تأميني مفترض على الزيادة والتعيينات %',0,100],['extra','التزامات شهرية إضافية',0,100000000],['turnover','دوران سنوي مع إحلال %',0,100],['exitCost','تكلفة إحلال الفرد',0,10000000],['budget','ميزانية شهرية للمقارنة',0,1000000000],['starts','شهر بدء التغيير من ١ إلى ١٢',1,12]
];
const header=['الشهر','دون تغيير','الأساسي','الزيادة','التعيينات','بدلات ومتغير','الإضافي','تأمين الشركة','الإحلال','التزامات أخرى','تكلفة معرّضة لانتهاء العقود','المخطط','الفرق','فوق الميزانية'];
function Simulation({data}:{data:Data}){
 const [p,set]=useState<Plan>(defaults),[branch,scope]=useState(''),[saved,save]=useState<Plan>();
 const f=useMemo(()=>forecast(data,p,branch),[data,p,branch]);
 const first=f.schedule[0],total=sum(f.schedule,x=>x.total),base=sum(f.schedule,x=>x.recurring);
 const table=f.schedule.map((x,i)=>[x.month,x.recurring,x.basic,x.increase,x.hires,x.other,x.overtime,x.insurance,x.replacement,i+1>=p.starts?p.extra:0,x.exposure,x.total,x.difference,x.gap??'—']);
 const losses=f.schedule.filter(x=>x.gap!==null&&x.gap>0);
 const compared=f.history.filter(x=>x.cost>0);
 const overs=compared.filter(x=>x.cost>p.budget);
 const annualRoom=p.budget*12-total;
 const warnings=[p.hires&&!p.salary?'حدد أجر التعيينات الجديدة':'',p.departures>f.active?'المغادرات تتجاوز العدد المستمر':'',p.turnover&&!p.exitCost?'أدخل تكلفة الإحلال':''].filter(Boolean);
 const opts=[['دون تغيير',defaults],['التجربة الحالية',p],...(saved?[['التجربة المحفوظة',saved]]:[]),['ضغط إضافي +25 نقطة', {...p,ot:p.ot+25}],['ترشيد الإضافي −25 نقطة',{...p,ot:Math.max(-100,p.ot-25)}],['تجميد التعيين',{...p,hires:0}],['عدم تجديد العقود المحددة',{...p,renew:false}]] as [string,Plan][];
 const scenarios=opts.map(([label,plan])=>{
 const schedule=forecast(data,plan,branch).schedule;
 return [label,...[1,3,6,12].map(n=>sum(schedule.slice(0,n),x=>x.total))]
 });
 return <>
 <label>نطاق التوقع<select value={branch} onChange={e=>{scope(e.target.value);save(undefined);set(defaults)}}><option value="">كل الشركة</option>{data.s.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
 <p>{f.count} ملفًا · {f.active} مستمرًا · {data.run.locked?'شهر مقفول':'مسير مفتوح'} · {f.elapsed} يومًا تقويميًا · {data.past.length} أشهر مقفولة متاحة</p>
 <div className="fin-metrics">{[['صافي المسير',f.net],['تكلفة المسير المسجلة',f.actual],['تكلفة نهاية الشهر المقدّرة',f.expected],['تكلفة الشهر السابق',f.previous?.cost],['فرق المسجل عن الميزانية',p.budget?f.actual-p.budget:null],['فرق التوقع عن الميزانية',p.budget?f.expected-p.budget:null]].map(([k,v])=><div key={k}><small>{k}</small><b>{typeof v==='number'?fmt(v):'—'}</b></div>)}</div>
 {(!data.past.length||f.legacy||data.missing.length>0||!data.contracts||!f.count||!f.elapsed)&&<p className="fin-note">التغطية محدودة. {f.legacy?'بعض التكاليف تقريبية. ':''}{!data.contracts?'تعذر تحميل العقود. ':''}{data.missing.join('، ')} راجع البيانات والافتراضات قبل اتخاذ قرار.</p>}
 <details><summary>أساس التقدير والأشهر المرجعية والعقود</summary>
 <p>المسجل يشمل الأجر وحصة الشركة والمصروفات. في الشهر الجاري نضيف تقدير ما تبقى من اليومية والساعة والإضافي حسب متوسط الأيام التقويمية المنقضية، وقبل مرور أسبوع نفضل متوسط التاريخ المقفول المتاح. لا نتنبأ بخصم أو عمولة لم تسجل. لا نعيد إسقاط شهر مقفول.</p>
 <p>نبدأ من الشهر التالي. نستمر بالأساسي بعد الزيادة الحالية والبدلات والمتغير الثابت والحافز الشهري وحصة الشركة المسجلة ومتوسط الإضافي المتاح حتى ٦ أشهر مقفولة، وإلا نستخدم تقدير الشهر. لا نكرر مكافأة ربع سنوية أو عمولة أو مصروفًا عارضًا أو تسوية أو نهاية خدمة. أضف الالتزامات المتوقعة يدويًا.</p>
 <p>العقود الموقّعة المعتمدة تحدد تواريخ المخاطر، والأجر من المسير. لا يتوقف أجر تلقائيًا. عدم التجديد يستبعد الأيام التالية لنهاية آخر عقد معروف بدءًا من سريان التجربة. المغادرات تخفض التكلفة بالمتوسط، والدوران يفترض إحلالًا مع ثبات العدد. نسبة التأمين الإضافية افتراض تخطيطي فقط. التجميع حسب الفرع الحالي.</p>
 {f.history.map(x=><p key={x.month}>{x.month} · تكلفة {fmt(x.cost)} · إضافي {fmt(x.ot)}</p>)}
 <h4>العقود المنتهية أو التي تنتهي في الأفق</h4>{f.expiring.map((x,i)=><p key={i}>{x.name} · {x.date}</p>)}{!f.expiring.length&&'لا توجد تواريخ مطابقة في البيانات المتاحة'}</details>
 <h3>ماذا لو؟</h3><p>غيّر الأرقام للمقارنة فقط. تبدأ التجربة في {f.schedule[p.starts-1]?.month} ولا تغيّر راتبًا أو عقدًا.</p>
 <div className="fin-fields">{fields.map(([k,label,min,max])=><label key={k}>{label}<input type="number" name={'sim_'+k} min={min} max={max} step={['hires','departures','starts'].includes(k)?1:.01} value={p[k]||''} placeholder="0" onChange={e=>{const n=Number(e.target.value);if(Number.isFinite(n))set({...p,[k]:Math.max(min,Math.min(max,['hires','departures','starts'].includes(k)?Math.trunc(n):n))})}}/></label>)}</div>
 <label><input type="checkbox" checked={p.renew} disabled={!data.contracts} onChange={e=>set({...p,renew:e.target.checked})}/> افتراض استمرار العقود بعد انتهائها</label>
 <div><button className="button" disabled={!!warnings.length} onClick={()=>save(p)}>احتفظ للمقارنة مؤقتًا</button><button className="button" onClick={()=>set(defaults)}>إعادة ضبط</button></div>
 {warnings.length?<p role="alert">{warnings.join(' · ')}</p>:<>
 <div className="fin-metrics">{[['الشهر التالي',first.total],['فرق الشهر التالي',first.difference],['تكلفة ١٢ شهرًا',total],['الفرق السنوي',total-base]].map(([k,n])=><div key={k}><small>{k}</small><b>{fmt(+n)}</b></div>)}</div>
 <section className="guide"><h3>قدرة الميزانية على استيعاب الخطة</h3>
 {p.budget?<><p>{losses.length?'أول تجاوز في '+losses[0].month+' · '+losses.length+' أشهر فوق الحد · مجموع التجاوزات قبل المقاصة '+fmt(sum(losses,x=>x.gap||0)):'لا يظهر تجاوز شهري ضمن الافتراضات الحالية.'}</p>
 <p>{annualRoom<0?'العجز السنوي ':'المتاح سنويًا '}{fmt(Math.abs(annualRoom))} · أعلى تكلفة شهرية {fmt(Math.max(...f.schedule.map(x=>x.total)))}</p>
 {compared.length>=3?<p>لو طُبقت نفس الميزانية على الأشهر المقفولة، لتجاوزتها التكلفة في {overs.length} من {compared.length} ({fmt(100*overs.length/compared.length)}٪). ده تكرار تاريخي وليس احتمالًا مضمونًا للمستقبل.</p>:<p>نحتاج ٣ أشهر مقفولة بتكلفة موجبة على الأقل لعرض تكرار تجاوز الميزانية.</p>}</>:<p>أدخل الميزانية الشهرية لمقارنة الخطة بسقف الإنفاق ومعرفة أول شهر يتجاوزه.</p>}
 <p>نطاق تكلفة السنة بين السيناريوهات المعروضة {fmt(Math.min(...scenarios.map(x=>Number(x[4]))))} – {fmt(Math.max(...scenarios.map(x=>Number(x[4]))))}. يعتمد على مدخلاتك وعلى السيناريو المحفوظ إن وجد.</p></section>
 <h3>مقارنة السيناريوهات · تكاليف تراكمية</h3>
 <Grid head={['الخطة','شهر','٣ أشهر','٦ أشهر','سنة']} rows={scenarios}/>
 <h3>تفصيل شهري</h3><Grid head={header} rows={table}/>
 <button className="button" onClick={()=>download([['التوقع',data.month,data.s.company.policy.currency,data.s.branches.find(b=>b.id===branch)?.name||'الشركة'],...fields.map(([k,label])=>[label,p[k]]),['تجديد',p.renew?'نعم':'لا'],header,...table,['الخطة','شهر','٣ أشهر','٦ أشهر','سنة'],...scenarios],'forecast-'+data.month)}>تنزيل التوقعات CSV</button>
 </>}
 </>
}
function Grid({head,rows}:{head:string[];rows:(string|number)[][]}){return <div className="table-scroll"><table><thead><tr>{head.map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{typeof v==='number'?fmt(v):v}</td>)}</tr>)}</tbody></table></div>}
function Review({data}:{data:Data}){
 const [level,filter]=useState(''),[q,search]=useState(''),[threshold,set]=useState(25),[count,show]=useState(30);
 const flags=useMemo(()=>audit(data,threshold),[data,threshold]);
 const hits=flags.filter(x=>(!level||level===String(x.level))&&[x.name,x.title,x.group,x.why].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
 return <>
 <p>مراجعة للقراءة فقط · {data.run.rows.length} ملفًا. تشمل المقارنة المسير المحفوظ والسجلات المتاحة، وقد تتغير بيانات الموظف بعد قفل الشهر. الملاحظة لا تثبت تكرارًا أو مخالفة.</p>
 <div className="fin-metrics">{severity.map((x,i)=><button key={x} aria-pressed={String(i)===level} onClick={()=>filter(level===String(i)?'':String(i))}><small>{x}</small><b>{flags.filter(f=>f.level===i).length}</b></button>)}</div>
 <div className="fin-fields"><label>بحث بالموظف أو البند<input value={q} onChange={e=>search(e.target.value)}/></label><label>حد تغير الأجور<select value={threshold} onChange={e=>set(+e.target.value)}>{[10,15,20,25,30,40,50].map(n=><option key={n} value={n}>{n}%</option>)}</select></label></div>
 <div>{hits.length} نتيجة <button className="button" onClick={()=>{filter('');search('')}}>كل النتائج</button>
 <button className="button" disabled={!hits.length} onClick={()=>download([['الشهر','الموظف','الحالة','الفحص','التفاصيل','الإجراء'],...hits.map(x=>[data.month,x.name,severity[x.level],x.title,x.why,x.action])],'review-'+data.month)}>تنزيل المراجعة CSV</button></div>
 <div>{hits.slice(0,count).map((x,i)=><article className={'fin-level-'+x.level} key={i}><small>{severity[x.level]} · {x.group}</small><h3>{x.name} · {x.title}</h3><p>{x.why}</p><b>{x.action}</b></article>)}</div>
 {hits.length>count&&<button className="button" onClick={()=>show(count+30)}>عرض المزيد</button>}</>
}
export default function Finance({tenant,month}:{tenant:string;month:string}){
 const [data,set]=useState<Data>(),[failed,fail]=useState(false),[version,retry]=useState(0),[sim,tab]=useState(false);
 useEffect(()=>{const controller=new AbortController();set(undefined);fail(false);
 read(tenant,month,controller.signal).then(d=>{if(!controller.signal.aborted)set(d)}).catch(()=>{if(!controller.signal.aborted)fail(true)});
 return()=>controller.abort()},[tenant,month,version]);
 return <section className="people5 finance" dir="rtl">
 <div className="hr5-tabs"><button aria-pressed={!sim} onClick={()=>tab(false)}>المراجع المالي الذكي</button><button aria-pressed={sim} onClick={()=>tab(true)}>التوقعات المالية</button></div>
 <div>{month} · {data?.s.company.policy.currency} <button className="button" onClick={()=>retry(version+1)}>تحديث البيانات وإعادة الضبط</button></div>
 {!data?<p role="status">{failed?'تعذر تحميل المسير. راجع الصلاحية والاتصال.':'جارٍ مطابقة المسير بالأشهر المقفولة…'}</p>:<><div hidden={sim}><Review data={data}/></div><div hidden={!sim}><Simulation data={data}/></div></>}
 </section>
}
