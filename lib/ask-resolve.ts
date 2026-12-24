// بيقرر «اسأل حضوري» هيمشي بفهم المحرّك الأساسي ولا بفهم الكلام المصري (ask-egyptian).
// القاعدة: المحرّك الأساسي هو الأصل. الفهم المصري بيتدخل لما الأساسي مايفهمش،
// أو لما يفهم الموضوع صح بس يختار رقم غلط (مثلًا «دقايق التأخير» تطلع عدد المتأخرين)،
// أو لما السؤال محتاج حساب مش موجود في الأساسي (مين لسه مابصمش، نسبة الحضور، ...).
import type {Snapshot} from './types.ts';
import type {AskPlan,AskParse} from './ask-hodoory-language.ts';
import {colloquial} from './ask-dialog.ts';
import {fluent} from './ask-fluent.ts';
import {route} from './ask-insights.ts';
import {topic} from './ask-topics.ts';
import {pair} from './ask-pair.ts';
import {understand,unknownWords,type Understood} from './ask-egyptian.ts';
import {normalizeArabic} from './ask-hodoory-language.ts';
import {meaning} from './ask-meaning.ts';

const RESCUE=[/لم أفهم الجزء/,/لم أتعرف على تقرير محدد/,/لم أجد موظفًا بهذا الاسم/,/تقصد غياب مسجل/,/طلبت غير المتأخرين/,/ترتيب أعلى الموظفين متاح حاليًا/,/فلتر «أكثر\/أقل من» متاح/,/هذا التقرير يعتمد على شهور كاملة/,/حدد الموظف من قائمة التحليل/,/اكتب سؤالًا عن بيانات التقارير/,/السؤال فيه نفي أو استثناء/,/رقم لم يتضح معناه/];
const OVERRIDE=new Set(['compare','noPunch','early','times','rate','perfect','discipline','upcoming','pending','profiles','howto','law','advice']);
export type Resolved={choices?:{label:string;question:string}[];source:'base'|'understood'|'suggest';understood?:Understood;base:'topic'|'route'|'plan'|'fail';parse?:AskParse};

function baseOf(raw:string,s:Snapshot,now:string,prev?:AskPlan){
 const spoken=colloquial(raw,s,prev);
 if(topic(raw)||topic(spoken))return {kind:'topic' as const};
 const r=route(spoken,s);
 if(r&&typeof r==='object')return {kind:'route' as const};
 if(typeof r==='string')return {kind:'fail' as const,parse:{ok:false,message:r,choices:[]} as AskParse};
 const p=fluent(spoken,s,now,{},prev);
 return {kind:p.ok?'plan' as const:'fail' as const,parse:p};
}
export function planOf(question:string,s:Snapshot,now:string){const p=fluent(colloquial(question,s),s,now);return p.ok?p.plan:undefined}

export function resolveAsk(raw:string,s:Snapshot,now:string,prev?:AskPlan,deep=true):Resolved{
 const b=baseOf(raw,s,now,prev);
 if(b.kind==='topic'||b.kind==='route')return {source:'base',base:b.kind};
 // المقارنة بين فترتين/اسمين بالصيغة القديمة ليها مسارها في الواجهة (pair)
 try{const pr=pair(colloquial(raw,s,prev),s,now);if(Array.isArray(pr))return {source:'base',base:'plan'}}catch{/* مش مقارنة قديمة */}
 let u:Understood|undefined;try{u=understand(raw,s,now)}catch{u=undefined}
 if(b.kind==='fail'){
  const p=b.parse!;const m=p.ok?'':p.message;
  // «ماذا لو»: محاكاة بس، مابتغيّرش حاجة
  if(u?.lab&&!/صلاح|Premium|باقه|باقة/.test(m))return {source:'understood',base:'fail',understood:u,parse:p};
  // نصلّح بس لما المحرّك قال إنه مافهمش الصياغة. أي رفض مقصود (نفي، أكتر من موضوع، فترة تاريخية لرقم حالي، صلاحيات، أوامر) بيفضل زي ما هو.
  const q=raw.replace(/[ًٌٍَُِّْ]/g,'');
  const wording=RESCUE.some(rx=>rx.test(m))
   ||/إجراءات التعديل/.test(m)&&!!u&&(u.extra?.kind==='howto'||/(?:كام|قد ايه|قد إيه|عدد|مين|ايه|إيه)/.test(q)&&!u.extra)
   ||/اختر موظفًا واحدًا للتقرير الشامل/.test(m)&&!!u&&(u.question.startsWith('ملخص')||u.extra?.kind==='teamSummary')
   ||/للتقدير المالي/.test(m)&&u?.question==='التوقعات المالية'
   ||/أكثر من موضوع/.test(m)&&!!u&&/(?:قسط|اقساط|أقساط)/.test(q)&&/السلف/.test(u.question)
   ||/علاقة الشروط/.test(m)&&u?.extra?.kind==='perfect'
   ||/أكثر من موضوع|نفي أو استثناء|علاقة الشروط|الفترات المذكورة|لم أجد الفرع|يحتمل أكثر من موظف|ذكرت أكثر من فرع|الشهر والتاريخ النسبي/.test(m)&&(['compare','attSummary','teamSummary'].includes(u?.extra?.kind||'')||u?.post?.op==='names')
   ||/أكثر من موضوع/.test(m)&&(u?.extra?.kind==='law'||u?.extra?.kind==='howto'||!!u&&u.question.startsWith('صافي')&&/(?:احضر|نحضر|هحضر|اجهز|نجهز|هجهز)/.test(q));
  // الكلمات اللي المحرّك قال إنه مافهمهاش لازم تكون معروفة عندنا، وإلا مانخمّنش
  const missed=(m.match(/«([^»]+)»/)?.[1]||'').split(' ').map(normalizeArabic).filter(Boolean),unknown=unknownWords(raw,s);
  const clear=missed.length?missed.every(w=>!unknown.includes(w)):unknown.filter(w=>w.length>2).length===0;
  if(u&&wording&&clear&&(u.extra||planOf(u.question,s,now)||u.question&&isTopicOrRoute(u.question,s)))return {source:'understood',base:'fail',understood:u,parse:p};
  // المرحلة 4: الفهم بالمعنى. بس لما المحرّك قال إنه مافهمش الصياغة (مش رفض مقصود)
  if(deep&&/لم أفهم الجزء|لم أتعرف على تقرير محدد|لم أجد موظفًا بهذا الاسم/.test(m)){
   let mm;try{mm=meaning(raw,s,now)}catch{mm=undefined}
   if(mm?.auto&&unknown.filter(w=>w.length>2).length===0){
    const r2=resolveAsk(mm.auto.question,s,now,undefined,false);
    if(r2.source==='understood')return {source:'understood',base:'fail',understood:{...r2.understood!,label:'أقرب معنى لسؤالك: '+r2.understood!.label},parse:p};
    if(r2.source==='base'&&r2.base!=='fail')return {source:'understood',base:'fail',understood:{question:mm.auto.question,label:'أقرب معنى لسؤالك: '+mm.auto.label},parse:p};
   }
   if(mm?.choices.length)return {source:'suggest',base:'fail',parse:p,choices:mm.choices};
  }
  return {source:'base',base:'fail',parse:p};
 }
 const plan=(b.parse as {ok:true;plan:AskPlan}).plan;
 if(!u)return {source:'base',base:'plan',parse:b.parse};
 const short=raw.trim().split(/\s+/).length<=3;
 if(prev&&short)return {source:'base',base:'plan',parse:b.parse};
 if(u.extra?.kind==='compare'&&plan.comparison)return {source:'base',base:'plan',parse:b.parse};
 if(u.lab||u.extra&&OVERRIDE.has(u.extra.kind))return {source:'understood',base:'plan',understood:u,parse:b.parse};
 if(u.strong&&u.question&&!(plan.metric==='employees'&&u.post?.op==='filter')){const p2=planOf(u.question,s,now);if(p2&&p2.kind===plan.kind&&(p2.metric!==plan.metric||!!u.post))return {source:'understood',base:'plan',understood:u,parse:b.parse}}
 return {source:'base',base:'plan',parse:b.parse};
}
function isTopicOrRoute(q:string,s:Snapshot){const sp=colloquial(q,s);if(topic(q)||topic(sp))return true;const r=route(sp,s);return !!r&&typeof r==='object'}
