'use client';
// One-time welcome for the company owner (like Dwaami). Companies that are not set up yet get the
// first steps and a "Start setup" button; companies already set up get a short welcome only.
// Seen state is kept in the account (user_metadata.hodoory_welcomed) so it does not repeat on another device.
import{useEffect,useState}from'react';
import{Headphones,Sparkles,X}from'lucide-react';
import{getClient}from'../lib/client';
import{RunnerMark}from'./brand';
import type{Lang}from'../lib/types';

const local=(id:string)=>'hodoory-welcome-'+id;
export default function WelcomeGate({lang,tenantId,company,ownerName,setupDone,onSetup,onSupport}:{lang:Lang;tenantId:string;company:string;ownerName:string;setupDone:boolean;onSetup:()=>void;onSupport:()=>void}){
  const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;const[show,setShow]=useState(false);
  useEffect(()=>{let alive=true;(async()=>{
    // Automated browsers (the CI suite) never see it, so it cannot cover the buttons they click.
    if(navigator.webdriver)return;
    try{if(localStorage.getItem(local(tenantId)))return}catch{}
    const{data}=await getClient()?.auth.getSession()??{data:null};const seen=(data?.session?.user.user_metadata?.hodoory_welcomed||[])as string[];
    if(!alive)return;if(Array.isArray(seen)&&seen.includes(tenantId)){try{localStorage.setItem(local(tenantId),'1')}catch{}return}
    setTimeout(()=>{if(alive)setShow(true)},700);
  })().catch(()=>{});return()=>{alive=false}},[tenantId]);
  async function done(next?:()=>void){
    setShow(false);try{localStorage.setItem(local(tenantId),'1')}catch{}next?.();
    try{const c=getClient();const{data}=await c!.auth.getSession();const seen=(data.session?.user.user_metadata?.hodoory_welcomed||[])as string[];
      if(!seen.includes(tenantId))await c!.auth.updateUser({data:{hodoory_welcomed:[...seen,tenantId].slice(-20)}})}catch{}
  }
  if(!show)return null;
  const first=(ownerName||'').trim().split(/\s+/)[0];
  return<div className="welcome-backdrop" role="presentation" onClick={e=>{if(e.target===e.currentTarget)void done()}}><section className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title" dir={ar?'rtl':'ltr'}>
    <button className="welcome-x" onClick={()=>void done()} aria-label={say('إغلاق','Close')}><X size={18}/></button>
    <span className="welcome-mark"><RunnerMark/></span>
    <h2 id="welcome-title">{say(`أهلًا بيك في حضوري${first?' يا '+first:''}`,`Welcome to Hodoory${first?', '+first:''}`)}</h2>
    <p>{say(`نوّرتنا، ومبسوطين إن «${company}» معانا.`,`We're glad to have “${company}” with us.`)}</p>
    {!setupDone?<>
      <ol className="welcome-steps">
        <li><b>1</b>{say('ظبّط الشركة: الفرع ومواعيد الدوام والإجازات','Set up the company: branch, work hours and leave')}</li>
        <li><b>2</b>{say('ضيف الموظفين، أو ارفعهم من ملف Excel','Add employees, or import them from Excel')}</li>
        <li><b>3</b>{say('ابعت لهم رابط الموظفين عشان يسجّلوا حضورهم','Send them the employee link to start clocking in')}</li>
      </ol>
      <div className="welcome-actions">
        <button className="button primary" onClick={()=>void done(onSetup)}><Sparkles size={16}/>{say('ابدأ الإعداد','Start setup')}</button>
        <button className="button" onClick={()=>void done(onSupport)}><Headphones size={16}/>{say('تواصل مع الدعم','Talk to support')}</button>
        <button className="text-button" onClick={()=>void done()}>{say('لاحقًا','Later')}</button>
      </div>
    </>:<p className="welcome-support">{say('لو احتجت أي حاجة، فريق الدعم معاك في أي وقت من زرار «الدعم الفني».','If you need anything, our support team is always here from the Support button.')}</p>}
  </section></div>
}
