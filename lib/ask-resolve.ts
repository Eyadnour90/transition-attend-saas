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
import {understand,unknownWords,type Understood} from './ask-egyptian.ts';
import {normalizeArabic} from './ask-hodoory-language.ts';

const RESCUE=[/لم أفهم الجزء/,/لم أتعرف على تقرير محدد/,/لم أجد موظفًا بهذا الاسم/,/تقصد غياب مسجل/,/طلبت غير المتأخرين/,/ترتيب أعلى الموظفين متاح حاليًا/,/فلتر «أكثر\/أقل من» متاح/,/هذا التقرير يعتمد على شهور كاملة/,/حدد الموظف من قائمة التحليل/,/اكتب سؤالًا عن بيانات التقارير/,/السؤال فيه نفي أو استثناء/,/رقم لم يتضح معناه/];
const OVERRIDE=new Set(['noPunch','early','times','rate','perfect','discipline','upcoming','pending','profiles','howto','law','advice']);
export type Resolved={source:'base'|'understood';understood?:Understood;base:'topic'|'route'|'plan'|'fail';parse?:AskParse};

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

export function resolveAsk(raw:string,s:Snapshot,now:string,prev?:AskPlan):Resolved{
 const b=baseOf(raw,s,now,prev);
 if(b.kind==='topic'||b.kind==='route')return {source:'base',base:b.kind};
 let u:Understood|undefined;try{u=understand(raw,s,now)}catch{u=undefined}
 if(b.kind==='fail'){
  const p=b.parse!;const m=p.ok?'':p.message;
  // نصلّح بس لما المحرّك قال إنه مافهمش الصياغة. أي رفض مقصود (نفي، أكتر من موضوع، فترة تاريخية لرقم حالي، صلاحيات، أوامر) بيفضل زي ما هو.
  const q=raw.replace(/[ًٌٍَُِّْ]/g,'');
  const wording=RESCUE.some(rx=>rx.test(m))
   ||/إجراءات التعديل/.test(m)&&!!u&&(u.extra?.kind==='howto'||/(?:كام|قد ايه|قد إيه|عدد|مين|ايه|إيه)/.test(q)&&!u.extra)
   ||/اختر موظفًا واحدًا للتقرير الشامل/.test(m)&&!!u&&u.question.startsWith('ملخص')
   ||/للتقدير المالي/.test(m)&&u?.question==='التوقعات المالية'
   ||/أكثر من موضوع/.test(m)&&!!u&&/(?:قسط|اقساط|أقساط)/.test(q)&&/السلف/.test(u.question)
   ||/علاقة الشروط/.test(m)&&u?.extra?.kind==='perfect'
   ||/أكثر من موضوع/.test(m)&&(u?.extra?.kind==='law'||u?.extra?.kind==='howto'||!!u&&u.question.startsWith('صافي')&&/(?:احضر|نحضر|هحضر|اجهز|نجهز|هجهز)/.test(q));
  // الكلمات اللي المحرّك قال إنه مافهمهاش لازم تكون معروفة عندنا، وإلا مانخمّنش
  const missed=(m.match(/«([^»]+)»/)?.[1]||'').split(' ').map(normalizeArabic).filter(Boolean),unknown=unknownWords(raw,s);
  const clear=missed.length?missed.every(w=>!unknown.includes(w)):unknown.filter(w=>w.length>2).length===0;
  if(u&&wording&&clear&&(u.extra||planOf(u.question,s,now)||u.question&&isTopicOrRoute(u.question,s)))return {source:'understood',base:'fail',understood:u,parse:p};
  return {source:'base',base:'fail',parse:p};
 }
 const plan=(b.parse as {ok:true;plan:AskPlan}).plan;
 if(!u)return {source:'base',base:'plan',parse:b.parse};
 const short=raw.trim().split(/\s+/).length<=3;
 if(prev&&short)return {source:'base',base:'plan',parse:b.parse};
 if(u.extra&&OVERRIDE.has(u.extra.kind))return {source:'understood',base:'plan',understood:u,parse:b.parse};
 if(u.strong&&u.question&&!(plan.metric==='employees'&&u.post?.op==='filter')){const p2=planOf(u.question,s,now);if(p2&&p2.kind===plan.kind&&(p2.metric!==plan.metric||!!u.post))return {source:'understood',base:'plan',understood:u,parse:b.parse}}
 return {source:'base',base:'plan',parse:b.parse};
}
function isTopicOrRoute(q:string,s:Snapshot){const sp=colloquial(q,s);if(topic(q)||topic(sp))return true;const r=route(sp,s);return !!r&&typeof r==='object'}
