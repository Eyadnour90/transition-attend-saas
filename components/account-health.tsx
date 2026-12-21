'use client';
import{installErrorReporter,setErrorRelease}from'../lib/error-reporter';
import{startTracking}from'../lib/track';
import {useEffect,useState} from 'react';
import {getClient} from '../lib/client';
import type {Factor} from '@supabase/supabase-js';

function Code({id,done}:{id:string;done:()=>void}){
 const [msg,set]=useState(''),[busy,lock]=useState(false);
 return <form onSubmit={async e=>{
 e.preventDefault();if(busy)return;
 const code=String(new FormData(e.currentTarget).get('otp'));lock(true);
 try{const result=await getClient()!.auth.mfa.challengeAndVerify({factorId:id,code});if(result.error)throw result.error;done()}
 catch{set('راجع الرمز والاتصال وحاول تاني · Check code and connection')}finally{lock(false)}
 }}><label>رمز تطبيق المصادقة · Authenticator code <input autoComplete="one-time-code" required name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}/></label>
 <button className="button primary" disabled={busy}>تحقق · Verify</button><p role="status">{msg}</p></form>
}

// Reload into a new release by itself when nothing is being edited; otherwise
// keep the bar and reload as soon as the app goes to the background.
function editing(){const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return true;return !!document.querySelector('[role="dialog"],dialog[open]')}
function applyUpdate(commit:string){try{const key='hodoory-reloaded-'+commit,last=Number(sessionStorage.getItem(key)||0);if(Date.now()-last<120000)return;
 const go=()=>{sessionStorage.setItem(key,String(Date.now()));location.reload()};
 if(document.hidden||!editing())go();else{const later=()=>{if(document.hidden){document.removeEventListener('visibilitychange',later);go()}};document.addEventListener('visibilitychange',later)}}catch{}}

export function Runtime(){
 const [factor,ask]=useState(''),[offline,net]=useState(false),[update,offer]=useState(false);
 useEffect(()=>{
 let previous='',alive=true;
 const check=async()=>{
 net(!navigator.onLine);if(document.hidden||!navigator.onLine)return;
 try{const r=await fetch('/hodoory-release.json',{cache:'no-store'});if(!r.ok)return;
 const {commit}=await r.json();if(!alive||!commit)return;setErrorRelease(String(commit).slice(0,40));if(previous&&previous!==commit){offer(true);applyUpdate(commit)}previous=commit}catch{}
 };
 installErrorReporter();startTracking();(window as Window&{__hdAlive?:number}).__hdAlive=Date.now();
 try{const u=new URL(location.href);if(u.searchParams.has('r')){u.searchParams.delete('r');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}}catch{}
 void check();const timer=setInterval(check,300000);
 const events=['online','offline','visibilitychange','pageshow'];
 events.forEach(k=>window.addEventListener(k,check));
 const sub=getClient()?.auth.onAuthStateChange((_,s)=>{
 if(!alive)return;
 const active=s?.user.factors?.find(x=>x.factor_type==='totp'&&x.status==='verified');
 let level='';try{if(s)level=JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).aal}catch{}
 ask(active&&level!=='aal2'?active.id:'');
 });
 return()=>{alive=false;clearInterval(timer);events.forEach(k=>window.removeEventListener(k,check));sub?.data.subscription.unsubscribe()}
 },[]);
 if(factor)return <div style={{position:'fixed',inset:0,background:'#fcfaf4',zIndex:2147483647,padding:'10vh 6vw',overflow:'auto'}} role="dialog" aria-modal="true"><h2>التحقق بخطوتين · Two-step verification</h2><Code id={factor} done={()=>location.reload()}/><button onClick={async()=>{await getClient()?.auth.signOut({scope:'local'});location.assign('/')}}>خروج · Sign out</button></div>;
 if(offline||update)return <aside role="status" style={{position:'fixed',top:0,insetInline:0,textAlign:'center',background:'#352e24',color:'white',padding:10,zIndex:100000}}>{offline?'الاتصال مقطوع. الحضور يتطلب إنترنت · Offline':<button style={{color:'inherit',font:'inherit',textDecoration:'underline'}} onClick={()=>{if(!editing()||confirm('احفظ تعديلاتك أولاً. تحديث الآن؟ · Reload now?'))location.reload()}}>نسخة جديدة من حضوري جاهزة · تحديث</button>}</aside>;
 return null;
}

type Info={sessions?:{agent:string;since:string;current:boolean}[];errors?:number;storage?:Record<string,number>;changes?:{created_at:string;before_value:Record<string,unknown>;after_value:Record<string,unknown>}[]};
export default function AccountHealth({tenant,admin,ar}:{tenant:string;admin:boolean;ar:boolean}){
 const say=(a:string,b:string)=>ar?a:b;
 const [info,set]=useState<Info>({}),[message,tell]=useState(''),[busy,lock]=useState(false),[factor,useFactorId]=useState<Factor>(),[setup,enroll]=useState<{id:string;qr:string}>();
 const c=getClient()!;
 useEffect(()=>{
 let last=0;
 const record=(e:Event)=>{if(Date.now()-last<30000||!navigator.onLine)return;last=Date.now();
 void Promise.resolve(c.rpc('hodoory_health',{p_tenant:tenant,p_event:e.type==='error'?'runtime':e.type==='unhandledrejection'?'promise':'write'})).catch(()=>{})};
 const events=['error','unhandledrejection','hodoory-write-error'];events.forEach(x=>window.addEventListener(x,record));return()=>events.forEach(x=>window.removeEventListener(x,record))
 },[tenant,c]);
 async function run(action:()=>Promise<void>){if(busy)return;lock(true);tell('');try{await action()}catch{tell(say('تعذر إتمام العملية. راجع الاتصال وحاول تاني.','Could not complete. Check your connection.'))}finally{lock(false)}}
 async function load(){
 const {data,error}=await c.rpc('hodoory_health',{p_tenant:tenant});if(error)throw error;set(data);
 const factors=await c.auth.mfa.listFactors();if(factors.error)throw factors.error;useFactorId(factors.data.totp[0]);
 }
 return <details style={{padding:'12px',overflowWrap:'anywhere'}} onToggle={e=>{if(e.currentTarget.open)void run(load)}}>
 <summary style={{cursor:'pointer'}}>{say('أمان الحساب والجلسات','Account security and sessions')}</summary>
 <p role="status">{message}</p>
 {info.sessions?.map((s,i)=><p key={i}>{s.current?say('الجلسة الحالية','Current'):'•'} {new Date(s.since).toLocaleString()} · {s.agent}</p>)}
 {info.sessions&&info.sessions.length>1&&<button className="button" disabled={busy} onClick={()=>void run(async()=>{const r=await c.auth.signOut({scope:'others'});if(r.error)throw r.error;await load()})}>{say('تسجيل خروج كل الأجهزة الأخرى','Sign out other devices')}</button>}
 {(admin||factor)&&<><h4>{say('التحقق بخطوتين (اختياري)','Optional two-step verification')}</h4>
 {factor?<button className="button" disabled={busy} onClick={()=>void run(async()=>{if(!confirm(say('إيقاف التحقق بخطوتين؟','Disable verification?')))return;const r=await c.auth.mfa.unenroll({factorId:factor.id});if(r.error)throw r.error;await c.auth.refreshSession();await load()})}>{say('إيقاف التحقق','Disable verification')}</button>:setup?<><p>{say('امسح الكود بتطبيق المصادقة واحتفظ بنسخة آمنة لاستعادة الوصول.','Scan with your authenticator and keep a secure recovery copy.')}</p><img width={190} alt="Authenticator QR" src={setup.qr}/><Code id={setup.id} done={()=>location.reload()}/><button onClick={()=>void run(async()=>{const r=await c.auth.mfa.unenroll({factorId:setup.id});if(r.error)throw r.error;enroll(undefined)})}>{say('إلغاء','Cancel')}</button></>:<button disabled={busy} className="button" onClick={()=>void run(async()=>{const r=await c.auth.mfa.enroll({factorType:'totp',friendlyName:'Hodoory '+Date.now()});if(r.error)throw r.error;enroll({id:r.data.id,qr:r.data.totp.qr_code})})}>{say('ربط تطبيق المصادقة','Set up authenticator')}</button>}</>}
 {info.errors!==undefined&&<><p>{say('أخطاء آخر ٢٤ ساعة تقريبًا','Errors in ~24h')} · {info.errors}</p><h4>{say('مساحة الملفات','File storage')}</h4>{Object.entries(info.storage||{}).map(([k,v])=><p key={k}>{k} · {(v/1048576).toFixed(2)} MiB</p>)}
 {info.changes?.map((x,i)=><div key={i}><strong>{new Date(x.created_at).toLocaleString()} · {String(x.before_value.employee)}</strong>{Object.keys(x.before_value).filter(k=>k!=='employee').map(k=><p dir="ltr" key={k}>{k} · {String(x.before_value[k])} → {String(x.after_value[k])}</p>)}</div>)}</>}
 </details>
}
