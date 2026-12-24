// «اسأل حضوري» بيتعلّم من الناس: قبل ما أي سؤال يتسجّل (عشان نحسّن الفهم)، بنشيل منه الأسامي والفروع والأرقام والإيميلات والموبايلات.
// السيرفر (attend_private.ask_mask) بيشيل الأرقام وأسامي الموظفين تاني للأمان.
import type {Snapshot} from './types.ts';
import {normalizeArabic as n} from './ask-hodoory-language.ts';

const esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function maskQuestion(raw:string,s:Pick<Snapshot,'employees'|'branches'>):string{
 let q=String(raw||'').slice(0,600).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
 q=' '+n(q).replace(/[\w.%+-]+@[\w.-]+\.\w+/g,' EMAIL ').replace(/[؟?!،]+/g,' ').replace(/(?<!\d)[.,](?!\d)/g,' ')+' ';
 q=q.replace(/\+?\d[\d\s-]{6,}\d/g,' # ').replace(/\d+(?:[.,:/-]\d+)*/g,' # ');
 const emp=(s.employees||[]).map(e=>n(e.name)).filter(x=>x.length>=2).sort((a,b)=>b.length-a.length);
 const br=(s.branches||[]).flatMap(b=>{const x=n(b.name),y=x.replace(/^(?:الفرع|فرع) /,''),z=y.replace(/^ال/,'');return [x,y,...(z.length>=4?[z]:[])]}).filter(x=>x.length>=3).sort((a,b)=>b.length-a.length);
 for(const x of emp)q=q.replace(new RegExp(' ([وبل]?)'+esc(x)+'(?= )','g'),' $1NAME');
 for(const x of br)q=q.replace(new RegExp(' ([وبل]?)'+esc(x)+'(?= )','g'),' $1BRANCH');
 const words=new Set(emp.flatMap(x=>x.split(' ')).filter(w=>w.length>=3));
 q=q.split(' ').map(w=>{const bare=w.replace(/^[وبل](?=..)/,'');return words.has(w)?'NAME':words.has(bare)?w.slice(0,w.length-bare.length)+'NAME':w}).join(' ');
 return q.replace(/EMAIL/g,'«إيميل»').replace(/BRANCH/g,'«فرع»').replace(/NAME/g,'«اسم»').replace(/\s+/g,' ').trim().slice(0,300);
}
