'use client';
import{useEffect,useRef,useState}from'react';
import{Send,MessageSquare,FileDown,FileSpreadsheet,RotateCcw}from'lucide-react';
import type{Snapshot,Lang}from'../lib/types';
import{askQuestionNow}from'../lib/ask-hodoory-clock';
import{companyReader}from'../lib/staff-access';
import{parseAskQuestion,type AskPlan,type AskChoice,type AskOverrides}from'../lib/ask-hodoory-language';
import{answerAskQuestion,askReadRange,type AskAnswer}from'../lib/ask-hodoory-answer';
import{reportMonths,type ReportBundle}from'../lib/reports';
import{readRequest}from'../lib/read-request';
import{getClient}from'../lib/client';
import ReportTable from'./report-table';
type Turn={id:number;question:string;answer:AskAnswer};
const examples=['كم موظفًا تأخر هذا الشهر؟','مين أكتر واحد اتأخر الشهر ده؟','إحنا هندفع كام مرتبات الشهر ده؟','اعرض الإجازات المعتمدة هذا الشهر','قارن التأخير هذا الشهر بالشهر الماضي','كم عدد الموظفين النشطين؟'];
export default function AskHodoory({state,lang,review,logo}:{state:Snapshot;lang:Lang;review:boolean;logo:string}){
 const[question,setQuestion]=useState(''),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[exporting,setExporting]=useState('');const sequence=useRef(0),lastPlan=useRef<AskPlan|undefined>(undefined),input=useRef<HTMLTextAreaElement>(null),end=useRef<HTMLDivElement>(null);
 useEffect(()=>{sequence.current++;setTurns([]);setQuestion('');setError('');setBusy(false);lastPlan.current=undefined;return()=>{sequence.current++}},[state.company.id,state.me.id,state.me.role]);
 useEffect(()=>{if(turns.length)end.current?.scrollIntoView({block:'nearest'})},[turns.length]);
 async function ask(raw=question,overrides:AskOverrides={}){
  if(busy||exporting||!raw.trim()||!companyReader(state))return;setError('');const id=++sequence.current;setBusy(true);
  try{
   const actualNow=new Date().toISOString(),questionNow=askQuestionNow(state,review,actualNow);const parsed=parseAskQuestion(raw,state,questionNow,overrides,lastPlan.current);
   if(!parsed.ok){if(id===sequence.current)setTurns(t=>[...t.slice(-5),{id,question:raw,answer:parsed}]);return}
   const plan=parsed.plan,range=askReadRange(plan);let bundle:ReportBundle;
   if(review)bundle={...range,generatedAt:questionNow,snapshots:reportMonths(range.from,range.to).map(month=>({month,state}))};
   else{const client=getClient();if(!client)throw Error('NOT_CONNECTED');const{data,error}=await readRequest(signal=>client.rpc('hodoory_reports',{p_tenant:state.company.id,p_from:range.from,p_to:range.to}).abortSignal(signal),30000);if(error)throw error;bundle=data as ReportBundle}
   let answer=answerAskQuestion(bundle,plan);if(review&&answer.ok)answer={...answer,generatedAt:actualNow,report:{...answer.report,notes:['بيانات عرض تجريبية حسب تاريخ مساحة العرض: '+plan.asOfDay,...answer.report.notes]}};if(id===sequence.current){setTurns(t=>[...t.slice(-5),{id,question:raw,answer}]);if(answer.ok)lastPlan.current=plan;setQuestion('')}
  }catch{if(id===sequence.current)setError('تعذرت قراءة البيانات كاملة الآن. حاول مجددًا أو اختر فترة أقصر. لم يتم إنشاء إجابة من بيانات ناقصة.')}finally{if(id===sequence.current)setBusy(false)}
 }
 async function exportAnswer(turn:Turn,format:'xlsx'|'pdf'){
  if(!turn.answer.ok||exporting||busy)return;const answer=turn.answer;setExporting(turn.id+format);setError('');
  try{const exports=await import('../lib/report-export');const ctx={company:state.company.name,logo,lang:'ar' as const,from:answer.plan.from,to:answer.plan.to,generatedAt:answer.generatedAt,filters:answer.scope};await(format==='xlsx'?exports.exportReportExcel:exports.exportReportPDF)({...answer.report,notes:['السؤال: '+turn.question,'الإجابة: '+answer.text,...answer.report.notes]},ctx)}catch{setError('تعذر تجهيز الملف. يمكنك إعادة التحميل؛ الإجابة ما زالت ظاهرة.')}finally{setExporting('')}
 }
 if(!companyReader(state))return null;
 return <section className="ask-hodoory"aria-label="اسأل حضوري">
 <header className="ask-heading"><span className="ask-symbol"><MessageSquare size={25}/></span><div><h2>اسأل حضوري</h2><p>اكتب بالفصحى أو العامية المصرية. الإجابة من بيانات شركتك، ومعها الفترة والتفاصيل.</p></div>{turns.length>0&&<button className="button small"disabled={busy||!!exporting}onClick={()=>{sequence.current++;setTurns([]);lastPlan.current=undefined;setError('')}}><RotateCcw size={15}/>محادثة جديدة</button>}</header>
 <p className="ask-guidance">اسأل عن الحضور، التأخير، الغياب المسجل، الرواتب، الإجازات والأذونات{state.company.plan==='premium'?'، والسلف والأقساط':''}. لو الاسم أو السؤال يحتمل أكثر من معنى، سأطلب توضيحًا.</p>
 <div className="ask-examples"aria-label="أمثلة للأسئلة">{examples.map(example=><button type="button"disabled={busy||!!exporting}key={example}onClick={()=>{setQuestion(example);input.current?.focus()}}>{example}</button>)}</div>
 {review&&<p className="report-note">نسخة عرض: الإجابات تعتمد على البيانات التجريبية التي أدخلتها فقط.</p>}
 <div className="ask-conversation"aria-live="polite"aria-busy={busy}>{turns.map(turn=><article className="ask-turn"key={turn.id}><div className="ask-question"><span>سؤالك</span><p>{turn.question}</p></div>{turn.answer.ok?<><div className="ask-response"><p>{turn.answer.text}</p><small>{turn.answer.scope}</small><small>وقت قراءة البيانات: {new Date(turn.answer.generatedAt).toLocaleString('ar-EG')}</small></div><div className="report-summary">{turn.answer.report.summary.map((metric,i)=><div key={i}><span>{metric.label}</span><strong>{typeof metric.value==='number'?metric.value.toLocaleString('ar-EG',{maximumFractionDigits:2}):metric.value}</strong></div>)}</div><h3 className="ask-report-title">{turn.answer.report.title}</h3><ReportTable data={turn.answer.report}lang="ar"/>{turn.answer.report.sections?.map((part,i)=><details className="ask-details"key={i}><summary>{part.title} · {part.rows.length} سجل</summary><ReportTable data={part}lang="ar"/>{part.notes.map(note=><p className="report-note"key={note}>{note}</p>)}</details>)}<div className="report-definitions">{turn.answer.report.notes.map((note,i)=><p key={i}>{note}</p>)}</div><div className="ask-exports"><button className="button"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'xlsx')}><FileSpreadsheet size={16}/>{exporting===turn.id+'xlsx'?'جاري التجهيز…':'تحميل Excel'}</button><button className="button primary"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'pdf')}><FileDown size={16}/>{exporting===turn.id+'pdf'?'جاري التجهيز…':'تحميل PDF'}</button></div></>:<div className="ask-clarification"><p>{turn.answer.message}</p>{turn.answer.choices.length>0&&<div className="ask-choices">{turn.answer.choices.map((choice:AskChoice,i)=><button className="button small"key={i}disabled={busy||!!exporting}onClick={()=>void ask(choice.question||turn.question,{employee:choice.employee,branch:choice.branch})}>{choice.label}</button>)}</div>}</div>}</article>)}{busy&&<p className="ask-loading"role="status">أقرأ البيانات وأحسب التقرير…</p>}<div ref={end}/></div>
 {error&&<p className="form-error"role="alert">{error}</p>}
 <form className="ask-composer"onSubmit={e=>{e.preventDefault();void ask()}}><label htmlFor="hodoory-question">سؤالك</label><textarea ref={input}id="hodoory-question"dir="rtl"value={question}maxLength={600}rows={3}disabled={busy||!!exporting}onChange={e=>setQuestion(e.target.value)}placeholder="مثال: كام موظف اتأخر أكتر من ٣ مرات الشهر ده؟"/><div><small>{question.length} / 600</small><button className="button primary"type="submit"disabled={busy||!!exporting||!question.trim()}><Send size={17}/>{busy?'جاري الحساب…':'اسأل حضوري'}</button></div></form>
 </section>;
}
