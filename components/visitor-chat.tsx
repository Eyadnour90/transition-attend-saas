'use client';
// Support chat for signed-out visitors (plans, signup, login). The conversation is kept on this
// device (id + secret); replies come from the Hodoory team via public.hodoory_visitor_chats.
import{useEffect,useRef,useState}from'react';
import{Headphones,LoaderCircle,Send,X}from'lucide-react';
import{getClient}from'../lib/client';
import{track,visitorId}from'../lib/track';import{metaEvent}from'../lib/meta';
import type{Lang}from'../lib/types';

type Msg={id:number;from:'visitor'|'staff'|'bot';author?:string|null;body:string;at:string};
type Saved={id:string;token:string;seen:number};
const KEY='hodoory-chat';
const readSaved=():Saved|null=>{try{const v=JSON.parse(localStorage.getItem(KEY)||'null');return v&&v.id&&v.token?v:null}catch{return null}};
const writeSaved=(v:Saved|null)=>{try{if(v)localStorage.setItem(KEY,JSON.stringify(v));else localStorage.removeItem(KEY)}catch{}};

export function chatErrorText(code:string,ar:boolean){
  const m:Record<string,[string,string]>={
    NAME_REQUIRED:['اكتب اسمك (حرفين على الأقل).','Please enter your name.'],
    CONTACT_REQUIRED:['اكتب بريدك أو رقم موبايلك عشان نقدر نرد عليك.','Add your email or mobile so we can reply.'],
    INVALID_EMAIL:['البريد الإلكتروني مش صحيح.','The email address is not valid.'],
    INVALID_PHONE:['رقم الموبايل مش صحيح.','The mobile number is not valid.'],
    INVALID_MESSAGE:['اكتب رسالتك.','Please write your message.'],
    RATE_LIMITED:['محاولات كتير في وقت قصير. حاول تاني بعد شوية.','Too many attempts. Please try again shortly.'],
    NOT_FOUND:['المحادثة دي مش متاحة. ابدأ محادثة جديدة.','This conversation is no longer available. Start a new one.'],
  };
  const hit=Object.keys(m).find(k=>code.includes(k));
  return hit?m[hit][ar?0:1]:ar?'تعذر الإرسال. اتأكد من الاتصال وحاول تاني.':'Could not send. Check your connection and try again.';
}
const errCode=(e:unknown)=>String((e as{message?:string})?.message||e||'');

export default function VisitorChat({lang}:{lang:Lang}){
  const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
  const[open,setOpen]=useState(false),[saved,setSaved]=useState<Saved|null>(null),[msgs,setMsgs]=useState<Msg[]>([]),[status,setStatus]=useState('open');
  const[busy,setBusy]=useState(false),[error,setError]=useState(''),[unread,setUnread]=useState(0),[draft,setDraft]=useState('');
  const after=useRef(0),list=useRef<HTMLDivElement>(null),openRef=useRef(false);
  useEffect(()=>{setSaved(readSaved())},[]);
  useEffect(()=>{openRef.current=open},[open]);

  function merge(items:Msg[],st?:string){if(st)setStatus(st);if(!items.length)return;after.current=Math.max(after.current,...items.map(m=>m.id));setMsgs(prev=>{const ids=new Set(prev.map(m=>m.id));return[...prev,...items.filter(m=>!ids.has(m.id))]})}
  async function poll(s:Saved){
    const c=getClient();if(!c)return;
    const{data,error:e}=await c.rpc('hodoory_chat_poll',{p_id:s.id,p_token:s.token,p_after:after.current});
    if(e){if(/NOT_FOUND/.test(e.message)){writeSaved(null);setSaved(null);setMsgs([]);after.current=0}return}
    merge(data?.messages||[],data?.status);
  }
  // Poll every 4s while open and every 45s while closed; never while the tab is hidden.
  useEffect(()=>{if(!saved)return;let alive=true,n=0;void poll(saved);
    const timer=setInterval(()=>{n++;if(alive&&document.visibilityState==='visible'&&(openRef.current||n%11===0))void poll(saved)},4000);
    return()=>{alive=false;clearInterval(timer)}},[saved?.id]);
  useEffect(()=>{if(!saved)return;const replies=msgs.filter(m=>m.from==='staff'&&m.id>saved.seen);
    if(open){const top=msgs.length?msgs[msgs.length-1].id:0;if(top>saved.seen){const next={...saved,seen:top};writeSaved(next);setSaved(next)}setUnread(0)}else setUnread(replies.length)},[msgs,open]);
  useEffect(()=>{if(open)list.current?.scrollTo({top:list.current.scrollHeight})},[msgs.length,open]);

  async function start(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;const d=Object.fromEntries(new FormData(e.currentTarget))as Record<string,string>;
    const c=getClient();if(!c){setError(chatErrorText('',ar));return}
    setBusy(true);setError('');
    try{const{data,error:er}=await c.rpc('hodoory_chat_start',{p:{name:d.name,email:d.email,phone:d.phone,body:d.body,lang,vid:visitorId(),page:location.pathname}});if(er)throw er;
      const s:Saved={id:data.id,token:data.token,seen:0};writeSaved(s);after.current=0;setMsgs([]);merge(data.chat?.messages||[],data.chat?.status);setSaved(s);track('chat_start',undefined,undefined,true);metaEvent('Lead',{content_name:'support_chat'},{email:d.email,phone:d.phone})}
    catch(err){setError(chatErrorText(errCode(err),ar))}finally{setBusy(false)}
  }
  async function send(e:React.FormEvent){
    e.preventDefault();const body=draft.trim();if(!body||busy||!saved)return;const c=getClient();if(!c)return;
    setBusy(true);setError('');
    try{const{error:er}=await c.rpc('hodoory_chat_send',{p_id:saved.id,p_token:saved.token,p_body:body});if(er)throw er;setDraft('');await poll(saved)}
    catch(err){setError(chatErrorText(errCode(err),ar))}finally{setBusy(false)}
  }
  function fresh(){writeSaved(null);setSaved(null);setMsgs([]);after.current=0;setStatus('open');setError('')}
  const time=(at:string)=>new Date(at).toLocaleTimeString(ar?'ar-EG':'en-GB',{hour:'numeric',minute:'2-digit'});

  return<div className="hc" dir={ar?'rtl':'ltr'} data-notrack>
    {!open&&<button className="hc-launch" onClick={()=>{setOpen(true);track('chat_open',undefined,undefined,true)}} aria-label={say('الدعم الفني','Support')}><Headphones size={19}/><span>{say('الدعم الفني','Support')}</span>{unread>0&&<i aria-label={say('رسائل جديدة','New messages')}>{unread}</i>}</button>}
    {open&&<section className="hc-panel" role="dialog" aria-label={say('الدعم الفني','Support')}>
      <header className="hc-head"><span className="hc-avatar"><Headphones size={18}/></span><div><strong>{say('فريق دعم حضوري','Hodoory support')}</strong><small>{say('بنرد عادةً خلال دقايق في مواعيد العمل','We usually reply within minutes during working hours')}</small></div><button className="hc-x" onClick={()=>setOpen(false)} aria-label={say('إغلاق','Close')}><X size={18}/></button></header>
      {!saved?<form className="hc-form" onSubmit={start}>
        <p>{say('سيب لنا سؤالك وبياناتك، وهنرد عليك هنا وعلى بريدك أو موبايلك.','Leave your question and contact details; we will reply here.')}</p>
        <label>{say('الاسم','Name')}<input name="name" required minLength={2} maxLength={80} autoComplete="name"/></label>
        <label>{say('البريد الإلكتروني','Email')}<input name="email" type="email" maxLength={160} autoComplete="email" dir="ltr"/></label>
        <label>{say('رقم الموبايل','Mobile')}<input name="phone" type="tel" maxLength={20} autoComplete="tel" dir="ltr" inputMode="tel"/></label>
        <label>{say('سؤالك','Your question')}<textarea name="body" required minLength={2} maxLength={2000} rows={3}/></label>
        <small className="hc-note">{say('اكتب البريد أو الموبايل (واحد منهم على الأقل).','Email or mobile, at least one.')}</small>
        {error&&<p className="hc-error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{busy&&<LoaderCircle className="spin" size={16}/>}{say('ابدأ المحادثة','Start chat')}</button>
      </form>:<>
        <div className="hc-list" ref={list} aria-live="polite">{msgs.map(m=><article key={m.id} className={'hc-msg '+(m.from==='visitor'?'mine':'theirs')}>{m.from!=='visitor'&&<b>{m.author||say('فريق حضوري','Hodoory team')}</b>}<p>{m.body}</p><time>{time(m.at)}</time></article>)}
          {!msgs.length&&<p className="hc-empty"><LoaderCircle className="spin" size={18}/></p>}</div>
        {status==='closed'&&<p className="hc-closed">{say('المحادثة دي اتقفلت. تقدر تكتب تاني هنا أو تبدأ محادثة جديدة.','This chat was closed. Write again or start a new one.')} <button className="text-button" onClick={fresh}>{say('محادثة جديدة','New chat')}</button></p>}
        {error&&<p className="hc-error" role="alert">{error}</p>}
        <form className="hc-compose" onSubmit={send}><textarea aria-label={say('رسالتك','Your message')} placeholder={say('اكتب رسالتك…','Write a message…')} value={draft} maxLength={2000} rows={1} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void send(e)}}}/><button className="button primary" disabled={busy||!draft.trim()} aria-label={say('إرسال','Send')}><Send size={17}/></button></form>
      </>}
    </section>}
  </div>
}
