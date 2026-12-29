// Meta Pixel + Conversions API for signed-out visitors only (same rules as lib/track.ts: never after sign-in,
// never on devices used by employees/HR/managers). Every event goes twice with one event_id: the browser pixel
// and our server (`meta-events`), and Meta counts it once. StartTrial and Purchase come from the server only,
// from confirmed payments. Dwaami has its own separate pixel.
import config from'../config/meta.json';
import{marketingVisitor}from'./track';
type Data={value?:number;currency?:string;content_name?:string};
type User={email?:string;phone?:string;eh?:string};
type Fbq={(...a:unknown[]):void;callMethod?:(...a:unknown[])=>void;queue:unknown[];push:unknown;loaded:boolean;version:string;disablePushState?:boolean};
const PIXEL=String(config.pixel||'');
let loaded=false;const once=new Set<string>();
const cookie=(n:string)=>{const m=document.cookie.match('(?:^|; )'+n+'=([^;]*)');return m?decodeURIComponent(m[1]):''};
function load(){
  if(loaded)return;loaded=true;const w=window as Window&{fbq?:Fbq;_fbq?:Fbq};
  if(!w.fbq){const n=((...a:unknown[])=>{if(n.callMethod)n.callMethod(...a);else n.queue.push(a)})as Fbq;n.queue=[];n.push=n;n.loaded=true;n.version='2.0';w.fbq=n;w._fbq=n;
    const s=document.createElement('script');s.async=true;s.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(s)}
  w.fbq!.disablePushState=true;            // no automatic PageView on in-app navigation
  w.fbq!('set','autoConfig',false,PIXEL);  // no automatic button or form collection
  w.fbq!('init',PIXEL);
}
/** `key` sends the event once per page load. Email and phone go to our server only, which hashes them. */
export function metaEvent(name:'PageView'|'ViewContent'|'Lead'|'InitiateCheckout',data:Data={},user:User={},key=''){
  try{
    if(!/^\d{10,20}$/.test(PIXEL)||!marketingVisitor())return;if(key){if(once.has(key))return;once.add(key)}
    load();const id=crypto.randomUUID();(window as Window&{fbq?:Fbq}).fbq!('track',name,data,{eventID:id});
    const send=()=>{let fbc=cookie('_fbc');const c=new URLSearchParams(location.search).get('fbclid');if(!fbc&&c)fbc='fb.1.'+Date.now()+'.'+c;
      const body=JSON.stringify({event:name,event_id:id,url:location.origin+location.pathname,fbp:cookie('_fbp'),fbc,data,user}),url=String(process.env.NEXT_PUBLIC_SUPABASE_URL||'').replace(/\/$/,'')+'/functions/v1/meta-events';
      if(!(navigator.sendBeacon&&navigator.sendBeacon(url,new Blob([body],{type:'text/plain'}))))void fetch(url,{method:'POST',body,keepalive:true,headers:{'content-type':'text/plain'}}).catch(()=>{})};
    // Give the pixel a moment to set _fbp, except right before leaving for the payment page.
    if(cookie('_fbp')||name==='InitiateCheckout')send();else setTimeout(send,900);
  }catch{/* ads measurement never breaks the page */}
}
