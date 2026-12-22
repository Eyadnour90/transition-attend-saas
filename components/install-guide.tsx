'use client';
// Install help modelled on Dwaami: a steps window with the app icon, a bottom
// install bar on phones (2.5s after opening, hidden for 7 days once closed),
// and a hint to leave WhatsApp/Instagram/Facebook in-app browsers first.
import React,{useEffect,useState}from'react';
import{Download,ExternalLink,EllipsisVertical,SquarePlus,Share,SquareArrowOutUpRight,X}from'lucide-react';

export type InstallKind='ios'|'inapp'|'android'|'desktop';
const SNOOZE='hodoory-install-bar-hidden-until';

export function installKind(ua=navigator.userAgent):InstallKind{
  if(/FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Snapchat|TikTok|musical_ly|Line\/|; wv\)/i.test(ua))return'inapp';
  if(/iPad|iPhone|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1))return'ios';
  if(/Android/i.test(ua))return'android';
  return'desktop';
}
const isAr=()=>(document.documentElement.lang||'ar').startsWith('ar');

export function InstallGuide({kind,onClose}:{kind:InstallKind;onClose:()=>void}){
  const ar=isAr(),say=(a:string,b:string)=>ar?a:b;
  // The support desk installs as its own app.
  const desk=typeof location!=='undefined'&&location.pathname.startsWith('/desk'),app=desk?say('لوحة الدعم','the support desk'):say('حضوري','Hodoory');
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};addEventListener('keydown',key);return()=>removeEventListener('keydown',key)},[onClose]);
  const steps:[React.ReactNode,string][]=kind==='ios'?[
    [<Share key="a" size={18}/>,say('افتح الرابط في Safari واضغط زرار المشاركة تحت','Open this link in Safari and tap the Share button')],
    [<SquarePlus key="b" size={18}/>,say('اختار «إضافة إلى الشاشة الرئيسية»','Choose “Add to Home Screen”')],
    [<Download key="c" size={18}/>,say(`اضغط «إضافة»، وهتلاقي ${app} على الشاشة زي أي تطبيق`,`Tap “Add”. ${desk?'The support desk':'Hodoory'} appears on your home screen like any app`)],
  ]:kind==='inapp'?[
    [<EllipsisVertical key="a" size={18}/>,say('اضغط النقط التلاتة (⋮) أو (…) فوق','Tap the three dots (⋮) or (…) at the top')],
    [<ExternalLink key="b" size={18}/>,say('اختار «فتح في المتصفح» (Chrome أو Safari)','Choose “Open in browser” (Chrome or Safari)')],
    [<Download key="c" size={18}/>,say('من المتصفح اضغط «تثبيت البرنامج» تاني','In the browser, tap “Install app” again')],
  ]:kind==='android'?[
    [<EllipsisVertical key="a" size={18}/>,say('من قائمة Chrome (⋮) فوق','Open the Chrome menu (⋮) at the top')],
    [<Download key="b" size={18}/>,say('اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»','Choose “Install app” or “Add to Home screen”')],
    [<SquareArrowOutUpRight key="c" size={18}/>,say(`${app} هيفتح لوحده زي أي تطبيق على موبايلك`,`${desk?'The support desk':'Hodoory'} opens on its own like any app on your phone`)],
  ]:[
    [<Download key="a" size={18}/>,say('في شريط العنوان فوق، اضغط أيقونة التثبيت (شاشة عليها سهم)','In the address bar, click the install icon (a screen with an arrow)')],
    [<EllipsisVertical key="b" size={18}/>,say(`أو من قائمة المتصفح (⋮) اختار «تثبيت ${desk?'دعم حضوري':'حضوري'}»`,'Or from the browser menu (⋮) choose “Install”')],
    [<SquareArrowOutUpRight key="c" size={18}/>,say(`${app} هيفتح في نافذة لوحده ويظهر مع البرامج`,`${desk?'The support desk':'Hodoory'} opens in its own window and appears with your apps`)],
  ];
  return <div className="install-guide-backdrop"role="presentation"onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
    <section className="install-guide"role="dialog"aria-modal="true"aria-labelledby="install-guide-title"dir={ar?'rtl':'ltr'}>
      <button type="button"className="install-guide-close"onClick={onClose}aria-label={say('إغلاق','Close')}><X size={18}/></button>
      <img src="/brand/hodoory-install-192-v2.png"alt=""width={64}height={64}className="install-guide-icon"/>
      <h3 id="install-guide-title">{kind==='inapp'?say(`افتح ${app} في المتصفح الأول`,'Open it in your browser first'):say(`ثبّت ${app} على جهازك`,`Install ${desk?'the support desk':'Hodoory'} on your device`)}</h3>
      <p>{kind==='inapp'?say('المتصفح اللي جوه واتساب أو إنستجرام أو فيسبوك مابيسمحش بالتثبيت.','The browser inside WhatsApp, Instagram or Facebook cannot install apps.'):say('خطوات بسيطة، من غير متجر تطبيقات:','A few simple steps, no app store needed:')}</p>
      <ol>{steps.map(([icon,text],i)=><li key={i}><span className="install-guide-step-icon">{icon}</span><span>{text}</span></li>)}</ol>
      <button type="button"className="install-guide-ok"onClick={onClose}>{say('تمام','Got it')}</button>
    </section>
  </div>;
}

export function InstallBanner({installed,onInstall}:{installed:boolean;onInstall:()=>void}){
  const[show,setShow]=useState(false);
  useEffect(()=>{
    if(installed)return setShow(false);
    if(!matchMedia('(max-width: 760px)').matches||/^\/(careers|legal|billing|auth)\b/.test(location.pathname))return;
    let until=0;try{until=Number(localStorage.getItem(SNOOZE)||0)}catch{}
    if(Date.now()<until)return;
    const timer=setTimeout(()=>setShow(true),2500);return()=>clearTimeout(timer);
  },[installed]);
  if(!show||installed)return null;
  const ar=isAr(),say=(a:string,b:string)=>ar?a:b;
  const hide=()=>{setShow(false);try{localStorage.setItem(SNOOZE,String(Date.now()+7*864e5))}catch{}};
  return <aside className="install-bar"role="region"aria-label={say('تثبيت حضوري','Install Hodoory')}dir={ar?'rtl':'ltr'}>
    <img src="/brand/hodoory-install-192-v2.png"alt=""width={40}height={40}/>
    <div><strong>{say('ثبّت حضوري على موبايلك','Install Hodoory on your phone')}</strong><span>{say('افتحه بلمسة واحدة زي أي تطبيق','Open it in one tap like any app')}</span></div>
    <button type="button"className="install-bar-go"onClick={()=>{setShow(false);onInstall()}}>{say('تثبيت','Install')}</button>
    <button type="button"className="install-bar-close"onClick={hide}aria-label={say('إغلاق','Close')}><X size={18}/></button>
  </aside>;
}
