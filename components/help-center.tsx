'use client';
// «المساعدة»: answers to the most common questions inside Hodoory, per role, with search and a direct line to help.
import{useMemo,useState}from'react';
import{BookOpen,Headphones,LifeBuoy,MessagesSquare,Search}from'lucide-react';
import type{Lang}from'../lib/types';

import{helpFor,type HelpRole}from'../lib/help';

export function HelpCenter({lang,role,openTab,openChat,hrDesk}:{lang:Lang;role:HelpRole;openTab:(tab:string)=>void;openChat?:()=>void;hrDesk?:boolean}){
 const ar=lang==='ar',L=ar?0:1,[q,setQ]=useState('');
 const items=useMemo(()=>{const k=q.trim().toLowerCase();return helpFor(role).filter(x=>!k||(x.q[0]+x.q[1]+x.a[0]+x.a[1]+(x.tags||'')).toLowerCase().includes(k))},[q,role]);
 return <section className="help-center">
  <div className="help-top">
   <div className="search-input"><Search size={16}/><input aria-label={ar?'ابحث في المساعدة':'Search help'}placeholder={ar?'اكتب سؤالك… مثلًا: إجازة، الموقع، الكاميرا':'Type your question… e.g. leave, location, camera'}value={q}onChange={e=>setQ(e.target.value)}/></div>
   <div className="help-actions">
    {openChat&&<button className="button primary"onClick={openChat}><Headphones size={16}/>{ar?'كلّم دعم حضوري':'Chat with Hodoory support'}</button>}
    {role==='employee'&&hrDesk&&<button className="button primary"onClick={()=>openTab('hr-desk')}><MessagesSquare size={16}/>{ar?'اطلب من الموارد البشرية':'Ask HR'}</button>}
    {role==='employee'&&<button className="button"onClick={()=>openTab('requests')}><LifeBuoy size={16}/>{ar?'طلب جديد':'New request'}</button>}
    <button className="button"onClick={()=>openTab('regulations')}><BookOpen size={16}/>{ar?'لائحة الشركة':'Company handbook'}</button>
   </div>
  </div>
  <div className="help-list">{items.map(x=><details className="panel help-item"key={x.q[1]}><summary>{x.q[L]}</summary><p>{x.a[L]}</p></details>)}
   {!items.length&&<div className="panel help-empty"><b>{ar?'مالقيناش إجابة للسؤال ده':'No answer found'}</b><span>{ar?'جرّب كلمة تانية، أو كلّمنا وهنرد عليك.':'Try another word, or contact us and we will reply.'}</span></div>}
  </div>
 </section>
}
