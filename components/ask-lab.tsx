'use client';
import {useState,useEffect,useRef} from 'react';
import {Mic} from 'lucide-react';
import type {Snapshot} from '../lib/types';
import {modes,options,operational,financial,rangeFor,check,type Options,type Mode} from '../lib/ask-insights';
import {presets} from '../lib/ask-dialog';
import {getClient} from '../lib/client';
import {askLocalDay} from '../lib/ask-hodoory-language';
import {monthRange,reportMonths,type ReportBundle,type ReportData} from '../lib/reports';
import type {AskAnswer} from '../lib/ask-hodoory-answer';
import type {PeopleData} from '../lib/people-five';

type Archive={threads:{id:string;items:string[];at:string}[];terms:Record<string,number>;counts:{event:string;topic:string;n:number}[];audit:{event:string;at_time:string;actor:string;topic:string}[]};
const empty:Archive={threads:[],terms:{},counts:[],audit:[]};
const names:Record<string,string>={miss:'توضيح',up:'مفيد',down:'غير مفيد',sensitive:'طلب حساس',draft:'مسودة',financial:'مالي',loans:'سلف',people:'موظفون',attendance:'حضور',dates:'فترة',names:'أسماء',negation:'نفي',leave:'إجازات',compare:'مقارنة',policy:'سياسة',other:'أخرى'};
export function useStudio(s:Snapshot,review:boolean){
 const enabled=!review&&['hr','owner'].includes(s.me.role);
 const key=[s.company.id,s.me.id,s.me.role,enabled].join('/');
 const [box,set]=useState<{key:string;data:Archive}>();
 const [notice,msg]=useState('');const stamp=useRef(0);
 async function call(op:string,p:Record<string,unknown>={}){
 if(!enabled)return;
 const passive=['up','down','draft','miss','sensitive'].includes(op);
 const id=passive?stamp.current:++stamp.current;
 try{
 const r=await getClient()!.rpc('hodoory_ask_studio',{t:s.company.id,op,p}).abortSignal(AbortSignal.timeout(12000));
 if(r.error||!r.data)throw Error('STORE');
 if(!passive&&stamp.current===id){set({key,data:r.data as Archive});msg(op==='save'?'تم حفظ الأسئلة فقط.':op==='publish'?'تم اعتماد العبارة للشركة.':'')}
 return true
 }catch{if(stamp.current===id)msg('تعذرت مزامنة سجل المساعد. حاول مرة أخرى.');return false}
 }
 useEffect(()=>{msg('');set(undefined);if(enabled)void call('list');return()=>{stamp.current++}},[key]);
 return {enabled,data:box?.key===key?box.data:empty,call,notice}
}
type Studio=ReturnType<typeof useStudio>;
export function ArchivePanel({api,items,setQuestion,owner,thread,disabled}:{api:Studio;items:string[];setQuestion:(q:string)=>void;owner:boolean;thread:string;disabled:boolean}){
 const [query,search]=useState('');
 if(!api.enabled)return null;
 return <details className="ask-details"><summary>المحادثات المحفوظة · {api.data.threads.length}</summary>
 <p>الحفظ اختياري لآخر ٤٠ سؤالًا بنصها داخل حسابك في هذه الشركة، دون الإجابات. احتفظ بما يصل إلى ٣٠ محادثة. استدعِ السؤال ثم راجعه وأعد تشغيله بالبيانات الحالية.</p>
 <div className="ask-choices"><button className="button small" disabled={disabled||!items.length||!thread} onClick={()=>void api.call('save',{items:items.slice(-40),thread})}>حفظ أسئلة المحادثة</button>
 <button className="button small" onClick={()=>void api.call('list')}>تحديث</button>
 <input type="search" placeholder="بحث في أسئلتي" aria-label="بحث في أسئلتي" value={query} onChange={e=>search(e.target.value)}/></div>
 {api.data.threads.filter(t=>t.items.some(x=>x.includes(query))).map(t=><details key={t.id}><summary>{t.items[0].slice(0,60)} · {new Date(t.at).toLocaleDateString('ar-EG')}</summary>{t.items.map((x,i)=><button key={i} disabled={disabled} className="button small" onClick={()=>setQuestion(x)}>{x}</button>)}<button className="button small" onClick={()=>void api.call('delete',{thread:t.id})}>حذف من سجلي</button></details>)}
 {owner&&<details><summary>مراجعة الاستخدام آخر ٣٠ يومًا</summary>
 {api.data.counts.map(c=><p key={c.topic+c.event}>{names[c.event]} · {names[c.topic]} — {c.n}</p>)}
 <p>آخر طلبات حساسة مسجلة في المساعد. لا يُخزَّن محتوى الإجابة أو مبلغ الراتب.</p>
 {api.data.audit.map((a,i)=><p key={i}>{new Date(a.at_time).toLocaleString('ar-EG')} · {names[a.event]} · {names[a.topic]} · {a.actor.slice(0,8)}</p>)}</details>}
 {Object.entries(api.data.terms).map(([term,i])=><p key={term}>{term} ← {presets[i-1]} {owner&&<button className="button small" onClick={()=>void api.call('remove',{term})}>إزالة عبارة الشركة</button>}</p>)}
 </details>
}
export async function runLab(s:Snapshot,o:Options,now:string,raw:string,review:boolean){
 check(o);
 if(!['owner','hr'].includes(s.me.role)||review||o.mode==='salaries'&&s.me.role!=='owner')throw Error('ACCESS');
 const day=askLocalDay(now,s.company.policy.timezone),t=s.company.id;
 const client=getClient()!,range=rangeFor(o,day);if(o.mode==='salaries')range.to=monthRange(day.slice(0,7)).to;
 let result:ReturnType<typeof operational>;
 if(o.mode==='money'){
 if(s.me.role!=='owner')throw Error('ACCESS');
 const {read}=await import('./finance-review');
 const d=await read(t,day.slice(0,7),AbortSignal.timeout(40000));
 if(d.s.me.id!==s.me.id||d.s.me.role!=='owner')throw Error('SCOPE');
 result=financial(d,o)
 }else{
 const r=await client.rpc('hodoory_reports',{p_tenant:t,p_from:range.from,p_to:range.to}).abortSignal(AbortSignal.timeout(45000));
 if(r.error||!r.data)throw Error('REPORT');
 let people:PeopleData|undefined;
 if(s.me.role==='owner'&&['tasks','brief','meeting','week','deep'].includes(o.mode)){
 const peopleResult=await client.rpc('hodoory_people',{t,op:'view',p:{}}).abortSignal(AbortSignal.timeout(18000));
 if(!peopleResult.error&&peopleResult.data?.owner)people=peopleResult.data
 }
 result=operational(s,r.data as ReportBundle,o,day,people);
 }
 const {report,prompts,ids}=result;
 if(report.rows.some(r=>r.length!==report.headers.length||r.some(x=>typeof x==='number'&&!Number.isFinite(x))))throw Error('INVALID_REPORT');
 if(!['money','salaries'].includes(o.mode)&&report.rows.length!==ids.length)throw Error('MISMATCH');
 const cash=o.mode==='money';
 const scope=cash?'كل الشركة · أساس التوقع '+day:range.from+' — '+range.to+' · '+(s.branches.find(b=>b.id===o.branch)?.name||'الفروع المختارة');
 const text=['alert','letter','warning','policy'].includes(o.mode)?report.notes[0]:report.title+' — '+report.summary.map(x=>x.label+' '+x.value).join('، ')+'. '+(prompts[0]||'');
 const answer:AskAnswer={ok:true,scope,text,report,generatedAt:new Date().toISOString(),plan:{kind:cash||o.mode==='salaries'?'payroll':'attendance',metric:'report',question:raw,tenantId:t,actorId:s.me.id,branch:o.branch||'all',employee:o.employee||'all',activity:'all',comparison:false,status:'all',asOfDay:day,notes:[],...range}};
 return {answer,ids,prompts}
}
const labels:Partial<Record<keyof Options,string>>={need:'عدد الموظفين المطلوب يوميًا',minSalary:'المرتب المسجل أعلى من',minLate:'مرات التأخير أكثر من',minAbsent:'أيام الغياب أكثر من',hours:'ساعات يوم العمل للتقدير',hires:'تعيينات جديدة',salary:'متوسط أجر التعيين',raise:'زيادة %',ceiling:'أقصى أساسي للزيادة',budget:'ميزانية الشهر',ot:'تغير الإضافي %',rate:'قيمة الدقيقة',grace:'سماح بالدقائق'};
export function Tools({s,run,busy}:{s:Snapshot;run:(o:Options)=>void;busy:boolean}){
 const [o,set]=useState<Options>(()=>options(s));
 const owner=s.me.role==='owner';
 function num(k:keyof Options){return <label key={k}>{labels[k]}<input type="number" min={k==='ot'?-100:0} step="any" value={Number(o[k])||''} placeholder="0" onChange={e=>set({...o,[k]:Number(e.target.value)})}/></label>}
 return <details className="ask-details"><summary>تحليل متعمق · تقارير مخصصة ومحاكاة</summary>
 <fieldset className="guide" disabled={busy}><div className="ask-help-filters">
 <label>نوع الطلب<select value={o.mode} onChange={e=>set({...options(s),mode:e.target.value as Mode,months:e.target.value==='compare'?12:3})}>{Object.entries(modes).filter(([k])=>owner||!['team','money','salaries','schedule','letter','warning','alert'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {o.mode!=='money'&&<>
 {o.mode!=='week'&&o.mode!=='compare'&&<label>عدد الشهور حتى اليوم<select value={o.months} onChange={e=>set({...o,months:+e.target.value})}>{(o.mode==='capacity'?[3,6,12]:[1,3,6,12]).map(x=><option key={x}>{x}</option>)}</select></label>}
 {['staff','letter','alert','warning'].includes(o.mode)?<label>الموظف<select value={o.employee} onChange={e=>set({...o,employee:e.target.value})}><option value="">اختر الموظف</option>{s.employees.map(e=><option key={e.id} value={e.id}>{e.name} · {e.title} · {e.id.slice(0,6)}</option>)}</select></label>:<label>الفرع<select value={o.branch} onChange={e=>set({...o,branch:e.target.value})}><option value="">كل الفروع</option>{s.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
 </>}
 {o.mode==='compare'&&<>
 <label>اختر شهرين أو أكثر من آخر سنة<select multiple value={o.periods||[]} onChange={e=>set({...o,periods:Array.from(e.target.selectedOptions,x=>x.value)})}>{reportMonths(rangeFor(o,askLocalDay(new Date().toISOString(),s.company.policy.timezone)).from,askLocalDay(new Date().toISOString(),s.company.policy.timezone)).map(m=><option key={m}>{m}</option>)}</select></label>
 <label>موظفون للمقارنة، أو اتركه للكل<select multiple value={o.ids} onChange={e=>set({...o,ids:Array.from(e.target.selectedOptions,x=>x.value)})}>{s.employees.map(e=><option key={e.id} value={e.id}>{e.name} · {e.title} · {e.id.slice(0,5)}</option>)}</select></label>
 </>}
 {o.mode==='capacity'&&num('need')}
 {o.mode==='money'&&<>{num('raise')}{num('ceiling')}{num('hires')}{num('salary')}{num('ot')}{num('budget')}</>}
 {o.mode==='schedule'&&<><label>بداية افتراضية<input type="time" value={o.start} onChange={e=>set({...o,start:e.target.value})}/></label>{num('rate')}{num('grace')}</>}
 {o.mode==='team'&&<>{num('minSalary')}{num('minLate')}{num('minAbsent')}{num('hours')}
 <label>الشروط الرقمية<select value={o.join} onChange={e=>set({...o,join:e.target.value as Options['join']})}><option value="and">كل الشروط</option><option value="or">أي شرط</option></select></label>
 <label>استبعاد فرع<select value={o.skip} onChange={e=>set({...o,skip:e.target.value})}><option value="">بدون استبعاد</option>{s.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
 <label>الترتيب ثم الدقائق<select value={o.sort} onChange={e=>set({...o,sort:e.target.value as Options['sort']})}><option value="late">التأخير</option><option value="amount">خصم التأخير</option><option value="absence">الغياب</option></select></label>
 <label><input type="checkbox" checked={o.noLeave} onChange={e=>set({...o,noLeave:e.target.checked})}/>استبعد أصحاب الإجازات المعتمدة</label>
 <label><input type="checkbox" checked={o.skipPermits} onChange={e=>set({...o,skipPermits:e.target.checked})}/>استبعد من له إذن حضور معتمد يوم التأخير</label></>}
 </div><p>الصفر يلغي عتبة التصفية. المحاكاة للعرض فقط. المسودات تحتاج مراجعتك قبل الاستخدام.</p>
 <button type="button" className="button primary" onClick={()=>run(o)}>إعداد {modes[o.mode]}</button></fieldset></details>
}
// السؤال بالصوت: لو المتصفح بيدعم التعرّف على الكلام جوه الجهاز بنستخدمه، وإلا خدمة المتصفح نفسها (Google في Chrome، وApple في Safari)
// بعد موافقة مرة واحدة. بنكتب الكلام وإنت بتتكلم، ولما تخلص السؤال بيتبعت لوحده.
export function Voice({onText,onFinal,busy}:{onText:(text:string)=>void;onFinal?:(text:string)=>void;busy:boolean}){
 const [note,set]=useState(''),[on,setOn]=useState(false),[consent,setConsent]=useState(false);const stop=useRef<()=>void>(()=>{});
 useEffect(()=>()=>stop.current(),[]);
 const okKey='hodoory-voice-ok';
 async function start(allowCloud:boolean){
  const w=window as any,R=w.SpeechRecognition||w.webkitSpeechRecognition;
  if(!R){set('المتصفح ده مابيدعمش الكلام. جرّب Chrome أو Safari، أو اكتب سؤالك.');return}
  let local=false;try{local='processLocally' in R.prototype&&!!R.available&&await R.available({langs:['ar-EG'],processLocally:true})==='available'}catch{local=false}
  if(!local&&!allowCloud){let ok=false;try{ok=localStorage.getItem(okKey)==='1'}catch{ok=false}if(!ok){setConsent(true);return}}
  const r=new R();if(local)r.processLocally=true;r.lang='ar-EG';r.continuous=false;r.interimResults=true;r.maxAlternatives=1;
  let final='',sent=false;
  r.onresult=(e:any)=>{let text='';for(let i=0;i<e.results.length;i++){text+=e.results[i][0].transcript;if(e.results[i].isFinal)final=text}onText(String(final||text).slice(0,600))};
  r.onerror=(e:any)=>{setOn(false);set(e?.error==='not-allowed'||e?.error==='service-not-allowed'?'محتاج إذن الميكروفون من إعدادات المتصفح.':e?.error==='no-speech'?'ماسمعتش حاجة. دوس على المايك واتكلم.':e?.error==='network'?'خدمة الصوت محتاجة إنترنت. جرّب تاني أو اكتب سؤالك.':'تعذر الاستماع. جرّب تاني أو اكتب سؤالك.')};
  r.onend=()=>{setOn(false);const t=final.trim();if(t&&!sent){sent=true;set('');if(onFinal)onFinal(t.slice(0,600));else set('راجع النص واضغط إرسال.')}else set(v=>v==='اتكلم دلوقتي…'?'ماسمعتش سؤال. دوس على المايك واتكلم.':v)};
  stop.current=()=>{try{r.onresult=null;r.onend=null;r.abort()}catch{/* خلاص وقف */}setOn(false)};
  try{r.start();setOn(true);set('اتكلم دلوقتي…')}catch{set('تعذر تشغيل الميكروفون. جرّب تاني.')}
 }
 function toggle(){if(on){stop.current();set('');return}void start(false)}
 return <><button type="button" className={'button small ask-mic'+(on?' on':'')} disabled={busy} onClick={toggle} aria-pressed={on} aria-label={on?'وقف الاستماع':'اسأل بالصوت'}><Mic size={16}/>{on?'بسمعك… دوس للإيقاف':'اسأل بالصوت'}</button>
 {consent&&<span className="ask-voice-consent" role="dialog" aria-label="السؤال بالصوت">الجهاز ده مابيحوّلش الكلام لنص لوحده، فالمتصفح هيبعت صوتك لخدمته (Google أو Apple) يحوّله لكلام. حضوري مابيحفظش الصوت. <button type="button" className="button small primary" onClick={()=>{try{localStorage.setItem(okKey,'1')}catch{/* مش مهم */}setConsent(false);void start(true)}}>تمام، اتكلم</button><button type="button" className="button small" onClick={()=>setConsent(false)}>لأ، هكتب</button></span>}
 <small role="status">{note}</small></>
}
export function AnswerTools({value,api,topic,report,onVote}:{value:string;api:Studio;topic:string;report?:ReportData;onVote?:(kind:'up'|'down')=>void}){
 const [note,set]=useState(''),[chart,chartSet]=useState(false),[threshold,filter]=useState(''),[column,col]=useState(0),[desc,sort]=useState(true),[voted,vote]=useState(false);
 const table=report?.sections?.find(x=>x.title==='اتجاهات الفترة')||report;
 const metrics=table?.headers.map((k,i)=>({k,i})).filter(({i})=>i>0&&table.rows.some(r=>typeof r[i]==='number'))||[];
 const index=metrics[column]?.i??metrics[0]?.i;
 const rows=(table?.rows||[]).filter(r=>typeof r[index]==='number'&&String(r[0]).includes(threshold)).sort((a,b)=>(Number(b[index])-Number(a[index]))*(desc?1:-1));
 const max=Math.max(1,...rows.slice(0,30).map(r=>Math.abs(Number(r[index]))));
 async function action(kind:string){
 try{
 if(kind==='share'){
 if(!navigator.share){set('المشاركة غير متاحة هنا. يمكنك نسخ الملخص.');return}
 if(window.confirm('قد يتضمن الملخص أسماء أو بيانات مالية. تأكد من صلاحية المستلم قبل المشاركة.'))await navigator.share({title:'حضوري',text:value})
 }
 else if(kind==='copy'){await navigator.clipboard.writeText(value);set('تم نسخ الملخص.')}
 else if(kind==='voice'){const voice=window.speechSynthesis?.getVoices().find(x=>x.localService&&x.lang.startsWith('ar'));if(!voice){set('لا يوجد صوت عربي محلي متاح.');return}const line=new SpeechSynthesisUtterance(value);line.voice=voice;line.lang=voice.lang;speechSynthesis.cancel();speechSynthesis.speak(line);set('جاري القراءة')}
 else if(kind==='stop'){window.speechSynthesis?.cancel();set('')}
 else if(await api.call(kind,{topic})){vote(true);onVote?.(kind as 'up'|'down');set(kind==='down'?'شكرًا. السؤال اتسجّل من غير أسامي ولا أرقام عشان نحسّن الفهم. لو تحب، دوس «مش ده قصدي» واكتب قصدك بطريقتك.':'شكرًا لتقييمك')}
 }catch{set('الخيار غير متاح حاليًا.')}
 }
 return <div><div className="ask-choices">
 <button className="button small" onClick={()=>void action('copy')}>نسخ الملخص</button>
 <button className="button small" onClick={()=>void action('share')}>مشاركة الملخص</button>
 <button className="button small" onClick={()=>void action('voice')}>اقرأ لي</button><button className="button small" onClick={()=>void action('stop')}>إيقاف الصوت</button>
 {api.enabled&&!voted&&<><button className="button small" onClick={()=>void action('up')}>مفيد</button><button className="button small" onClick={()=>void action('down')}>غير مفيد</button></>}
 {!!metrics.length&&<button className="button small" onClick={()=>chartSet(!chart)}>{chart?'إخفاء الرسم':'رسم ومقارنة'}</button>}
 </div><small role="status">{note}</small>
 {chart&&table&&<fieldset className="guide"><div className="ask-help-filters"><select aria-label="مقياس الرسم" value={column} onChange={e=>col(+e.target.value)}>{metrics.map((x,i)=><option key={i} value={i}>{x.k}</option>)}</select><input placeholder="تصفية النتائج" value={threshold} onChange={e=>filter(e.target.value)}/><button className="button small" onClick={()=>sort(!desc)}>{desc?'تنازلي':'تصاعدي'}</button></div>
 <p>أول ٣٠ نتيجة بعد الترتيب والتصفية. طول الشريط يمثل القيمة المطلقة.</p>
 {rows.slice(0,30).map((r,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'1fr 2fr 1fr',alignItems:'center',gap:10}}><span>{r[0]}</span><div style={{height:9,background:'#b49a5825',borderRadius:8}}><div style={{height:9,borderRadius:8,background:Number(r[index])<0?'#bd534b':'#b18a35',width:Math.abs(Number(r[index]))/max*100+'%'}}/></div><strong>{r[index]}</strong></div>)}</fieldset>}
 </div>
}

export function Reveal({text}:{text:string}){
 const [shown,show]=useState(0);
 useEffect(()=>{
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){show(text.length);return}
 let i=0;
 const step=Math.max(12,Math.ceil(text.length/20));
 const timer=window.setInterval(()=>{i+=step;show(old=>Math.max(old,Math.min(i,text.length)));if(i>=text.length)clearInterval(timer)},27);
 return()=>clearInterval(timer)
 },[text]);
 return <p aria-label={text} onClick={()=>show(text.length)}>{text.slice(0,shown)}</p>
}
