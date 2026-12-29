// Hodoory's own visitor analytics (no third party), ported from Dwaami's dwt.js.
// Only signed-out visitors are tracked (plans, signup, login, tour): once someone signs in we stop
// recording clicks and views, and devices used by employees/HR/managers are never tracked again.
// Batches go with navigator.sendBeacon to the `track` edge function.
type Ev={t:string;n?:string;p:string;m?:Record<string,unknown>};
const STAFF='hodoory-staff',VID='hodoory-vid',SESS='hodoory-visit';
let started=false,quiet=false,queue:Ev[]=[],sent=0,maxScroll=0,active=0,lastTick=0,visible=true,dirty=false,lastDur=0;
let session:{id:string;last:number;src:string}|null=null,vid='',isNew=false,endpoint='';

const rid=(n:number)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,'0')).join('');
function uuid(){const h=rid(16);return`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-${((parseInt(h[16],16)&3)|8).toString(16)}${h.slice(17,20)}-${h.slice(20,32)}`}
function get(store:Storage,k:string){try{return store.getItem(k)}catch{return null}}
function set(store:Storage,k:string,v:string){try{store.setItem(k,v)}catch{}}

export function visitorId(){return vid||get(localStorage,VID)||''}
/** Same id, created if this browser has none; '' when storage is blocked. */
export function deviceId(){const ok=/^[A-Za-z0-9_-]{8,64}$/;if(!ok.test(visitorId()))set(localStorage,VID,'v'+rid(10));const id=visitorId();return ok.test(id)?id:''}
/** Stop recording browsing (after sign-in). Funnel events sent with `force` still go out. */
export function trackQuiet(on:boolean){quiet=on}
/** This device belongs to company staff: never track it again. */
export function markStaffDevice(){set(localStorage,STAFF,'1');quiet=true;queue=[]}

/** Signed-out visitor on a device that is not used by company staff (the only people ads measurement may see). */
export function marketingVisitor(){return started&&!quiet&&get(localStorage,STAFF)!=='1'}

export function track(t:string,n?:string,m?:Record<string,unknown>,force=false){
  if(!started||(quiet&&!force))return;
  const e:Ev={t,p:location.pathname.slice(0,200)};if(n)e.n=String(n).slice(0,80);if(m)e.m=m;queue.push(e);
  if(queue.length>=20||force||['signup_start','login','tour','chat_start'].includes(t))flush();
}

function tick(){const now=Date.now();if(visible)active+=Math.min(now-lastTick,60000);lastTick=now}
function payload(){
  const q=new URLSearchParams(location.search);
  const p:Record<string,unknown>={sid:session!.id,vid,site:'app',ev:queue.splice(0,40),scroll:maxScroll,dur:Math.round(active/1000)};
  if(!sent){
    let ref=document.referrer||'',host='';try{host=ref?new URL(ref).hostname:''}catch{}
    if(host===location.hostname){ref='';host=''}
    const click=['fbclid','ttclid','ScCid','gclid','gbraid','wbraid'].find(k=>q.get(k));
    Object.assign(p,{isNew,ref:ref.slice(0,300),refHost:host,landing:(location.pathname+location.search).slice(0,300),lang:navigator.language||'',
      utm:{source:q.get('utm_source')||'',medium:q.get('utm_medium')||'',campaign:q.get('utm_campaign')||'',content:q.get('utm_content')||'',term:q.get('utm_term')||''},
      ...(click?{click:{type:click,id:(q.get(click)||'').slice(0,200)}}:{})});
  }
  return p;
}
export function flush(final=false){
  if(!started)return;tick();const dur=Math.round(active/1000);
  if(sent&&!queue.length&&!dirty&&!(final&&dur>lastDur))return;
  lastDur=dur;dirty=false;const body=JSON.stringify(payload());sent=1;
  try{if(!(navigator.sendBeacon&&navigator.sendBeacon(endpoint,new Blob([body],{type:'text/plain'}))))void fetch(endpoint,{method:'POST',body,keepalive:true,mode:'cors',headers:{'content-type':'text/plain'}}).catch(()=>{})}catch{}
}

function clickName(el:Element){
  const dt=el.getAttribute('data-track');if(dt)return dt;
  const h=(el.getAttribute('href')||'').toLowerCase();
  if(/wa\.me|whatsapp/.test(h))return'whatsapp';if(/^tel:/.test(h))return'call';if(/^mailto:/.test(h))return'email';
  return el.tagName==='A'?'link':'button';
}

export function startTracking(){
  if(started||typeof window==='undefined')return;
  const w=window as Window&{__hdTrackTest?:boolean};
  if(!w.__hdTrackTest&&(navigator.webdriver||/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)))return;
  if(get(localStorage,STAFF)==='1')return;
  // Employees sign in from their company link; those pages are not marketing visits.
  if(/^\/(company|preview|owner-demo|account|desk)\//.test(location.pathname))return;
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;if(!url)return;
  endpoint=url.replace(/\/$/,'')+'/functions/v1/track';started=true;
  // A visitor coming from hodoory.com keeps the same id, so the signup is tied to the ad that brought them.
  const handed=new URLSearchParams(location.search).get('hd_vid')||'';
  if(/^[A-Za-z0-9_-]{8,64}$/.test(handed)&&!get(localStorage,VID))set(localStorage,VID,handed);
  vid=get(localStorage,VID)||'';if(!/^[A-Za-z0-9_-]{8,64}$/.test(vid)){vid='v'+rid(10);set(localStorage,VID,vid);isNew=true}
  const q=new URLSearchParams(location.search),now=Date.now();
  try{session=JSON.parse(get(sessionStorage,SESS)||'null')}catch{session=null}
  const fresh=!session||now-session.last>30*60000||(!!q.get('utm_source')&&q.get('utm_source')!==session.src);
  if(fresh)session={id:uuid(),last:now,src:q.get('utm_source')||''};else sent=1;
  session!.last=now;set(sessionStorage,SESS,JSON.stringify(session));
  lastTick=now;visible=document.visibilityState==='visible';
  document.addEventListener('click',ev=>{
    if(quiet)return;const el=(ev.target as Element|null)?.closest?.('a,button,[data-track]');if(!el||el.closest('[data-notrack]'))return;
    const text=((el as HTMLElement).innerText||el.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,50);
    track('click',clickName(el),{x:text});
  },true);
  addEventListener('scroll',()=>{const h=document.documentElement,sc=Math.min(100,Math.round((scrollY+innerHeight)/Math.max(h.scrollHeight,1)*100));if(sc>maxScroll){maxScroll=sc;dirty=true}},{passive:true});
  document.addEventListener('visibilitychange',()=>{tick();visible=document.visibilityState==='visible';if(!visible)flush(true)});
  addEventListener('pagehide',()=>flush(true));
  track('page');
  setTimeout(()=>flush(),1500);
  setInterval(()=>{if(queue.length||dirty)flush()},15000);
}
