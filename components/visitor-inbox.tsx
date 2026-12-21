'use client';
// Platform owner's inbox for visitor support chats (until support.hodoory.com exists).
import{useEffect,useRef,useState}from'react';
import{LoaderCircle,Mail,MessageCircle,Phone,Send}from'lucide-react';
import{getClient}from'../lib/client';
import type{Lang}from'../lib/types';

type Row={id:string;name:string;status:string;unread:number;lastAt:string;lastFrom:string;last:string|null};
type Msg={id:number;from:'visitor'|'staff'|'bot';author?:string|null;body:string;at:string};
type Visit={channel?:string;landing?:string;device?:string;os?:string;browser?:string;country?:string;utm?:Record<string,string>;visits?:number}|null;
type Thread={id:string;name:string;email?:string;phone?:string;lang:string;page?:string;status:string;createdAt:string;visit:Visit};

const CHANNELS:Record<string,[string,string]>={facebook_ads:['إعلان فيسبوك','Facebook ad'],instagram_ads:['إعلان إنستجرام','Instagram ad'],tiktok_ads:['إعلان تيك توك','TikTok ad'],snapchat_ads:['إعلان سناب','Snapchat ad'],google_ads:['إعلان جوجل','Google ad'],campaign:['حملة (UTM)','Campaign (UTM)'],google_search:['بحث جوجل','Google search'],search:['محرك بحث','Search engine'],facebook:['فيسبوك','Facebook'],instagram:['إنستجرام','Instagram'],tiktok:['تيك توك','TikTok'],snapchat:['سناب','Snapchat'],youtube:['يوتيوب','YouTube'],linkedin:['لينكدإن','LinkedIn'],x:['إكس','X'],whatsapp:['واتساب','WhatsApp'],hodoory:['موقع حضوري','Hodoory site'],referral:['موقع تاني','Another site'],facebook_link:['لينك جوه فيسبوك','Link inside Facebook'],instagram_link:['لينك جوه إنستجرام','Link inside Instagram'],tiktok_link:['لينك جوه تيك توك','Link inside TikTok'],snapchat_link:['لينك جوه سناب','Link inside Snapchat'],returning:['زائر راجع','Returning visitor'],link:['لينك اتبعت أو كتب الرابط','Shared link or typed']};
export const channelLabel=(c:string|undefined,ar:boolean)=>c?(CHANNELS[c]?.[ar?0:1]||c):'';

export default function VisitorInbox({lang,initial}:{lang:Lang;initial?:string}){
  const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
  const[rows,setRows]=useState<Row[]>([]),[sel,setSel]=useState(initial||''),[thread,setThread]=useState<Thread|null>(null),[msgs,setMsgs]=useState<Msg[]>([]);
  const[filter,setFilter]=useState<'open'|'unread'|'closed'|'all'>('open'),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loaded,setLoaded]=useState(false);
  const box=useRef<HTMLDivElement>(null);
  const call=async(action:string,body:Record<string,unknown>={})=>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error:e}=await c.rpc('hodoory_visitor_chats',{p_action:action,p_body:body});if(e)throw e;return data};
  const loadInbox=async()=>{try{const d=await call('inbox');setRows(d.threads||[]);setLoaded(true)}catch{setError(say('تعذر تحميل المحادثات.','Could not load chats.'))}};
  const loadThread=async(id:string)=>{try{const d=await call('thread',{id});setThread(d.thread);setMsgs(d.messages||[])}catch{setError(say('تعذر فتح المحادثة.','Could not open the chat.'))}};
  useEffect(()=>{void loadInbox();const t=setInterval(()=>{if(document.visibilityState==='visible')void loadInbox()},6000);return()=>clearInterval(t)},[]);
  useEffect(()=>{if(!sel)return;void loadThread(sel);const t=setInterval(()=>{if(document.visibilityState==='visible')void loadThread(sel)},4000);return()=>clearInterval(t)},[sel]);
  useEffect(()=>{box.current?.scrollTo({top:box.current.scrollHeight})},[msgs.length,sel]);
  async function act(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);setError('');try{await fn();await Promise.all([loadInbox(),sel?loadThread(sel):null])}catch{setError(say('تعذر التنفيذ. حاول تاني.','Action failed. Try again.'))}finally{setBusy(false)}}
  const shown=rows.filter(r=>filter==='all'||(filter==='unread'?r.unread>0:r.status===filter));
  const when=(at:string)=>new Date(at).toLocaleString(ar?'ar-EG':'en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const wa=thread?.phone?thread.phone.replace(/^\+?0(?=1)/,'20').replace(/^\+/,''):'';
  return<section className="vi" dir={ar?'rtl':'ltr'}>
    <aside className="vi-list">
      <div className="vi-filters">{(['open','unread','closed','all']as const).map(f=><button key={f} className={filter===f?'selected':''} onClick={()=>setFilter(f)}>{({open:say('مفتوحة','Open'),unread:say('جديدة','Unread'),closed:say('مقفولة','Closed'),all:say('الكل','All')})[f]}</button>)}</div>
      {shown.map(r=><button key={r.id} className={'vi-row '+(sel===r.id?'selected':'')} onClick={()=>setSel(r.id)}><span><b>{r.name}</b><small>{r.lastFrom==='staff'?say('إنت: ','You: '):''}{r.last}</small></span><span className="vi-meta"><time>{when(r.lastAt)}</time>{r.unread>0&&<i>{r.unread}</i>}</span></button>)}
      {loaded&&!shown.length&&<p className="owner-empty">{say('مفيش محادثات هنا.','No chats here.')}</p>}
      {!loaded&&<p className="owner-empty"><LoaderCircle className="spin" size={18}/></p>}
    </aside>
    <div className="vi-chat">{!thread||thread.id!==sel?<div className="vi-empty"><MessageCircle size={34}/><p>{say('اختار محادثة من القايمة.','Pick a chat from the list.')}</p></div>:<>
      <header className="vi-head"><div><h2>{thread.name}</h2><p>{thread.email&&<a href={'mailto:'+thread.email} dir="ltr"><Mail size={14}/>{thread.email}</a>}{thread.phone&&<a href={'tel:'+thread.phone} dir="ltr"><Phone size={14}/>{thread.phone}</a>}{wa&&<a href={'https://wa.me/'+wa} target="_blank" rel="noreferrer">WhatsApp</a>}</p>
        <small>{thread.visit?.channel&&<>{say('جاي من: ','Came from: ')}<b>{channelLabel(thread.visit.channel,ar)}</b>{thread.visit.utm?.campaign&&<> · {thread.visit.utm.campaign}</>} · </>}{thread.visit?.device&&<>{thread.visit.device} · {thread.visit.browser} · </>}{thread.visit?.visits?say(`${thread.visit.visits} زيارة`,`${thread.visit.visits} visits`):''} {say('· بدأت ','· started ')}{when(thread.createdAt)}</small></div>
        <button className="button small" disabled={busy} onClick={()=>void act(()=>call(thread.status==='closed'?'open':'close',{id:thread.id}))}>{thread.status==='closed'?say('إعادة فتح','Reopen'):say('إنهاء المحادثة','Close chat')}</button></header>
      <div className="hc-list vi-msgs" ref={box}>{msgs.map(m=><article key={m.id} className={'hc-msg '+(m.from==='visitor'?'theirs':'mine')+(m.from==='bot'?' bot':'')}>{m.from==='visitor'?<b>{thread.name}</b>:m.from==='bot'&&<b>{say('رد تلقائي','Auto reply')}</b>}<p>{m.body}</p><time>{when(m.at)}</time></article>)}</div>
      {error&&<p className="hc-error" role="alert">{error}</p>}
      <form className="hc-compose" onSubmit={e=>{e.preventDefault();const body=draft.trim();if(!body)return;void act(async()=>{await call('reply',{id:thread.id,body});setDraft('')})}}><textarea aria-label={say('ردك','Your reply')} placeholder={thread.lang==='en'?'Reply in English…':say('اكتب ردك…','Write a reply…')} value={draft} maxLength={2000} rows={2} onChange={e=>setDraft(e.target.value)}/><button className="button primary" disabled={busy||!draft.trim()} aria-label={say('إرسال','Send')}><Send size={17}/></button></form>
    </>}</div>
  </section>
}
