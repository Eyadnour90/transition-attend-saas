// بيبني lib/ask-meaning-data.ts من بنك الأسئلة وصيغ المحرّك. شغّله بعد أي إضافة للبنك:
// node --experimental-strip-types scripts/build-ask-meaning.mjs
import fs from 'node:fs';
import {reviewSeed} from '../lib/review.ts';
import {groups} from '../lib/ask-fluent.ts';
import {presets} from '../lib/ask-dialog.ts';
import {askExamples} from '../lib/ask-hodoory-vocabulary.ts';
import {topicMap} from '../lib/ask-topics.ts';
import {meaningText} from '../lib/ask-egyptian.ts';
import {intentKey} from '../lib/ask-meaning-key.ts';
import {INTENTS} from '../lib/ask-meaning.ts';
const s=reviewSeed(),NOW='2026-12-20T11:00:00Z';
const root=new URL('..',import.meta.url);
const bank=fs.readFileSync(new URL('tests/fixtures/ask-egyptian-bank.txt',root),'utf8').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(l=>l.split('=>')[0].trim());
const extra=fs.existsSync(new URL('tests/fixtures/ask-meaning-extra.txt',root))?fs.readFileSync(new URL('tests/fixtures/ask-meaning-extra.txt',root),'utf8').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')):[];
const sources=[...bank,...groups.flat(),...presets,...askExamples.map(x=>x.question),...[...topicMap.keys()],...Object.values(INTENTS).map(x=>x.q)];
const out=new Map();let skipped=0;
for(const raw of sources){
 // سطر من الملف الإضافي ممكن يكون «سؤال => نية» صريحة
 const key=intentKey(raw,s,NOW);
 if(!key||!INTENTS[key]){skipped++;continue}
 const mt=meaningText(raw,s,NOW);if(!mt?.text)continue;const t=mt.text+' [p:'+mt.pk+']';
 if(!out.has(t))out.set(t,key);
}
for(const l of extra){const [q,k]=l.split('=>').map(x=>x.trim());if(!k||!INTENTS[k])throw Error('bad intent in extra: '+l);const mt=meaningText(q,s,NOW);if(mt?.text)out.set(mt.text+' [p:'+mt.pk+']',k)}
const rows=[...out].map(([t,k])=>[k,t]).sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
fs.writeFileSync(new URL('lib/ask-meaning-data.ts',root),'// اتولّد من scripts/build-ask-meaning.mjs — ماتعدّلوش بإيدك\nexport const EXAMPLES:readonly (readonly [string,string])[]='+JSON.stringify(rows)+';\n');
const per={};for(const [k] of rows)per[k]=(per[k]||0)+1;
console.log('examples',rows.length,'intents',Object.keys(per).length,'skipped',skipped);
console.log(Object.entries(per).sort((a,b)=>a[1]-b[1]).slice(0,15).map(x=>x.join(':')).join(' '));
