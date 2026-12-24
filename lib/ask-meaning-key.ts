// بيحدّد «النية» بتاعة سؤال اتفهم (عشان نبني بيها أمثلة موديل المعنى ونختبره)
import type {Snapshot} from './types.ts';
import {colloquial} from './ask-dialog.ts';
import {fluent} from './ask-fluent.ts';
import {route} from './ask-insights.ts';
import {topic} from './ask-topics.ts';
import {resolveAsk,planOf} from './ask-resolve.ts';
import type {AskPlan} from './ask-hodoory-language.ts';
import type {Post} from './ask-egyptian.ts';

function planKey(p:AskPlan,post?:Post){
 let k=p.kind+'/'+p.metric;
 if(p.kind==='attendance')k+=':'+(p.status==='absent'?'absent':p.status==='open'?'open':'present');
 if(p.kind==='payroll'&&p.metric==='net'&&(p.status==='paid'||p.status==='unpaid'))k+=':'+p.status;
 if(p.kind==='leave'&&p.metric==='requests')k+=':'+(['approved','pending','rejected'].includes(p.status)?p.status:'all');
 if(p.kind==='permissions'&&p.metric==='requests')k+=':'+(p.status==='pending'?'pending':'all');
 if(p.top)k+='+top';
 if(post&&post.op!=='names')k+='+'+post.op;
 return k;
}
export function intentKey(q:string,s:Snapshot,now:string):string|undefined{
 const r=resolveAsk(q,s,now);
 if(r.source==='understood'){
  const u=r.understood!;if(u.lab)return;
  if(u.extra){const e=u.extra;
   if(e.kind==='discipline')return 'x:discipline:'+e.dir;
   if(e.kind==='advice')return 'x:advice:'+e.topic;
   if(e.kind==='profiles')return 'x:profiles:'+e.topic;
   if(e.kind==='why')return 'x:why:'+(e.family==='attendance'?'late':['ot','bonus'].includes(e.family)?'payroll':e.family);
   if(e.kind==='forecast')return 'x:forecast:'+(e.topic==='absence'?'late':e.topic);
   if(['howto','compare'].includes(e.kind))return;
   return 'x:'+e.kind;
  }
  const sp=colloquial(u.question,s);const t=topic(u.question)||topic(sp);if(t)return 'topic:'+t;
  const rt=route(sp,s);if(rt&&typeof rt==='object')return 'route:'+rt.mode;
  const p=planOf(u.question,s,now);return p?planKey(p,u.post):undefined;
 }
 const sp=colloquial(q,s);const t=topic(q)||topic(sp);if(t)return 'topic:'+t;
 const rt=route(sp,s);if(rt&&typeof rt==='object')return 'route:'+rt.mode;
 const p=fluent(sp,s,now);return p.ok?planKey(p.plan):undefined;
}
