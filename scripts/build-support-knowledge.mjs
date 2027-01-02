// Builds support-assistant/knowledge.md from the help centre, the website prices and FAQ, and facts.md.
import{readFileSync,writeFileSync}from'node:fs';
import{pathToFileURL}from'node:url';
import{HELP_ITEMS}from'../lib/help.ts';
import*as site from'../website/content.mjs';
const WHO={owner:'صاحب الشركة',hr:'الـ HR',manager:'مدير فرع',employee:'موظف'};
export function build(){
  const ar=Object.values(site).flatMap(v=>v&&typeof v==='object'?[v,...Object.values(v)]:[]).find(v=>v?.pricing?.plans&&v?.faq?.items&&/[\u0600-\u06ff]/.test(v.faq.title));
  const p=ar.pricing;
  return['# معلومات حضوري','',readFileSync(new URL('../support-assistant/facts.md',import.meta.url),'utf8').trim(),'','## الأسعار',`${p.title}: ${p.text}`,
    ...p.plans.map(x=>`- ${x.name}: ${x.price} ${p.month}. ${x.items.join('، ')}.`),'- '+p.more+' (حوّل للإدارة)','','## أسئلة الموقع',
    ...ar.faq.items.map(([q,a])=>`- ${q} ${a}`),'','## من مركز المساعدة جوه السيستم',
    ...HELP_ITEMS.map(x=>`- [${x.who.length===4?'الكل':x.who.map(w=>WHO[w]).join('، ')}] ${x.q[0]} ${x.a[0]}`),''].join('\n');
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){writeFileSync(new URL('../support-assistant/knowledge.md',import.meta.url),build());console.log('ok')}
