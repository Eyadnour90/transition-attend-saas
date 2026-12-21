'use client';
// In-app support chat for company users (owner, HR, managers, employees). A floating window over any
// screen, built on the same tickets as the Support page (support.send), so the Hodoory team sees it there.
import{useEffect,useMemo,useRef,useState}from'react';
import{ArrowRight,Headphones,LoaderCircle,MessageSquarePlus,Send,X}from'lucide-react';
import type{Lang,Ticket}from'../lib/types';

const seenKey=(id:string)=>'hodoory-chat-seen-'+id;
const seenAt=(id:string)=>{try{return localStorage.getItem(seenKey(id))||''}catch{return''}};
const markSeen=(t:Ticket)=>{const last=t.messages[t.messages.length-1];if(last)try{localStorage.setItem(seenKey(t.id),last.at)}catch{}};
/** Replies from the support team this user has not opened yet. */
export function unreadReplies(tickets:Ticket[]){return tickets.reduce((n,t)=>{const s=seenAt(t.id);return n+t.messages.filter(m=>m.author==='support'&&(!s||m.at>s)).length},0)}

type Props={lang:Lang;tickets:Ticket[];busy:boolean;onClose:()=>void;openPage:()=>void;reload:()=>Promise<void>;send:(body:string,ticketId?:string)=>Promise<void>};
export default function CompanyChat({lang,tickets,busy,onClose,openPage,reload,send}:Props){
  const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
  const sorted=useMemo(()=>[...tickets].sort((a,b)=>(b.messages[b.messages.length-1]?.at||'').localeCompare(a.messages[a.messages.length-1]?.at||'')),[tickets]);
  const[current,setCurrent]=useState<string|'new'|''>(()=>sorted.length?sorted[0].id:'new'),[draft,setDraft]=useState(''),[error,setError]=useState(''),[sending,setSending]=useState(false),[list,setList]=useState(false);
  const ticket=current==='__latest'?sorted[0]:sorted.find(t=>t.id===current),box=useRef<HTMLDivElement>(null);
  // Keep the conversation fresh while the window is open (a cheap "unchanged" check most of the time).
  useEffect(()=>{const timer=setInterval(()=>{if(document.visibilityState==='visible')void reload().catch(()=>{})},5000);return()=>clearInterval(timer)},[]);
  useEffect(()=>{if(ticket)markSeen(ticket);box.current?.scrollTo({top:box.current.scrollHeight})},[ticket?.id,ticket?.messages.length]);
  useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};addEventListener('keydown',esc);return()=>removeEventListener('keydown',esc)},[onClose]);
  async function submit(e:React.FormEvent){
    e.preventDefault();const body=draft.trim();if(!body||sending||busy)return;setSending(true);setError('');
    try{await send(body,ticket?.id);setDraft('');if(!ticket)setCurrent('__latest')}
    catch(err){setError((err as Error).message||say('تعذر الإرسال.','Could not send.'))}finally{setSending(false)}
  }
  const time=(at:string)=>new Date(at).toLocaleString(ar?'ar-EG':'en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const lastOf=(t:Ticket)=>t.messages[t.messages.length-1];
  const showList=list||(!ticket&&current!=='new');
  return<div className="hc hc-app" dir={ar?'rtl':'ltr'}><section className="hc-panel" role="dialog" aria-label={say('الدعم الفني','Support')}>
    <header className="hc-head">{!showList&&sorted.length>0?<button className="hc-x" onClick={()=>setList(true)} aria-label={say('كل المحادثات','All conversations')}><ArrowRight size={18} className="hc-back"/></button>:<span className="hc-avatar"><Headphones size={18}/></span>}
      <div><strong>{showList?say('محادثاتك مع الدعم','Your support chats'):ticket?.subject||say('محادثة جديدة','New conversation')}</strong><small>{say('فريق حضوري بيرد عليك هنا','The Hodoory team replies here')}</small></div>
      <button className="hc-x" onClick={onClose} aria-label={say('إغلاق','Close')}><X size={18}/></button></header>
    {showList?<div className="hc-threads">
      <button className="hc-thread new" onClick={()=>{setCurrent('new');setList(false)}}><MessageSquarePlus size={18}/>{say('محادثة جديدة','New conversation')}</button>
      {sorted.map(t=>{const s=seenAt(t.id),n=t.messages.filter(m=>m.author==='support'&&(!s||m.at>s)).length;return<button key={t.id} className="hc-thread" onClick={()=>{setCurrent(t.id);setList(false)}}><span><b>{t.subject}</b><small>{lastOf(t)?.body.slice(0,60)}</small></span>{n>0&&<i>{n}</i>}<time>{lastOf(t)?time(lastOf(t).at):''}</time></button>})}
      <button className="text-button hc-page" onClick={openPage}>{say('افتح صفحة الدعم كاملة','Open the full support page')}</button>
    </div>:<>
      <div className="hc-list" ref={box} aria-live="polite">
        {!ticket&&<article className="hc-msg theirs"><b>{say('فريق حضوري','Hodoory team')}</b><p>{say('أهلًا بيك! اكتب سؤالك أو المشكلة اللي قابلتك، وهنرد عليك هنا في أسرع وقت.','Hi! Write your question or the issue you faced, and we will reply here shortly.')}</p></article>}
        {ticket?.messages.map(m=><article key={m.id} className={'hc-msg '+(m.author==='support'?'theirs':'mine')}>{m.author==='support'&&<b>{m.name||say('فريق حضوري','Hodoory team')}</b>}<p>{m.body}</p>{m.attachmentPath&&<small>{say('📎 صورة مرفقة (افتحها من صفحة الدعم)','📎 Image attached (open the support page)')}</small>}<time>{time(m.at)}</time></article>)}
      </div>
      {ticket?.status==='resolved'&&<p className="hc-closed">{say('المحادثة دي اتقفلت. لو كتبت تاني هتتفتح من جديد.','This chat was resolved. Writing again reopens it.')}</p>}
      {error&&<p className="hc-error" role="alert">{error}</p>}
      <form className="hc-compose" onSubmit={submit}><textarea aria-label={say('رسالتك','Your message')} placeholder={say('اكتب رسالتك…','Write a message…')} value={draft} maxLength={4000} rows={1} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void submit(e)}}}/><button className="button primary" disabled={sending||busy||!draft.trim()} aria-label={say('إرسال','Send')}>{sending?<LoaderCircle className="spin" size={17}/>:<Send size={17}/>}</button></form>
    </>}
  </section></div>
}
