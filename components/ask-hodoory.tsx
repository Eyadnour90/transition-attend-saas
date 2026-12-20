'use client';
import{useEffect,useRef,useState}from'react';
import{Send,MessageSquare,FileDown,FileSpreadsheet,RotateCcw}from'lucide-react';
import type{Snapshot,Lang}from'../lib/types';
import{askExportCommand}from'../lib/ask-hodoory-conversation';
import{pair,pairAnswer}from'../lib/ask-pair';
import{fluent}from'../lib/ask-fluent';
import{topic}from'../lib/ask-topics';
import{direct}from'./ask-direct';
import{reviewPolicySnapshot}from'../lib/ask-hodoory-policy-review';
import{askQuestionNow}from'../lib/ask-hodoory-clock';
import{companyReader}from'../lib/staff-access';
import{normalizeArabic,type AskPlan,type AskChoice,type AskOverrides}from'../lib/ask-hodoory-language';
import{answerAskQuestion,askReadRange,type AskAnswer}from'../lib/ask-hodoory-answer';
import{reportMonths,type ReportBundle}from'../lib/reports';
import{readRequest}from'../lib/read-request';
import{getClient}from'../lib/client';
import ReportTable from'./report-table';
import AskReportDetails from'./ask-report-details';
import{askExamples,searchAskExamples}from'../lib/ask-hodoory-vocabulary';
type Phrase={question:string;correction:string};
type Turn={info?:string;id:number;question:string;answer:AskAnswer};
const examples=['قارن التأخير بين امبارح والنهارده','مين جه بعد معاده امبارح؟','مين نسي يبصم خروج النهارده؟','إزاي أستخدمك؟','التأخير بيتحسب إزاي؟','اشرح حساب مرتب الموظف','مين اتأخر أكتر من 3 مرات أو غاب يومين الشهر ده؟','المتأخرين اللي مالهمش إذن معتمد الشهر ده','راجع البيانات الشهر ده','إحنا هندفع كام مرتبات الشهر ده؟'];
export default function AskHodoory({state,lang,review,logo}:{state:Snapshot;lang:Lang;review:boolean;logo:string}){
 const[alias,setAlias]=useState(''),[target,setTarget]=useState('مين اتأخر الشهر ده'),[tested,setTested]=useState<Phrase|null>(null);
 const[misses,setMisses]=useState<Record<string,number>>({});
 const[helpSearch,setHelpSearch]=useState(''),[helpCategory,setHelpCategory]=useState('الكل');
 const[phrases,setPhrases]=useState<Phrase[]>([]),[correcting,setCorrecting]=useState<Turn|null>(null);
 const[question,setQuestion]=useState(''),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[exporting,setExporting]=useState('');const sequence=useRef(0),lastPlan=useRef<AskPlan|undefined>(undefined),input=useRef<HTMLTextAreaElement>(null),end=useRef<HTMLDivElement>(null);
 useEffect(()=>{sequence.current++;setAlias('');setTested(null);setMisses({});setTurns([]);setQuestion('');setError('');setBusy(false);setPhrases([]);setCorrecting(null);lastPlan.current=undefined;let cancelled=false;if(!review&&companyReader(state)){const client=getClient();if(client)void readRequest(signal=>client.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'list'}).abortSignal(signal),15000).then(({data,error})=>{if(!cancelled&&!error&&Array.isArray(data))setPhrases(data as Phrase[])}).catch(()=>{})}return()=>{cancelled=true;sequence.current++}},[state.company.id,state.me.id,state.me.role,review]);
 useEffect(()=>{if(turns.length)end.current?.scrollIntoView({block:'nearest'})},[turns.length]);
 async function ask(raw=question,overrides:AskOverrides={},trial=false){
  if(!trial)setTested(null);if(busy||exporting||!raw.trim()||!companyReader(state))return;const output=askExportCommand(raw);if(output){const last=turns.at(-1)?.answer.ok?turns.at(-1):undefined;if(last){await exportAnswer(last,output);setQuestion('')}else setError('اطلب تقريرًا أولًا لتصديره.');return}setError('');const id=++sequence.current;setBusy(true);
  try{
   const actualNow=new Date().toISOString(),questionNow=askQuestionNow(state,review,actualNow);const saved=!correcting&&!trial?phrases.find(p=>p.question===normalizeArabic(raw)):undefined;const key=!correcting&&!saved?topic(raw):undefined;
   if(key){
    const info=await direct(key,state,questionNow,review);
    if(id===sequence.current){setTurns(t=>[...t.slice(-5),{id,question:raw,info,answer:{ok:false,message:'',choices:[]}}]);lastPlan.current=undefined;setQuestion('')}
    return
   }
   const sides=!correcting&&!saved&&!trial?pair(raw,state,questionNow):undefined;
   if(typeof sides==='string'){setTurns(t=>[...t.slice(-5),{id,question:raw,answer:{ok:false,message:sides,choices:[]}}]);return}
   const parsed=sides?{ok:true as const,plan:sides[0]}:fluent(saved?.correction||raw,state,questionNow,overrides,correcting||saved||trial?undefined:lastPlan.current);
   if(!parsed.ok){
    if(id===sequence.current&&state.me.role==='owner'){
     const category=parsed.choices.some(c=>c.employee||c.branch)?'اسم أو فرع ملتبس':/فترة|تاريخ/.test(parsed.message)?'فترة غير محددة':/نفي|غياب/.test(parsed.message)?'نفي أو غياب':/صلاح|Premium/.test(parsed.message)?'نطاق الوصول':'صياغة تحتاج توضيحًا';
     setMisses(prev=>({...prev,[category]:(prev[category]||0)+1}))
    }
    if(id===sequence.current)setTurns(t=>[...t.slice(-5),{id,question:raw,answer:parsed}]);return}
   const plan=parsed.plan;
   const compute=async(plan:AskPlan)=>{const range=askReadRange(plan);let bundle:ReportBundle;
   if(review)bundle={...range,generatedAt:questionNow,snapshots:reportMonths(range.from,range.to).map(month=>({month,state:plan.capability?.mode==='policy'?reviewPolicySnapshot(state,plan.asOfDay):state}))};
   else{const client=getClient();if(!client)throw Error('NOT_CONNECTED');const policy=plan.capability?.mode==='policy',rich=!!plan.capability,lean=!rich&&!plan.comparison&&['late','attendance','headcount'].includes(plan.kind),leanPay=!rich&&plan.kind==='payroll'&&(!plan.comparison||!!plan.explainPayroll);const args=policy?{p_tenant:state.company.id,p_day:plan.asOfDay,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:lean?{p_tenant:state.company.id,p_from:range.from,p_to:range.to,p_topic:plan.kind,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:leanPay?{p_tenant:state.company.id,p_from:range.from,p_to:range.to,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:{p_tenant:state.company.id,p_from:range.from,p_to:range.to};const{data,error}=await readRequest(signal=>client.rpc(policy?'hodoory_ask_policy':lean?'hodoory_ask_operational':leanPay?'hodoory_ask_payroll':'hodoory_reports',args).abortSignal(signal),30000);if(error)throw error;bundle=data as ReportBundle}
   return answerAskQuestion(bundle,plan)};
   let answer=sides?pairAnswer(await compute(sides[0]),await compute(sides[1])):await compute(plan);
   if(id===sequence.current&&trial&&answer.ok)setTested({question:normalizeArabic(alias),correction:raw});
   if(answer.ok&&saved)answer={...answer,report:{...answer.report,notes:['استخدمت صياغتك المحفوظة: '+saved.correction,...answer.report.notes]}};if(review&&answer.ok)answer={...answer,generatedAt:actualNow,report:{...answer.report,notes:['بيانات عرض تجريبية حسب تاريخ مساحة العرض: '+plan.asOfDay,...answer.report.notes]}};if(id===sequence.current){setTurns(t=>[...t.slice(-5),{id,question:raw,answer}]);if(answer.ok)lastPlan.current=sides?undefined:plan;setQuestion('')}
   if(id===sequence.current&&answer.ok&&correcting){const phrase={question:normalizeArabic(correcting.question),correction:raw};if(review){setPhrases(p=>[phrase,...p.filter(x=>x.question!==phrase.question)].slice(0,30));setCorrecting(null)}else{const client=getClient();const result=await readRequest(signal=>client!.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'save',p_question:phrase.question,p_correction:phrase.correction}).abortSignal(signal),15000).catch(()=>({data:null,error:true}));if(id===sequence.current){if(result.error)setError('التقرير جاهز، لكن تعذر حفظ الصياغة. الحد الأقصى 30 صياغة؛ احذف واحدة أو حاول مجددًا.');else{setPhrases(result.data as Phrase[]);setCorrecting(null)}}}}
  }catch{if(id===sequence.current)setError('تعذرت قراءة البيانات كاملة الآن. حاول مجددًا أو اختر فترة أقصر. لم يتم إنشاء إجابة من بيانات ناقصة.')}finally{if(id===sequence.current)setBusy(false)}
 }
 async function exportAnswer(turn:Turn,format:'xlsx'|'pdf'){
  if(!turn.answer.ok||exporting||busy)return;const answer=turn.answer;setExporting(turn.id+format);setError('');
  try{const exports=await import('../lib/report-export');const ctx={company:state.company.name,logo,lang:'ar' as const,from:answer.plan.from,to:answer.plan.to,generatedAt:answer.generatedAt,filters:answer.scope};await(format==='xlsx'?exports.exportReportExcel:exports.exportReportPDF)({...answer.report,notes:['السؤال: '+turn.question,'الإجابة: '+answer.text,...answer.report.notes]},ctx)}catch{setError('تعذر تجهيز الملف. يمكنك إعادة التحميل؛ الإجابة ما زالت ظاهرة.')}finally{setExporting('')}
 }
 async function removePhrase(p:Phrase){if(busy||exporting)return;setBusy(true);const id=sequence.current;try{if(!review){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const result=await readRequest(signal=>c.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'delete',p_question:p.question}).abortSignal(signal),15000);if(result.error)throw result.error}if(id===sequence.current)setPhrases(rows=>rows.filter(x=>x.question!==p.question))}catch{if(id===sequence.current)setError('تعذر حذف الصياغة الآن.')}finally{if(id===sequence.current)setBusy(false)}}
 async function approve(){
 if(!tested||busy||review||state.me.role!=='owner'||tested.question!==normalizeArabic(alias)||tested.correction!==target)return;
 const id=++sequence.current;setBusy(true);
 try{const r=await readRequest(signal=>getClient()!.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'save',p_question:tested.question,p_correction:tested.correction}).abortSignal(signal),15000);
 if(id!==sequence.current)return;if(r.error||!Array.isArray(r.data))throw Error('SAVE');
 setPhrases(r.data as Phrase[]);setTested(null);setAlias('');setError('')
 }catch{if(id===sequence.current)setError('تعذر اعتماد الصياغة. تأكد من الحد الأقصى للصياغات المحفوظة.')}finally{if(id===sequence.current)setBusy(false)}
 }
 if(!companyReader(state))return null;
 return <section className="ask-hodoory"aria-label="اسأل حضوري">
 <header className="ask-heading"><span className="ask-symbol"><MessageSquare size={25}/></span><div><h2>اسأل حضوري</h2><p>اكتب بالفصحى أو العامية المصرية. الإجابة من بيانات شركتك، ومعها الفترة والتفاصيل.</p></div>{turns.length>0&&<button className="button small"disabled={busy||!!exporting}onClick={()=>{sequence.current++;setTurns([]);lastPlan.current=undefined;setCorrecting(null);setError('')}}><RotateCcw size={15}/>محادثة جديدة</button>}</header>
 <p className="ask-guidance">اسأل عن الحضور، التأخير، الغياب المسجل، الرواتب، الإجازات والأذونات{state.company.plan==='premium'?'، والسلف والأقساط':''}. لو الاسم أو السؤال يحتمل أكثر من معنى، سأطلب توضيحًا.</p>
 <p className="report-note">بعد الإجابة جرّب: «قارن التأخير بين امبارح والنهارده»، «طب فرع القاهرة بس»، «رتبهم بالدقايق»، «شيل اللي أقل من نص ساعة»، «نزّلهم PDF». تبدأ الأسئلة الجديدة بموضوع جديد؛ التعديلات القصيرة تستخدم آخر تقرير.</p>
 <p className="report-note">تقدر تسأل عن السياسة الحالية، شرح راتب موظف، أو مراجعة البيانات. في الشروط المركبة استخدم «و» أو «أو»؛ أعرض تفسير الشرط ومراجع الحساب مع النتيجة.</p><div className="ask-examples"aria-label="أمثلة للأسئلة"> {[...examples,'عدد الفروع',...(!review&&state.me.role==='owner'?['العقود اللي هتنتهي الشهر ده','التوظيف','مؤشرات الأداء','التوقعات المالية']:[])].map(example=><button type="button"disabled={busy||!!exporting}key={example}onClick={()=>{setQuestion(example);input.current?.focus()}}>{example}</button>)}</div>
 <details className="ask-details ask-help"><summary>مكتبة الأسئلة والمصطلحات العامة</summary><p className="report-note">أمثلة جاهزة لأي شركة. المصطلحات العامة مثل الحوافز والبونص متكافئة هنا. حساب الرواتب حسب سياسة شركتك، وأسماء الموظفين والفروع تُقرأ كما هي مسجلة.</p><div className="ask-help-filters"><label>ابحث عن سؤال<input type="search"value={helpSearch}onChange={e=>setHelpSearch(e.target.value)}placeholder="مثال: رواتب، تأخير، إجازات"/></label><label>نوع التقرير<select value={helpCategory}onChange={e=>setHelpCategory(e.target.value)}>{['الكل',...new Set(askExamples.filter(x=>!x.premium||state.company.plan==='premium').map(x=>x.category))].map(c=><option key={c}>{c}</option>)}</select></label></div><div className="ask-examples">{searchAskExamples(helpSearch,helpCategory,state.company.plan==='premium').map(e=><button type="button"key={e.question}disabled={busy||!!exporting}onClick={()=>{setQuestion(e.question);input.current?.focus()}}>{e.question}</button>)}</div>{!searchAskExamples(helpSearch,helpCategory,state.company.plan==='premium').length&&<p className="report-note">لا توجد أمثلة مطابقة. جرّب كلمة أخرى أو اختر الكل.</p>}</details>
 {review&&<p className="report-note">نسخة عرض: الإجابات تعتمد على البيانات التجريبية التي أدخلتها فقط.</p>}
 {state.me.role==='owner'&&<details className="ask-details"><summary>تطوير اسأل حضوري</summary>
 <p>أسباب طلب التوضيح في الجلسة الحالية فقط. العدادات لا تخزن الأسماء أو نص السؤال. لتعليم المساعد صياغة تخص حسابك، اختر «وضح قصدي بصياغة كاملة» ثم جرّب التقرير الصحيح. تقدر تحذف الربط من صياغاتي المحفوظة.</p>
 {!Object.keys(misses).length?'لا توجد توضيحات مطلوبة حتى الآن.':Object.entries(misses).sort((a,b)=>b[1]-a[1]).map(([label,count])=><p key={label}>{label} · {count}</p>)}
 {!review&&<fieldset className="guide" disabled={busy||!!exporting||!!correcting}>
 <legend>اربط عبارة بتقرير لحسابك في هذه الشركة</legend>
 <p>اكتب عبارة عامة بدون أسماء أو أرقام، ثم اختبر التقرير وراجع النتيجة أسفل المحادثة قبل الاعتماد. بعد الحفظ اكتب العبارة نفسها لاستدعائه.</p>
 <label>العبارة الجديدة<input maxLength={80} value={alias} placeholder="مثلًا كشف أول اليوم" onChange={e=>{setAlias(e.target.value);setTested(null)}}/></label>
 <label>التقرير<select value={target} onChange={e=>{setTarget(e.target.value);setTested(null)}}>{['مين اتأخر الشهر ده','مين حضر النهارده','مين غاب امبارح','انصراف ناقص النهارده','إجمالي دقائق التأخير الشهر ده','اعرض الإجازات المعلقة الشهر ده','اعرض الأذونات المعلقة الشهر ده','صافي الرواتب الشهر ده','إجمالي الخصومات الشهر ده','ملخص إداري الشهر ده'].map(x=><option key={x}>{x}</option>)}</select></label>
 <button className="button small" type="button" disabled={!/^[ء-ي ]{4,80}$/.test(normalizeArabic(alias))||!!topic(alias)} onClick={()=>{setTested(null);void ask(target,{},true)}}>اختبار التقرير</button>
 {tested&&<button className="button" type="button" onClick={()=>void approve()}>اعتماد الربط بعد مراجعة النتيجة</button>}</fieldset>}</details>}
 <div className="ask-conversation"aria-live="polite"aria-busy={busy}>{turns.map(turn=><article className="ask-turn"key={turn.id}><div className="ask-question"><span>سؤالك</span><p>{turn.question}</p></div>{turn.info?<div className="ask-response"><p>{turn.info}</p></div>:turn.answer.ok?<><div className="ask-response"><p>{turn.answer.text}</p>{['late','attendance'].includes(turn.answer.plan.kind)&&!turn.answer.plan.group&&!turn.answer.plan.capability&&!turn.answer.plan.comparison&&turn.answer.report.rows.length>0&&<p>من النتائج — {turn.answer.report.rows.slice(0,5).map(row=>row[0]).join('، ')}</p>}<small>المصدر — {turn.answer.report.title}</small><small>{turn.answer.scope}</small><small>وقت قراءة البيانات: {new Date(turn.answer.generatedAt).toLocaleString('ar-EG')}</small></div><div className="report-summary">{turn.answer.report.summary.map((metric,i)=><div key={i}><span>{metric.label}</span><strong>{typeof metric.value==='number'?metric.value.toLocaleString('ar-EG',{maximumFractionDigits:2}):metric.value}</strong></div>)}</div><h3 className="ask-report-title">{turn.answer.report.title}</h3><ReportTable data={turn.answer.report}lang="ar"/>{turn.answer.report.sections?.map((part,i)=><AskReportDetails key={i}data={part}/>)}<div className="report-definitions">{turn.answer.report.notes.map((note,i)=><p key={i}>{note}</p>)}</div><div className="ask-exports"><button className="button"disabled={busy||!!exporting}onClick={()=>{setCorrecting(turn);setQuestion('');input.current?.focus()}}>مش ده قصدي — صحح السؤال</button><button className="button"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'xlsx')}><FileSpreadsheet size={16}/>{exporting===turn.id+'xlsx'?'جاري التجهيز…':'تحميل Excel'}</button><button className="button primary"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'pdf')}><FileDown size={16}/>{exporting===turn.id+'pdf'?'جاري التجهيز…':'تحميل PDF'}</button></div></>:<div className="ask-clarification"><p>{turn.answer.message}</p><button className="button small"disabled={busy||!!exporting}onClick={()=>{setCorrecting(turn);setQuestion('');input.current?.focus()}}>وضح قصدي بصياغة كاملة</button>{turn.answer.choices.length>0&&<div className="ask-choices">{turn.answer.choices.map((choice:AskChoice,i)=><button className="button small"key={i}disabled={busy||!!exporting}onClick={()=>void ask(choice.question||turn.question,{employee:choice.employee,branch:choice.branch})}>{choice.label}</button>)}</div>}</div>}</article>)}{!busy&&turns.at(-1)?.answer.ok&&lastPlan.current?.kind==='late'&&!lastPlan.current.capability&&!lastPlan.current.comparison&&<div className="ask-choices">{['عددهم كام؟','اتأخروا قد إيه؟','كام مرة؟','والشهر اللي فات؟'].map(x=><button key={x} disabled={!!exporting} className="button small" onClick={()=>void ask(x)}>{x}</button>)}</div>}{busy&&<p className="ask-loading"role="status">أقرأ البيانات وأحسب التقرير…</p>}<div ref={end}/></div>
 {phrases.length>0&&<details className="ask-details"><summary>صياغاتي المحفوظة ({phrases.length} / 30)</summary><p className="report-note">تخص حسابك داخل هذه الشركة. نطابق السؤال نفسه ونفحص الصياغة المصححة والصلاحيات من جديد كل مرة؛ لا تتعلم الحسابات أو الأرقام تلقائيًا.</p>{phrases.map(p=><div className="ask-phrase"key={p.question}><p>{p.question} ← {p.correction}</p><button className="button small"disabled={busy||!!exporting}onClick={()=>void removePhrase(p)}>حذف</button></div>)}</details>}
 {correcting&&<div className="ask-clarification"><p>تصحيح: {correcting.question}</p><p>اكتب السؤال كاملًا بالمعنى المقصود. بعد نجاح التقرير نحفظ الصياغة لحسابك داخل الشركة{review?' في جلسة العرض فقط':''}. اذكر الموظف والفرع والفترة المقصودة.</p><button className="button small"disabled={busy||!!exporting}onClick={()=>setCorrecting(null)}>إلغاء التصحيح</button></div>}
 {error&&<p className="form-error"role="alert">{error}</p>}
 <form className="ask-composer"onSubmit={e=>{e.preventDefault();void ask()}}><label htmlFor="hodoory-question">سؤالك</label><textarea ref={input}id="hodoory-question"dir="rtl"value={question}maxLength={600}rows={3}disabled={busy||!!exporting}onChange={e=>setQuestion(e.target.value)}placeholder="مثال: كام موظف اتأخر أكتر من ٣ مرات الشهر ده؟"/><div><small>{question.length} / 600</small><button className="button primary"type="submit"disabled={busy||!!exporting||!question.trim()}><Send size={17}/>{busy?'جاري الحساب…':'اسأل حضوري'}</button></div></form>
 </section>;
}
