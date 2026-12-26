'use client';
import{useEffect,useRef,useState}from'react';
import{Send,MessageSquare,FileDown,FileSpreadsheet,RotateCcw}from'lucide-react';
import type{Snapshot,Lang}from'../lib/types';
import{askExportCommand}from'../lib/ask-hodoory-conversation';
import{pair,pairAnswer}from'../lib/ask-pair';
import {Reveal,useStudio,ArchivePanel,AnswerTools,Tools,Voice,runLab} from './ask-lab';
import {hints,category,colloquial,presets,splitQuestions} from '../lib/ask-dialog';
import {options,route,modes,type Options} from '../lib/ask-insights';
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
import{resolveAsk,planOf}from'../lib/ask-resolve';
import{maskQuestion}from'../lib/ask-learn';
import type{Understood}from'../lib/ask-egyptian';
import{applyPost,extraAnswer,extraRange,pendingAnswer,profilesAnswer,howtoAnswer,lawAnswer,ADVICE,compareSide,compareAnswer,summaryAnswer,whyRanges,whySide,whyAnswer,rangeLabel,forecastRange,forecastAnswer}from'../lib/ask-extra';
import{askLocalDay}from'../lib/ask-hodoory-language';
import type{EmployeeProfile,EmployeeFile}from'../lib/employee-files';
type Phrase={question:string;correction:string};
type Turn={understood?:string;match?:string;custom?:boolean;info?:string;id:number;question:string;answer:AskAnswer};
const examples=['قارن التأخير بين امبارح والنهارده','مين جه بعد معاده امبارح؟','مين نسي يبصم خروج النهارده؟','إزاي أستخدمك؟','التأخير بيتحسب إزاي؟','اشرح حساب مرتب الموظف','مين اتأخر أكتر من 3 مرات أو غاب يومين الشهر ده؟','المتأخرين اللي مالهمش إذن معتمد الشهر ده','راجع البيانات الشهر ده','إحنا هندفع كام مرتبات الشهر ده؟'];
export default function AskHodoory({state,lang,review,logo}:{state:Snapshot;lang:Lang;review:boolean;logo:string}){
 const api=useStudio(state,review);
 const [thread,threadSet]=useState(''),[collapsed,collapse]=useState<number[]>([]),[auto,automatic]=useState(false);
 const [lastQuestions,remember]=useState<string[]>([]);
 const group=useRef<{ids:string[];spec:Options}|undefined>(undefined);
 const batch=useRef(false),generation=useRef(0);
 const [journal,record]=useState<string[]>([]);
 const autoKey=state.company.id+'/'+state.me.id+'/'+state.me.role;
 useEffect(()=>{generation.current++;record([]);remember([]);batch.current=false;group.current=undefined;collapse([]);threadSet(crypto.randomUUID());try{automatic(!review&&localStorage.getItem('ask-brief/'+autoKey)==='yes')}catch{}return()=>{generation.current++;window.speechSynthesis?.cancel()}},[autoKey,review]);
 const ran=useRef('');
 // بيتعلّم من الناس: الأسئلة اللي مااتفهمتش واختيارات «تقصد إيه» والتصحيحات و«غير مفيد»، من غير أسامي ولا أرقام
 function learn(event:string,question:string,more:{understood?:string;picked?:string}={}){if(!api.enabled)return;const c=getClient();if(!c)return;const m=(x?:string)=>x?maskQuestion(x,state):undefined;void Promise.resolve(c.rpc('hodoory_ask_learn',{t:state.company.id,p:{event,question:m(question),understood:m(more.understood),picked:m(more.picked)}})).catch(()=>{})}
 async function rememberPick(original:string,choice:AskChoice){learn('pick',original,{picked:choice.label});const phrase={question:normalizeArabic(original),correction:choice.question||''};if(!phrase.correction||phrase.question===normalizeArabic(phrase.correction))return;if(review){setPhrases(p=>[phrase,...p.filter(x=>x.question!==phrase.question)].slice(0,30));return}const c=getClient();if(!c||phrases.length>=30)return;try{const r=await c.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'save',p_question:phrase.question,p_correction:phrase.correction});if(!r.error&&Array.isArray(r.data))setPhrases(r.data as Phrase[])}catch{/* الحفظ اختياري */}}
 const[alias,setAlias]=useState(''),[target,setTarget]=useState('مين اتأخر الشهر ده'),[tested,setTested]=useState<Phrase|null>(null);
 const[misses,setMisses]=useState<Record<string,number>>({});
 const[helpSearch,setHelpSearch]=useState(''),[helpCategory,setHelpCategory]=useState('الكل');
 const[phrases,setPhrases]=useState<Phrase[]>([]),[correcting,setCorrecting]=useState<Turn|null>(null);
 const[question,setQuestion]=useState(''),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[exporting,setExporting]=useState('');const sequence=useRef(0),lastPlan=useRef<AskPlan|undefined>(undefined),input=useRef<HTMLTextAreaElement>(null),end=useRef<HTMLDivElement>(null);
 useEffect(()=>{sequence.current++;setAlias('');setTested(null);setMisses({});setTurns([]);setQuestion('');setError('');setBusy(false);setPhrases([]);setCorrecting(null);lastPlan.current=undefined;let cancelled=false;if(!review&&companyReader(state)){const client=getClient();if(client)void readRequest(signal=>client.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'list'}).abortSignal(signal),15000).then(({data,error})=>{if(!cancelled&&!error&&Array.isArray(data))setPhrases(data as Phrase[])}).catch(()=>{})}return()=>{cancelled=true;sequence.current++}},[state.company.id,state.me.id,state.me.role,review]);
 // أول ما الإجابة توصل: الشاشة تنزل على أول السؤال والإجابة (مش آخر الصفحة)، على الموبايل والتابلت والكمبيوتر
 const lastTurn=useRef<HTMLElement|null>(null);
 useEffect(()=>{if(!turns.length)return;const el=lastTurn.current;if(!el)return;const smooth=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;requestAnimationFrame(()=>el.scrollIntoView({block:'start',behavior:smooth?'smooth':'auto'}))},[turns.length]);
 useEffect(()=>{if(busy)end.current?.scrollIntoView({block:'nearest'})},[busy]);
 useEffect(()=>{if(!auto||review||!api.enabled||busy||!thread||turns.length||ran.current===autoKey)return;ran.current=autoKey;void ask('ملخص الصباح')},[auto,thread,autoKey]);
 async function ask(raw=question,overrides:AskOverrides={},trial=false,custom?:Options,part=false):Promise<void>{
  if(raw.length>600){setError('حد السؤال ٦٠٠ حرف.');return}
  if(!part&&!trial&&!custom&&!correcting&&!busy&&!exporting&&!batch.current){
   const parts=splitQuestions(raw);
   if(parts.length>3){setError('اكتب حتى ٣ أسئلة في الرسالة الواحدة.');return}
   if(parts.length>1){const token=generation.current;batch.current=true;
    try{for(const piece of parts){if(token!==generation.current)break;await ask(piece,{},false,undefined,true)}}finally{batch.current=false}return}
  }
  if(!part&&batch.current)return;

  if(!trial)setTested(null);if(busy||exporting||!raw.trim()||!companyReader(state))return;const output=askExportCommand(raw);if(output){const last=turns.at(-1)?.answer.ok?turns.at(-1):undefined;if(last){await exportAnswer(last,output);setQuestion('')}else setError('اطلب تقريرًا أولًا لتصديره.');return}setError('');const id=++sequence.current;setBusy(true);
  try{
   record(old=>[...old.slice(-39),raw]);remember(old=>[raw,...old.filter(x=>x!==raw)].slice(0,8));
   const actualNow=new Date().toISOString(),questionNow=askQuestionNow(state,review,actualNow);const saved=!correcting&&!trial?phrases.find(p=>p.question===normalizeArabic(raw)):undefined;const shared=api.data.terms[normalizeArabic(raw)];
   let canon=saved?.correction||(!trial&&!correcting&&shared?presets[shared-1]:undefined)||raw;
   // فهم الكلام المصري: بيتدخل بس لما المحرّك الأساسي مايفهمش أو يحتاج حساب إضافي
   const resolved=!trial&&!correcting&&!custom&&!shared?resolveAsk(canon,state,questionNow,lastPlan.current):undefined;
   const understood:Understood|undefined=resolved?.understood;
   // الفهم بالمعنى مش متأكد: نعرض أقرب الأسئلة في زراير بدل «مافهمتش»
   if(resolved?.source==='suggest'&&resolved.choices?.length){void api.call('miss',{topic:category(raw)});learn('suggest',raw,{understood:resolved.choices.map(c=>c.label).join(' | ')});if(id===sequence.current){setTurns(t=>[...t.slice(-15),{id,question:raw,match:'الفهم بالمعنى',answer:{ok:false,message:'مش متأكد إني فهمت سؤالك بالظبط. تقصد إيه من دول؟',choices:resolved.choices!}}]);setQuestion('')}return}
   if(understood?.extra&&await special(understood,id,raw,questionNow))return;
   if(understood?.question)canon=understood.question;
   const spoken=colloquial(canon,state,trial||saved||correcting||understood?undefined:lastPlan.current);
   if(!custom&&shared&&!saved&&!trial&&!correcting&&presets[shared-1]&&!window.confirm('عبارة معتمدة من الشركة. سيتم عرض «'+presets[shared-1]+'». هل هذا ما تقصده؟'))return;
   const key=!correcting&&!saved&&!trial&&!custom?(topic(canon)||topic(spoken)):undefined;
   const track=category(spoken);
   if(track==='financial'||track==='loans'||key==='forecast')void api.call('sensitive',{topic:track==='loans'?'loans':'financial'});
   const follow=/^(?:طب |طيب )?(?:شيل منهم اللي عنده اذن|شيل اللي عندهم اذن|دول كلفوني كام|كلفوني كام|رتبهم حسب الخصومات|طب لو خصمنا منهم حسب اللايحه|لو خصمنا منهم حسب اللايحه)$/.test(spoken);
   if(understood?.lab&&review){setTurns(t=>[...t.slice(-15),{id,question:raw,understood:understood.label,info:'المحاكاة بتشتغل على بيانات شركتك الفعلية ومابتغيّرش أي حاجة، ومش متاحة في العرض التجريبي.',answer:{ok:false,message:'',choices:[]}}]);setQuestion('');return}
   let advanced=custom||(understood?.lab?{...options(state),...understood.lab}as Options:undefined)||(!review&&!correcting&&!trial&&!saved&&!key?route(spoken,state):undefined);
   if(follow&&!custom&&!review&&!correcting&&!trial){
    const g=group.current;
    advanced=!g?.ids.length?'اطلب تقرير تأخير لأسماء محددة في الشهر الحالي أو تقرير موظفين مخصص أولًا.':{...g.spec,mode:'team',ids:g.ids,reprice:spoken.includes('لايحه'),skipPermits:g.spec.skipPermits||spoken.includes('اذن'),sort:spoken.includes('خصوم')?'amount':g.spec.sort};
   }
   if(advanced){
    if(typeof advanced==='string'){void api.call('miss',{topic:'names'});setTurns(t=>[...t.slice(-15),{id,question:raw,answer:{ok:false,message:String(advanced),choices:[]}}]);return}
    if(['letter','alert','warning'].includes(advanced.mode))void api.call('draft',{topic:advanced.mode==='letter'?'financial':'people'});
    if(['money','salaries','schedule','team'].includes(advanced.mode))void api.call('sensitive',{topic:'financial'});
    if(['staff','letter','alert','warning'].includes(advanced.mode)&&!advanced.employee){setError('اختار الموظف من التحليل المتعمق.');return}
    const result=await runLab(state,advanced,questionNow,raw,review);
    if(id===sequence.current){setTurns(t=>[...t.slice(-15),{id,question:raw,custom:true,understood:understood?.label,answer:result.answer}]);setQuestion('');lastPlan.current=undefined;group.current=result.ids.length?{ids:result.ids,spec:advanced}:undefined}
    return
   }
   if(key){
    const info=await direct(key,state,questionNow,review);
    if(id===sequence.current){setTurns(t=>[...t.slice(-15),{id,question:raw,info,understood:understood?.label,answer:{ok:false,message:'',choices:[]}}]);lastPlan.current=undefined;group.current=undefined;setQuestion('')}
    return
   }
   const sides=!correcting&&!saved&&!trial?pair(spoken,state,questionNow):undefined;
   if(typeof sides==='string'){setTurns(t=>[...t.slice(-15),{id,question:raw,answer:{ok:false,message:sides,choices:[]}}]);return}
   const parsed=sides?{ok:true as const,plan:sides[0]}:fluent(spoken,state,questionNow,overrides,correcting||saved||trial||understood?undefined:lastPlan.current);
   if(!parsed.ok){
    learn('miss',raw,{understood:parsed.message.slice(0,200)});void api.call('miss',{topic:parsed.choices.some(c=>c.employee||c.branch)?'names':/فترة|تاريخ/.test(parsed.message)?'dates':/نفي/.test(parsed.message)?'negation':track});
    if(id===sequence.current&&state.me.role==='owner'){
     const category=parsed.choices.some(c=>c.employee||c.branch)?'اسم أو فرع ملتبس':/فترة|تاريخ/.test(parsed.message)?'فترة غير محددة':/نفي|غياب/.test(parsed.message)?'نفي أو غياب':/صلاح|Premium/.test(parsed.message)?'نطاق الوصول':'صياغة تحتاج توضيحًا';
     setMisses(prev=>({...prev,[category]:(prev[category]||0)+1}))
    }
    const choices=parsed.choices.length?parsed.choices:hints(raw,state.company.plan==='premium');
    if(id===sequence.current)setTurns(t=>[...t.slice(-15),{id,question:raw,answer:{...parsed,choices}}]);return}
   const plan=parsed.plan;
   if((plan.kind==='payroll'||plan.kind==='loans'||plan.kind==='executive'||plan.kind==='employee')&&track!=='financial'&&track!=='loans')void api.call('sensitive',{topic:'financial'});
   const compute=async(plan:AskPlan)=>{const range=askReadRange(plan);let bundle:ReportBundle;
   if(review)bundle={...range,generatedAt:questionNow,snapshots:reportMonths(range.from,range.to).map(month=>({month,state:plan.capability?.mode==='policy'?reviewPolicySnapshot(state,plan.asOfDay):state}))};
   else{const client=getClient();if(!client)throw Error('NOT_CONNECTED');const policy=plan.capability?.mode==='policy',rich=!!plan.capability,lean=!rich&&!plan.comparison&&['late','attendance','headcount'].includes(plan.kind),leanPay=!rich&&plan.kind==='payroll'&&(!plan.comparison||!!plan.explainPayroll);const args=policy?{p_tenant:state.company.id,p_day:plan.asOfDay,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:lean?{p_tenant:state.company.id,p_from:range.from,p_to:range.to,p_topic:plan.kind,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:leanPay?{p_tenant:state.company.id,p_from:range.from,p_to:range.to,p_branch:plan.branch==='all'?null:plan.branch,p_employee:plan.employee==='all'?null:plan.employee}:{p_tenant:state.company.id,p_from:range.from,p_to:range.to};const{data,error}=await readRequest(signal=>client.rpc(policy?'hodoory_ask_policy':lean?'hodoory_ask_operational':leanPay?'hodoory_ask_payroll':'hodoory_reports',args).abortSignal(signal),30000);if(error)throw error;bundle=data as ReportBundle}
   return answerAskQuestion(bundle,plan)};
   let answer=sides?pairAnswer(await compute(sides[0]),await compute(sides[1])):await compute(plan);
   if(understood?.post&&answer.ok)answer=applyPost(answer,understood.post);
   if(understood?.extra?.kind==='advice'&&answer.ok){const tips=ADVICE[understood.extra.topic];answer={...answer,text:answer.text+' '+tips[0],report:{...answer.report,notes:[...tips,...answer.report.notes]}}}
   if(id===sequence.current&&trial&&answer.ok)setTested({question:normalizeArabic(alias),correction:raw});
   if(answer.ok&&saved)answer={...answer,report:{...answer.report,notes:['استخدمت صياغتك المحفوظة: '+saved.correction,...answer.report.notes]}};if(review&&answer.ok)answer={...answer,generatedAt:actualNow,report:{...answer.report,notes:['بيانات عرض تجريبية حسب تاريخ مساحة العرض: '+plan.asOfDay,...answer.report.notes]}};if(id===sequence.current){setTurns(t=>[...t.slice(-15),{id,question:raw,answer,understood:understood?.label,match:understood?'فهم الكلام المصري':saved?'عبارة شخصية محفوظة':shared?'قاموس الشركة':lastPlan.current&&/^(طب|و|نفس|كام|عددهم|اتاخروا)/.test(spoken)?'متابعة سياقية':'تقرير محدد'}]);if(answer.ok){
    lastPlan.current=sides?undefined:plan;group.current=undefined;
    if(plan.kind==='late'&&!plan.comparison&&!plan.capability&&!sides&&!plan.group&&plan.from===plan.asOfDay.slice(0,7)+'-01'&&plan.to>=plan.asOfDay){
     const ids=answer.report.rows.map(row=>{const matched=state.employees.filter(e=>e.name===row[0]);return matched.length===1?matched[0].id:''});
     if(ids.length&&ids.every(Boolean))group.current={ids,spec:{...options(state),mode:'team',months:1}}
    }
   }setQuestion('')}
   if(id===sequence.current&&answer.ok&&correcting){learn('fix',correcting.question,{picked:raw,understood:correcting.understood});const phrase={question:normalizeArabic(correcting.question),correction:raw};if(review){setPhrases(p=>[phrase,...p.filter(x=>x.question!==phrase.question)].slice(0,30));setCorrecting(null)}else{const client=getClient();const result=await readRequest(signal=>client!.rpc('hodoory_ask_phrase',{p_tenant:state.company.id,p_action:'save',p_question:phrase.question,p_correction:phrase.correction}).abortSignal(signal),15000).catch(()=>({data:null,error:true}));if(id===sequence.current){if(result.error)setError('التقرير جاهز، لكن تعذر حفظ الصياغة. الحد الأقصى 30 صياغة؛ احذف واحدة أو حاول مجددًا.');else{setPhrases(result.data as Phrase[]);setCorrecting(null)}}}}
  }catch(err){if(id===sequence.current)setError(err instanceof Error&&err.message==='ACCESS'?'التقرير غير متاح لصلاحيات هذا الحساب.':err instanceof Error&&err.message==='UNIT'?'حدد مسمى واحدًا كما يظهر بالهيكل التنظيمي دون فترة زمنية.':err instanceof Error&&err.message==='PERIOD'?'اختر شهرين مختلفين من آخر ١٢ شهرًا.':err instanceof Error&&err.message==='INPUT'?'راجع قيم المحاكاة والمدة والأجر.':'تعذرت قراءة البيانات كاملة الآن. حاول مجددًا أو اختر فترة أقصر. لم يتم إنشاء إجابة من بيانات ناقصة.')}finally{if(id===sequence.current)setBusy(false)}
 }
 // أسئلة محتاجة حساب إضافي (مين لسه مابصمش، نسبة الحضور، الإجازات الجاية، ...) أو إجابة جاهزة (إزاي أعمل، القانون)
 async function special(u:Understood,id:number,raw:string,now:string):Promise<boolean>{
  const e=u.extra!;const push=(t:Partial<Turn>)=>{if(id===sequence.current){setTurns(old=>[...old.slice(-15),{id,question:raw,understood:u.label,answer:{ok:false,message:'',choices:[]},match:'فهم الكلام المصري',...t}as Turn]);setQuestion('');lastPlan.current=undefined;group.current=undefined}};
  if(e.kind==='howto'){push({info:howtoAnswer(e.query,state.me.role==='hr'?'hr':'owner')});return true}
  if(e.kind==='law'){push({info:lawAnswer(e.topic)});return true}
  if(e.kind==='advice')return false;
  const base=planOf(u.question||'اعرض الإجازات المعتمدة الشهر ده',state,now);if(!base)return false;
  if(e.kind==='pending'){push({custom:true,answer:pendingAnswer(state,base,now)});return true}
  if(e.kind==='compare'){
   const sides=[];for(const side of e.sides){const p=planOf(side.question,state,now);if(!p)return false;const b=await fullBundle(p.from,p.to,now);sides.push(compareSide(e.family,b,p,state,side.label))}
   push({custom:true,answer:compareAnswer(e.family,sides,base,state,now)});return true
  }
  if(e.kind==='why'){
   const t=planOf(e.target,state,now);if(!t)return false;const r=e.ref?planOf(e.ref,state,now):undefined;if(e.ref&&!r)return false;
   const w=whyRanges(e.family,t,r,state,now);const pa={...t,...w.target},pb={...(r||t),...w.ref};
   const [A,B]=[await fullBundle(pb.from,pb.to,now),await fullBundle(pa.from,pa.to,now)];
   push({custom:true,answer:whyAnswer(e.family,whySide(e.family,A,pb,state,rangeLabel(pb.from,pb.to)),whySide(e.family,B,pa,state,rangeLabel(pa.from,pa.to)),e.dir,pa,state,now,w.note)});return true
  }
  if(e.kind==='forecast'){const rg=forecastRange(e.topic,askLocalDay(now,state.company.policy.timezone),base);const p={...base,...rg};const b=await fullBundle(p.from,p.to,now);push({custom:true,answer:forecastAnswer(e,b,p,state)});return true}
  if(e.kind==='attSummary'||e.kind==='teamSummary'){const p=planOf(u.question,state,now);if(!p)return false;const b=await fullBundle(p.from,p.to,now);push({custom:true,answer:summaryAnswer(e.kind,b,p,state)});return true}
  if(e.kind==='profiles'){const p=await loadProfiles();push({custom:true,answer:profilesAnswer(e.topic,state,p.profiles,base,now,p.created)});return true}
  const plan={...base,...extraRange(e,askLocalDay(now,state.company.policy.timezone),base)};
  const bundle=await fullBundle(plan.from,plan.to,now);
  push({custom:true,answer:extraAnswer(e,bundle,plan,state)});return true;
 }
 async function fullBundle(from:string,to:string,now:string):Promise<ReportBundle>{
  if(review)return{from,to,generatedAt:now,snapshots:reportMonths(from,to).map(month=>({month,state}))};
  const client=getClient();if(!client)throw Error('NOT_CONNECTED');
  const{data,error}=await readRequest(signal=>client.rpc('hodoory_reports',{p_tenant:state.company.id,p_from:from,p_to:to}).abortSignal(signal),30000);if(error)throw error;return data as ReportBundle;
 }
 async function loadProfiles():Promise<{profiles:Record<string,EmployeeProfile>;created:Record<string,string>}>{
  if(review)return{profiles:state.reviewEmployeeProfiles||{},created:{}};
  const client=getClient();if(!client)throw Error('NOT_CONNECTED');
  const list=state.employees.filter(e=>e.active&&!e.archivedAt).slice(0,120),profiles:Record<string,EmployeeProfile>={},created:Record<string,string>={};
  for(let i=0;i<list.length;i+=6)await Promise.all(list.slice(i,i+6).map(async e=>{const r=await readRequest(signal=>client.rpc('hodoory_employee_file',{p_tenant:state.company.id,p_employee:e.id}).abortSignal(signal),15000).catch(()=>({data:null,error:true}));if(!r.error&&r.data){const f=r.data as EmployeeFile;profiles[e.id]=f.profile||{};if(f.employee?.createdAt)created[e.id]=f.employee.createdAt}}));
  return{profiles,created};
 }
 async function exportAnswer(turn:Turn,format:'xlsx'|'pdf'){
  if(!turn.answer.ok||exporting||busy)return;const answer=turn.answer;
  if(answer.plan.tenantId!==state.company.id||answer.plan.actorId!==state.me.id||!companyReader(state))return;
  if(api.enabled&&['payroll','loans','employee','executive'].includes(answer.plan.kind))void api.call('sensitive',{topic:answer.plan.kind==='loans'?'loans':'financial'});setExporting(turn.id+format);setError('');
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
 <style>{`
 .ask-hodoory .ask-turn{border-block-end:1px solid #ad945337;padding-block:18px}
 .ask-hodoory .ask-question{max-width:94%;margin-inline-end:auto;border-radius:18px 18px 5px 18px;padding:12px 16px;background:color-mix(in srgb,currentColor 5%,transparent)}
 .ask-hodoory .ask-question p,.ask-hodoory .ask-response p{white-space:pre-wrap;line-height:1.9;overflow-wrap:anywhere}
 .ask-hodoory .ask-response{border-inline-start:3px solid #b29954;padding-inline-start:15px;margin-block:15px}
 .ask-hodoory .ask-choices{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-block:10px}
 .ask-hodoory .ask-choices button{min-height:38px;white-space:normal;overflow-wrap:anywhere}
 .ask-hodoory .ask-help-filters{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))}
 .ask-hodoory .ask-help-filters label{display:grid;gap:6px;min-width:0}
 .ask-hodoory .ask-help-filters select,.ask-hodoory .ask-help-filters input:not([type=checkbox]){min-width:0;width:100%;max-width:100%}
 .ask-hodoory .ask-details summary{padding-block:10px;cursor:pointer}
 .ask-hodoory .ask-details fieldset{min-inline-size:0}
 .ask-hodoory .ask-turn [hidden]{display:none!important}
 @media(max-width:620px){.ask-hodoory .ask-choices button{min-height:44px}.ask-hodoory .ask-response{padding-inline-start:9px}.ask-hodoory .ask-exports{display:flex;gap:8px;flex-wrap:wrap}}
 `}</style>
 <header className="ask-heading"><span className="ask-symbol"><MessageSquare size={25}/></span><div><h2>اسأل حضوري</h2><p>اسأل بطريقتك، أو اكتب ٣ أسئلة وافصل بينها بعلامة استفهام. راجع الفترة والمصدر مع الإجابة.</p></div>{turns.length>0&&<button className="button small"disabled={busy||!!exporting}onClick={()=>{sequence.current++;generation.current++;setQuestion('');group.current=undefined;record([]);remember([]);threadSet(crypto.randomUUID());collapse([]);setTurns([]);lastPlan.current=undefined;setTested(null);setCorrecting(null);setError('')}}><RotateCcw size={15}/>محادثة جديدة</button>}</header>
 <div className="ask-choices"><Voice onText={setQuestion} onFinal={t=>{setQuestion(t);void ask(t)}} busy={busy||!!exporting}/>
 {api.enabled&&<label><input type="checkbox" checked={auto} onChange={e=>{const on=e.target.checked;automatic(on);try{localStorage.setItem('ask-brief/'+autoKey,on?'yes':'no')}catch{}}}/>ملخص الصباح عند فتح المساعد على هذا الجهاز</label>}</div>
 {api.notice&&<p role="status">{api.notice}</p>}
 {api.enabled&&<Tools key={autoKey} s={state} busy={busy||!!exporting||!!correcting} run={o=>void ask(modes[o.mode],{},false,o)}/>}
 <ArchivePanel thread={thread} api={api} items={journal} owner={state.me.role==='owner'} disabled={busy||!!exporting} setQuestion={x=>{setQuestion(x);input.current?.focus()}}/>
 <p className="ask-guidance">اسأل عن الحضور، التأخير، الغياب المسجل، الرواتب، الإجازات والأذونات{state.company.plan==='premium'?'، والسلف والأقساط':''}. لو الاسم أو السؤال يحتمل أكثر من معنى، سأطلب توضيحًا.</p>
 <p className="report-note">بعد الإجابة جرّب: «قارن التأخير بين امبارح والنهارده»، «طب فرع القاهرة بس»، «رتبهم بالدقايق»، «شيل اللي أقل من نص ساعة»، «نزّلهم PDF». تبدأ الأسئلة الجديدة بموضوع جديد؛ التعديلات القصيرة تستخدم آخر تقرير.</p>
 <p className="report-note">تقدر تسأل عن السياسة الحالية، شرح راتب موظف، أو مراجعة البيانات. في الشروط المركبة استخدم «و» أو «أو»؛ أعرض تفسير الشرط ومراجع الحساب مع النتيجة.</p><div className="ask-examples"aria-label="أمثلة للأسئلة"> {[...(!review&&api.enabled?['ملخص الصباح','حلل الحضور آخر ٦ شهور','تقرير الأسبوع']:[]),...examples,'عدد الفروع',...(!review&&state.me.role==='owner'?['العقود اللي هتنتهي الشهر ده','التوظيف','مؤشرات الأداء','التوقعات المالية']:[])].map(example=><button type="button"disabled={busy||!!exporting}key={example}onClick={()=>{setQuestion(example);input.current?.focus()}}>{example}</button>)}</div>
 <details className="ask-details ask-help"><summary>مكتبة الأسئلة والمصطلحات العامة</summary><p className="report-note">أمثلة جاهزة لأي شركة. المصطلحات العامة مثل الحوافز والبونص متكافئة هنا. حساب الرواتب حسب سياسة شركتك، وأسماء الموظفين والفروع تُقرأ كما هي مسجلة.</p><div className="ask-help-filters"><label>ابحث عن سؤال<input type="search"value={helpSearch}onChange={e=>setHelpSearch(e.target.value)}placeholder="مثال: رواتب، تأخير، إجازات"/></label><label>نوع التقرير<select value={helpCategory}onChange={e=>setHelpCategory(e.target.value)}>{['الكل',...new Set(askExamples.filter(x=>!x.premium||state.company.plan==='premium').map(x=>x.category))].map(c=><option key={c}>{c}</option>)}</select></label></div><div className="ask-examples">{searchAskExamples(helpSearch,helpCategory,state.company.plan==='premium').map(e=><button type="button"key={e.question}disabled={busy||!!exporting}onClick={()=>{setQuestion(e.question);input.current?.focus()}}>{e.question}</button>)}</div>{!searchAskExamples(helpSearch,helpCategory,state.company.plan==='premium').length&&<p className="report-note">لا توجد أمثلة مطابقة. جرّب كلمة أخرى أو اختر الكل.</p>}</details>
 {review&&<p className="report-note">نسخة عرض: الإجابات تعتمد على البيانات التجريبية التي أدخلتها فقط.</p>}
 {state.me.role==='owner'&&<details className="ask-details"><summary>تطوير اسأل حضوري</summary>
 <p>أسباب طلب التوضيح في الجلسة الحالية فقط. العدادات لا تخزن الأسماء أو نص السؤال. لتعليم المساعد صياغة تخص حسابك، اختر «وضح قصدي بصياغة كاملة» ثم جرّب التقرير الصحيح. تقدر تحذف الربط من صياغاتي المحفوظة.</p>
 {!Object.keys(misses).length?'لا توجد توضيحات مطلوبة حتى الآن.':Object.entries(misses).sort((a,b)=>b[1]-a[1]).map(([label,count])=><p key={label}>{label} · {count}</p>)}
 {!review&&<fieldset className="guide" disabled={busy||!!exporting||!!correcting}>
 <legend>اربط عبارة بتقرير لحسابك في هذه الشركة</legend>
 <p>اكتب عبارة عامة بدون أسماء أو أرقام، ثم اختبر التقرير وراجع النتيجة أسفل المحادثة قبل الاعتماد. بعد الحفظ اكتب العبارة نفسها لاستدعائه.</p>
 <label>العبارة الجديدة<input maxLength={80} value={alias} placeholder="مثلًا كشف أول اليوم" onChange={e=>{setAlias(e.target.value);setTested(null)}}/></label>
 <label>التقرير<select value={target} onChange={e=>{setTarget(e.target.value);setTested(null)}}>{presets.map(x=><option key={x}>{x}</option>)}</select></label>
 <button className="button small" type="button" disabled={!/^[ء-ي ]{4,80}$/.test(normalizeArabic(alias))||!!topic(alias)} onClick={()=>{setTested(null);void ask(target,{},true)}}>اختبار التقرير</button>
 {tested&&api.enabled&&<button className="button small" type="button" onClick={()=>{if(tested&&window.confirm('ستظهر هذه العبارة لمستخدمي تقارير الشركة. لا تنشر أسماء أو بيانات شخصية. هل تعتمدها؟'))void api.call('publish',{term:tested.question,target:presets.indexOf(tested.correction)+1}).then(ok=>{if(ok){setTested(null);setAlias('')}})}}>اعتماد للشركة</button>}
 {tested&&<button className="button" type="button" onClick={()=>void approve()}>اعتماد الربط بعد مراجعة النتيجة</button>}</fieldset>}</details>}
 <div className="ask-conversation"aria-live="polite"aria-busy={busy}>{turns.map((turn,i)=><article className="ask-turn"key={turn.id}ref={i===turns.length-1?lastTurn:undefined}><div className="ask-question"><span>سؤالك</span><p>{turn.question}</p>{turn.understood&&<p className="ask-understood">فهمت سؤالك كده: <strong>{turn.understood}</strong></p>}<button type="button" className="button small" disabled={busy} onClick={()=>{setQuestion(turn.question);input.current?.focus()}}>استدعاء السؤال</button></div>{turn.info?<div className="ask-response"><Reveal text={turn.info}/><AnswerTools api={api} topic={category(turn.question)} value={turn.info} onVote={k=>learn(k,turn.question,{understood:turn.understood})}/></div>:turn.answer.ok?<><div className="ask-response"><Reveal text={turn.answer.text}/><AnswerTools api={api} topic={category(turn.question)} report={turn.answer.report} value={turn.answer.text+' — '+turn.answer.scope} onVote={k=>learn(k,turn.question,{understood:turn.understood||(turn.answer.ok?turn.answer.report.title:undefined)})}/><button type="button" className="button small" onClick={()=>collapse(old=>old.includes(turn.id)?old.filter(x=>x!==turn.id):[...old,turn.id])}>{collapsed.includes(turn.id)?'اشرح بالتفصيل':'اختصر الإجابة'}</button>{!turn.custom&&['late','attendance'].includes(turn.answer.plan.kind)&&!turn.answer.plan.group&&!turn.answer.plan.capability&&!turn.answer.plan.comparison&&turn.answer.report.rows.length>0&&<p>من النتائج — {turn.answer.report.rows.slice(0,5).map(row=>row[0]).join('، ')}</p>}<small>المطابقة — {turn.match||"تحليل بقواعد محددة"} · راجع النطاق قبل الاعتماد</small><small>المصدر — {turn.answer.report.title}</small><small>{turn.answer.scope}</small><small>وقت قراءة البيانات: {new Date(turn.answer.generatedAt).toLocaleString('ar-EG')}</small></div><div className="report-summary">{turn.answer.report.summary.map((metric,i)=><div key={i}><span>{metric.label}</span><strong>{typeof metric.value==='number'?metric.value.toLocaleString('ar-EG',{maximumFractionDigits:2}):metric.value}</strong></div>)}</div><div hidden={collapsed.includes(turn.id)}><h3 className="ask-report-title">{turn.answer.report.title}</h3><ReportTable data={turn.answer.report}lang="ar"/>{turn.answer.report.sections?.map((part,i)=><AskReportDetails key={i}data={part}/>)}<div className="report-definitions">{turn.answer.report.notes.map((note,i)=><p key={i}>{note}</p>)}</div></div><div className="ask-exports">{!turn.custom&&<button className="button"disabled={busy||!!exporting}onClick={()=>{setCorrecting(turn);setQuestion('');input.current?.focus()}}>مش ده قصدي — صحح السؤال</button>}<button className="button"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'xlsx')}><FileSpreadsheet size={16}/>{exporting===turn.id+'xlsx'?'جاري التجهيز…':'تحميل Excel'}</button><button className="button primary"disabled={busy||!!exporting}onClick={()=>void exportAnswer(turn,'pdf')}><FileDown size={16}/>{exporting===turn.id+'pdf'?'جاري التجهيز…':'تحميل PDF'}</button></div></>:<div className="ask-clarification"><small>المطابقة غير محسومة</small><p>{turn.answer.message}</p><button className="button small"disabled={busy||!!exporting}onClick={()=>{setCorrecting(turn);setQuestion('');input.current?.focus()}}>وضح قصدي بصياغة كاملة</button>{turn.answer.choices.length>0&&<div className="ask-choices">{turn.answer.choices.map((choice:AskChoice,i)=><button className="button small"key={i}disabled={busy||!!exporting}onClick={()=>{if(turn.match==='الفهم بالمعنى')void rememberPick(turn.question,choice);void ask(choice.question||turn.question,{employee:choice.employee,branch:choice.branch})}}>{choice.label}</button>)}</div>}</div>}</article>)}{!busy&&turns.at(-1)?.answer.ok&&lastPlan.current?.kind==='late'&&!lastPlan.current.capability&&!lastPlan.current.comparison&&<div className="ask-choices">{['عددهم كام؟','اتأخروا قد إيه؟','كام مرة؟','والشهر اللي فات؟'].map(x=><button key={x} disabled={!!exporting} className="button small" onClick={()=>void ask(x)}>{x}</button>)}</div>}{!busy&&group.current?.ids.length&&state.me.role==='owner'&&<div className="ask-choices">{['شيل منهم اللي عنده إذن','دول كلفوني كام؟','رتبهم حسب الخصومات','طب لو خصمنا منهم حسب اللائحة؟'].map(x=><button className="button small" key={x} onClick={()=>void ask(x)}>{x}</button>)}</div>}{busy&&<p className="ask-loading"role="status">أقرأ البيانات وأحسب التقرير…</p>}<div ref={end}/></div>
 {phrases.length>0&&<details className="ask-details"><summary>صياغاتي المحفوظة ({phrases.length} / 30)</summary><p className="report-note">تخص حسابك داخل هذه الشركة. نطابق السؤال نفسه ونفحص الصياغة المصححة والصلاحيات من جديد كل مرة؛ لا تتعلم الحسابات أو الأرقام تلقائيًا.</p>{phrases.map(p=><div className="ask-phrase"key={p.question}><p>{p.question} ← {p.correction}</p><button className="button small"disabled={busy||!!exporting}onClick={()=>void removePhrase(p)}>حذف</button></div>)}</details>}
 {correcting&&<div className="ask-clarification"><p>تصحيح: {correcting.question}</p><p>اكتب السؤال كاملًا بالمعنى المقصود. بعد نجاح التقرير نحفظ الصياغة لحسابك داخل الشركة{review?' في جلسة العرض فقط':''}. اذكر الموظف والفرع والفترة المقصودة.</p><button className="button small"disabled={busy||!!exporting}onClick={()=>setCorrecting(null)}>إلغاء التصحيح</button></div>}
 {error&&<p className="form-error"role="alert">{error}</p>}
 {lastQuestions.length>1&&<details className="ask-details"><summary>ارجع لسؤال سابق</summary>{lastQuestions.map((x,i)=><button type="button" className="button small" key={i} onClick={()=>{setQuestion(x);input.current?.focus()}}>{x}</button>)}</details>}
 <form className="ask-composer"onSubmit={e=>{e.preventDefault();void ask()}}><label htmlFor="hodoory-question">سؤالك</label><textarea ref={input}id="hodoory-question"dir="rtl"value={question}maxLength={600}rows={3}disabled={busy||!!exporting}onChange={e=>setQuestion(e.target.value)}placeholder="مثال: كام موظف اتأخر أكتر من ٣ مرات الشهر ده؟"/><div><small>{question.length} / 600</small><button className="button primary"type="submit"disabled={busy||!!exporting||!question.trim()}><Send size={17}/>{busy?'جاري الحساب…':'اسأل حضوري'}</button></div></form>
 </section>;
}
