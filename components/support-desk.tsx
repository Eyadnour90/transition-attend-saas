'use client';
// support.hodoory.com: one inbox for visitor chats and company tickets, with customer context, internal notes,
// assignment, canned replies, team management, browser-error feed, sound/badge/push alerts and a PWA.
import{useCallback,useEffect,useMemo,useRef,useState}from'react';
import{AlertTriangle,ArrowRight,Bell,BellOff,Building2,Check,CheckCheck,ChevronDown,Clock,Download,Globe,Image as ImageIcon,Inbox,LoaderCircle,LogOut,Mail,MessageSquare,
  MessagesSquare,Phone,Sparkles,RotateCcw,Search,Send,Siren,StickyNote,Trash2,User,UserPlus,Users,Volume2,VolumeX,X,Zap,Bot}from'lucide-react';
import{deskClient,deskCall,deskError,CHANNELS,ROLES,EVENTS,VIEWS,waNumber,fillSnippet,ago,waitLevel,
  type Item,type Stats,type Agent,type Thread,type Snippet,type TeamMember,type ClientError,type Kind}from'../lib/desk';
import{RunnerMark}from'./brand';
import NewPassword from'./new-password';
import{useInstall}from'./app-actions';
import PasswordField from'./password-field';

type Me={role:'owner'|'agent';id:string;name:string;email:string};
type Page='inbox'|'snippets'|'team'|'errors'|'alerts'|'ask';
type OpsAlert={key:string;severity:'info'|'warn'|'critical';title:string;body:string;hits:number;firstAt:string;lastAt:string;sentAt:string|null;new:boolean};
type Filter='mine'|'unassigned'|'waiting'|'open'|'closed'|'all';

export default function SupportDesk(){
  const[link]=useState(()=>{if(typeof window==='undefined')return'';const h=new URLSearchParams(location.hash.slice(1));return h.get('type')||''});
  const[stage,setStage]=useState<'loading'|'login'|'password'|'denied'|'ready'>('loading'),[me,setMe]=useState<Me|null>(null);
  const check=useCallback(async()=>{
    const c=deskClient();if(!c){setStage('login');return}
    const{data}=await c.auth.getSession();if(!data.session){setStage('login');return}
    if(link==='invite'||link==='recovery'){setStage('password');return}
    try{setMe(await deskCall<Me>('whoami'));setStage('ready')}catch(e){setStage(/FORBIDDEN/.test(String((e as Error).message))?'denied':'login')}
  },[link]);
  useEffect(()=>{void check();const sub=deskClient()?.auth.onAuthStateChange(ev=>{if(ev==='PASSWORD_RECOVERY')setStage('password');if(ev==='SIGNED_OUT')setStage('login')});return()=>sub?.data.subscription.unsubscribe()},[check]);
  useEffect(()=>{if('serviceWorker'in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{})},[]);
  if(stage==='loading')return<div className="dk-splash"><RunnerMark/><LoaderCircle className="spin" size={22}/></div>;
  if(stage==='login')return<Login onDone={check}/>;
  if(stage==='password')return<SetPassword invite={link==='invite'} onDone={()=>{history.replaceState(null,'',location.pathname+location.search);location.reload()}}/>;
  if(stage==='denied')return<Gate title="الحساب ده مش من فريق الدعم" text="اطلب من صاحب المنصة يضيفك لفريق الدعم، أو ادخل بحساب تاني." action={<button className="button primary" onClick={async()=>{await deskClient()?.auth.signOut();setStage('login')}}><LogOut size={16}/>تسجيل الخروج</button>}/>;
  return<Desk me={me!} setMe={setMe}/>;
}

function Gate({title,text,action}:{title:string;text:string;action?:React.ReactNode}){return<main className="dk-gate" dir="rtl"><div className="dk-card"><span className="dk-mark"><RunnerMark/></span><h1>{title}</h1><p>{text}</p>{action}</div></main>}

function Login({onDone}:{onDone:()=>void}){
  const[busy,setBusy]=useState(false),[error,setError]=useState(''),[msg,setMsg]=useState(''),[reset,setReset]=useState(false);
  async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const d=new FormData(e.currentTarget),email=String(d.get('email')||'').trim(),c=deskClient();if(!c)return;setBusy(true);setError('');setMsg('');
    try{if(reset){const{error:er}=await c.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/desk/'});if(er)throw er;setMsg('لو الإيميل ده مسجّل، هيوصلك رابط تغيير كلمة المرور.');return}
      const{error:er}=await c.auth.signInWithPassword({email,password:String(d.get('password')||'')});if(er)throw er;onDone()}catch(err){setError(deskError(err))}finally{setBusy(false)}}
  return<main className="dk-gate" dir="rtl"><form className="dk-card" onSubmit={submit}>
    <span className="dk-mark"><RunnerMark/></span><h1>لوحة دعم حضوري</h1><p>{reset?'اكتب إيميلك وهنبعتلك رابط تغيير كلمة المرور.':'سجّل دخول بحساب فريق الدعم.'}</p>
    <div className="entry-field"><label htmlFor="dk-email">البريد الإلكتروني</label><input id="dk-email" name="email" type="email" required autoComplete="username" dir="ltr"/></div>
    {!reset&&<PasswordField name="password" label="كلمة المرور" lang="ar" extra={{autoComplete:'current-password'}}/>}
    {error&&<p className="form-error" role="alert">{error}</p>}{msg&&<p className="entry-message" role="status">{msg}</p>}
    <button className="button primary" disabled={busy}>{busy&&<LoaderCircle className="spin" size={16}/>}{reset?'إرسال الرابط':'دخول'}</button>
    <button type="button" className="text-button" onClick={()=>{setReset(!reset);setError('');setMsg('')}}>{reset?'رجوع لتسجيل الدخول':'نسيت كلمة المرور؟'}</button>
    <InstallButton label/>
  </form></main>
}

function SetPassword({invite,onDone}:{invite:boolean;onDone:()=>void}){
  const[ok,setOk]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const valid=useCallback((v:boolean)=>setOk(v),[]);
  async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(!ok)return;const c=deskClient();if(!c)return;setBusy(true);setError('');
    try{const{error:er}=await c.auth.updateUser({password:String(new FormData(e.currentTarget).get('password'))});if(er)throw er;onDone()}catch(err){setError(deskError(err))}finally{setBusy(false)}}
  return<main className="dk-gate" dir="rtl"><form className="dk-card" onSubmit={submit}><span className="dk-mark"><RunnerMark/></span>
    <h1>{invite?'أهلًا بيك في فريق دعم حضوري':'كلمة مرور جديدة'}</h1><p>{invite?'اختار كلمة مرور لحسابك عشان تدخل اللوحة.':'اكتب كلمة المرور الجديدة.'}</p>
    <NewPassword lang="ar" variant="entry" onValid={valid}/>{error&&<p className="form-error" role="alert">{error}</p>}
    <button className="button primary" disabled={!ok||busy}>{busy&&<LoaderCircle className="spin" size={16}/>}حفظ والدخول</button></form></main>
}

// ---------- the desk ----------
function beep(){try{const A=(window.AudioContext||(window as unknown as{webkitAudioContext:typeof AudioContext}).webkitAudioContext);const a=new A(),o=a.createOscillator(),g=a.createGain();o.type='sine';o.frequency.setValueAtTime(880,a.currentTime);o.frequency.setValueAtTime(1320,a.currentTime+.12);g.gain.setValueAtTime(.0001,a.currentTime);g.gain.exponentialRampToValueAtTime(.25,a.currentTime+.02);g.gain.exponentialRampToValueAtTime(.0001,a.currentTime+.35);o.connect(g).connect(a.destination);o.start();o.stop(a.currentTime+.4);setTimeout(()=>void a.close(),600)}catch{}}
const pref=(k:string,d='1')=>{try{return localStorage.getItem('hodoory-desk-'+k)??d}catch{return d}};
const setPref=(k:string,v:string)=>{try{localStorage.setItem('hodoory-desk-'+k,v)}catch{}};

function Desk({me,setMe}:{me:Me;setMe:(m:Me)=>void}){
  const[page,setPage]=useState<Page>(()=>typeof window!=='undefined'&&new URLSearchParams(location.search).get('alerts')&&me.role==='owner'?'alerts':'inbox'),[opsOpen,setOpsOpen]=useState(0),[items,setItems]=useState<Item[]>([]),[stats,setStats]=useState<Stats|null>(null),[agents,setAgents]=useState<Agent[]>([]);
  const[filter,setFilter]=useState<Filter>(()=>pref('filter','open')as Filter),[kind,setKind]=useState<'all'|Kind>('all'),[q,setQ]=useState(''),[loaded,setLoaded]=useState(false),[offline,setOffline]=useState(false);
  const[sel,setSel]=useState<{kind:Kind;id:string}|null>(()=>{if(typeof window==='undefined')return null;const p=new URLSearchParams(location.search);const c=p.get('chat'),t=p.get('ticket');return c?{kind:'c',id:c}:t?{kind:'t',id:t}:null});
  const[sound,setSound]=useState(()=>pref('sound')==='1'),[now,setNow]=useState(()=>Date.now()),[snippets,setSnippets]=useState<Snippet[]>([]),[showCtx,setShowCtx]=useState(false);
  const seen=useRef<Map<string,string>>(new Map()),first=useRef(true),search=useRef<HTMLInputElement>(null);
  const key=(i:{kind:Kind;id:string})=>i.kind+':'+i.id;

  const load=useCallback(async()=>{
    try{const d=await deskCall<{items:Item[];stats:Stats;agents:Agent[]}>('inbox');setOffline(false);
      // New customer messages: sound + desktop notification (not for the open conversation while visible).
      const fresh=d.items.filter(i=>i.lastFrom==='visitor'&&seen.current.get(key(i))!==i.lastAt&&!(sel&&key(sel)===key(i)&&document.visibilityState==='visible'));
      if(!first.current&&fresh.length){if(pref('sound')==='1')beep();
        if(document.visibilityState!=='visible'&&'Notification'in window&&Notification.permission==='granted')fresh.slice(0,3).forEach(i=>{try{new Notification(i.title,{body:i.last||'',tag:key(i),icon:'/icon-192.png'})}catch{}})}
      d.items.forEach(i=>seen.current.set(key(i),i.lastAt));first.current=false;setItems(d.items);setStats(d.stats);setAgents(d.agents);setLoaded(true);
    }catch{setOffline(true)}
  },[sel]);
  useEffect(()=>{void load();const t=setInterval(()=>{if(document.visibilityState==='visible'||Date.now()%30000<5000)void load()},5000);const v=()=>{if(document.visibilityState==='visible')void load()};document.addEventListener('visibilitychange',v);return()=>{clearInterval(t);document.removeEventListener('visibilitychange',v)}},[load]);
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(t)},[]);
  // Problem alerts count (owner): every 30 seconds.
  useEffect(()=>{if(me.role!=='owner')return;const read=()=>{void deskClient()?.rpc('hodoory_ops',{p_action:'list',p_body:{}}).then(({data})=>{if(data)setOpsOpen(Number(data.open)||0)})};read();const t=setInterval(()=>{if(document.visibilityState==='visible')read()},30000);return()=>clearInterval(t)},[me.role,page]);
  useEffect(()=>{void deskCall<{snippets:Snippet[]}>('snippets').then(d=>setSnippets(d.snippets)).catch(()=>{})},[]);
  const unread=items.filter(i=>i.unread>0).length;
  useEffect(()=>{document.title=(unread?`(${unread}) `:'')+'دعم حضوري';const n=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};if(unread)void n.setAppBadge?.(unread).catch(()=>{});else void n.clearAppBadge?.().catch(()=>{})},[unread]);

  const shown=useMemo(()=>{const s=q.trim().toLowerCase();return items.filter(i=>(kind==='all'||i.kind===kind)&&(
    filter==='all'?true:filter==='closed'?i.status==='closed':i.status==='open'&&(filter==='open'||(filter==='mine'?i.assignee===me.id:filter==='unassigned'?!i.assignee:i.lastFrom==='visitor')))
    &&(!s||[i.title,i.sub,i.last,i.email,i.phone,i.author,i.assigneeName].some(v=>(v||'').toLowerCase().includes(s))))},[items,filter,kind,q,me.id]);
  const counts=useMemo(()=>({mine:items.filter(i=>i.status==='open'&&i.assignee===me.id).length,unassigned:items.filter(i=>i.status==='open'&&!i.assignee).length,waiting:items.filter(i=>i.status==='open'&&i.lastFrom==='visitor').length,open:items.filter(i=>i.status==='open').length}),[items,me.id]);

  // Keyboard: / search, j/k next/previous, Esc back.
  useEffect(()=>{const h=(e:KeyboardEvent)=>{const t=e.target as HTMLElement;if(t&&['INPUT','TEXTAREA','SELECT'].includes(t.tagName)){if(e.key==='Escape')t.blur();return}
    if(e.key==='/'){e.preventDefault();search.current?.focus()}else if(e.key==='j'||e.key==='k'){const i=shown.findIndex(x=>sel&&key(x)===key(sel)),n=shown[Math.min(shown.length-1,Math.max(0,i+(e.key==='j'?1:-1)))];if(n)setSel({kind:n.kind,id:n.id})}else if(e.key==='Escape')setSel(null)};
    addEventListener('keydown',h);return()=>removeEventListener('keydown',h)},[shown,sel]);
  const open=(i:{kind:Kind;id:string})=>{setSel(i);setShowCtx(false);const u=new URL(location.href);u.searchParams.delete('chat');u.searchParams.delete('ticket');history.replaceState(null,'',u.pathname+u.search)};
  const selItem=sel?items.find(i=>key(i)===key(sel)):undefined;

  return<div className={'dk'+(sel?' dk-has-thread':'')} dir="rtl">
    <header className="dk-top"><span className="dk-brand"><RunnerMark/><b>دعم حضوري</b></span>
      {stats&&<div className="dk-stats">
        <span className="kpi-go"role="button"tabIndex={0}onClick={()=>setFilter('open')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('open')}}} title="المحادثات المفتوحة"><MessagesSquare size={15}/>{stats.open}<small>مفتوحة</small></span>
        <span className={(stats.waiting?'warn ':'')+'kpi-go'}role="button"tabIndex={0}onClick={()=>setFilter('waiting')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('waiting')}}} title="مستنية رد"><Clock size={15}/>{stats.waiting}<small>مستنية رد</small></span>
        <span title="جديدة النهارده"><Zap size={15}/>{stats.today}<small>النهارده</small></span>
        <span title="متوسط أول رد آخر 7 أيام"><CheckCheck size={15}/>{stats.firstResponseMin==null?'—':stats.firstResponseMin+' د'}<small>أول رد</small></span>
      </div>}
      <div className="dk-top-actions">{offline&&<span className="dk-offline" role="status">مفيش اتصال</span>}
        <button className="dk-icon" onClick={()=>{const v=!sound;setSound(v);setPref('sound',v?'1':'0');if(v)beep()}} aria-label={sound?'إيقاف الصوت':'تشغيل الصوت'} title={sound?'إيقاف الصوت':'تشغيل الصوت'}>{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}</button>
        {me.role==='owner'&&<AutoReply/>}<PushButton/><InstallButton label/>
        <span className="dk-me" title={me.email}><User size={15}/>{me.name}</span>
        <button className="dk-icon" onClick={async()=>{await deskClient()?.auth.signOut();location.reload()}} aria-label="تسجيل الخروج" title="تسجيل الخروج"><LogOut size={18}/></button></div></header>
    <nav className="dk-nav" aria-label="أقسام اللوحة">
      <button className={page==='inbox'?'on':''} onClick={()=>setPage('inbox')}><Inbox size={19}/><span>الصندوق</span>{unread>0&&<i>{unread}</i>}</button>
      <button className={page==='snippets'?'on':''} onClick={()=>setPage('snippets')}><Zap size={19}/><span>الردود الجاهزة</span></button>
      {me.role==='owner'&&<button className={page==='team'?'on':''} onClick={()=>setPage('team')}><Users size={19}/><span>الفريق</span></button>}
      {me.role==='owner'&&<button className={page==='alerts'?'on':''} onClick={()=>setPage('alerts')}><Siren size={19}/><span>التنبيهات</span>{opsOpen>0&&<i>{opsOpen}</i>}</button>}
      {me.role==='owner'&&<button className={page==='errors'?'on':''} onClick={()=>setPage('errors')}><AlertTriangle size={19}/><span>أخطاء المستخدمين</span></button>}
      {me.role==='owner'&&<button className={page==='ask'?'on':''} onClick={()=>setPage('ask')}><Sparkles size={19}/><span>أسئلة اسأل حضوري</span></button>}
    </nav>
    {page==='ask'?<AskLearnPage/>:page==='alerts'?<AlertsPage onCount={setOpsOpen}/>:page==='snippets'?<SnippetsPage snippets={snippets} setSnippets={setSnippets}/>:page==='team'?<TeamPage me={me} setMe={setMe}/>:page==='errors'?<ErrorsPage/>:<>
    <aside className="dk-list">
      <div className="dk-search"><Search size={16}/><input ref={search} value={q} onChange={e=>setQ(e.target.value)} placeholder="دوّر بالاسم أو الشركة أو الرسالة… ( / )" aria-label="بحث"/>{q&&<button onClick={()=>setQ('')} aria-label="مسح"><X size={14}/></button>}</div>
      <div className="dk-filters">{([['open','مفتوحة',counts.open],['waiting','مستنية رد',counts.waiting],['mine','محادثاتي',counts.mine],['unassigned','مش مستلمة',counts.unassigned],['closed','مقفولة',null],['all','الكل',null]]as[Filter,string,number|null][]).map(([f,l,n])=>
        <button key={f} className={filter===f?'on':''} onClick={()=>{setFilter(f);setPref('filter',f)}}>{l}{n!=null&&n>0&&<small>{n}</small>}</button>)}</div>
      <div className="dk-kinds">{([['all','الكل'],['c','زوار'],['t','عملاء']]as['all'|Kind,string][]).map(([k,l])=><button key={k} className={kind===k?'on':''} onClick={()=>setKind(k)}>{l}</button>)}</div>
      <div className="dk-rows">{shown.map(i=><button key={key(i)} className={'dk-row'+(sel&&key(sel)===key(i)?' on':'')+(i.unread?' unread':'')} onClick={()=>open(i)}>
        <span className={'dk-avatar '+i.kind}>{i.kind==='t'?<Building2 size={16}/>:<Globe size={16}/>}</span>
        <span className="dk-row-main"><span className="dk-row-top"><b>{i.title}</b><time>{ago(i.lastAt,now)}</time></span>
          <span className="dk-row-sub">{i.kind==='t'?i.sub:(i.sub||'زائر')}</span>
          <span className="dk-row-last">{i.lastFrom==='staff'&&<Check size={12}/>}{i.last}</span>
          <span className="dk-row-tags">{i.status==='open'&&i.lastFrom==='visitor'&&i.waitingSince&&<em className={'dk-wait '+waitLevel(i.waitingSince,now)}><Clock size={11}/>{ago(i.waitingSince,now)}</em>}
            {i.status==='closed'&&<em className="dk-tag">مقفولة</em>}{i.plan&&<em className="dk-tag">{i.plan==='premium'?'احترافية':'قياسية'}</em>}{i.assigneeName&&<em className="dk-tag who">{i.assigneeName}</em>}{i.unread>0&&<i className="dk-count">{i.unread}</i>}</span></span>
      </button>)}
      {loaded&&!shown.length&&<div className="dk-empty"><CheckCheck size={30}/><p>{filter==='waiting'?'مفيش حد مستني رد. شغل عظيم 👏':'مفيش محادثات هنا.'}</p></div>}
      {!loaded&&<div className="dk-empty"><LoaderCircle className="spin" size={22}/></div>}</div>
    </aside>
    <section className="dk-thread">{sel?<ThreadView key={key(sel)} sel={sel} item={selItem} me={me} agents={agents} snippets={snippets} showCtx={showCtx} setShowCtx={setShowCtx} onBack={()=>setSel(null)} onChanged={load}/>
      :<div className="dk-empty big"><MessageSquare size={40}/><h2>اختار محادثة</h2><p>اختصارات: <kbd>/</kbd> بحث · <kbd>j</kbd> <kbd>k</kbd> للتنقل · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> إرسال</p></div>}</section>
    </>}
  </div>
}

function ThreadView({sel,item,me,agents,snippets,showCtx,setShowCtx,onBack,onChanged}:{sel:{kind:Kind;id:string};item?:Item;me:Me;agents:Agent[];snippets:Snippet[];showCtx:boolean;setShowCtx:(v:boolean)=>void;onBack:()=>void;onChanged:()=>Promise<void>}){
  const[th,setTh]=useState<Thread|null>(null),[error,setError]=useState(''),[draft,setDraft]=useState(''),[mode,setMode]=useState<'reply'|'note'>('reply'),[busy,setBusy]=useState(false),[pick,setPick]=useState(false),[pickQ,setPickQ]=useState('');
  const box=useRef<HTMLDivElement>(null),area=useRef<HTMLTextAreaElement>(null),count=useRef(0);
  // Ticket replies written by the assistant are labelled with its name.
  const[mine,setMine]=useState<string[]>([]),msgCount=th?.messages.length||0;
  useEffect(()=>{if(sel.kind==='t'&&msgCount)void deskClient()?.rpc('hodoory_support_mine',{p_ticket:sel.id}).then(({data})=>{if(Array.isArray(data))setMine(data)})},[sel,msgCount]);
  const load=useCallback(async()=>{try{setTh(await deskCall<Thread>('thread',sel));setError('')}catch(e){setError(deskError(e))}},[sel]);
  useEffect(()=>{void load();const t=setInterval(()=>{if(document.visibilityState==='visible')void load()},3000);return()=>clearInterval(t)},[load]);
  const timeline=useMemo(()=>th?[...th.messages,...th.notes].sort((a,b)=>a.at.localeCompare(b.at)):[],[th]);
  useEffect(()=>{if(timeline.length!==count.current){count.current=timeline.length;box.current?.scrollTo({top:box.current.scrollHeight})}},[timeline.length]);
  useEffect(()=>{try{const d=sessionStorage.getItem('hodoory-desk-draft-'+sel.kind+sel.id);if(d)setDraft(d)}catch{}},[sel]);
  useEffect(()=>{try{if(draft)sessionStorage.setItem('hodoory-desk-draft-'+sel.kind+sel.id,draft);else sessionStorage.removeItem('hodoory-desk-draft-'+sel.kind+sel.id)}catch{}},[draft,sel]);
  const name=th?.contact.name||item?.author||item?.title||'',company=th?.company?.name||th?.customer?.company||'';
  async function act(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);setError('');try{await fn();await Promise.all([load(),onChanged()])}catch(e){setError(deskError(e))}finally{setBusy(false)}}
  const send=(close=false)=>{const body=draft.trim();if(!body)return;void act(async()=>{await deskCall(mode==='note'?'note':'reply',{...sel,body,close});setDraft('');if(mode==='note')setMode('reply')})};
  const insert=(s:Snippet)=>{const text=fillSnippet(s.body,{name,company});setDraft(d=>d.replace(/(^|\s)\/[^\s]*$/,'$1').trimEnd()+(d.trim()&&!/\/[^\s]*$/.test(d)?'\n':'')+text);setPick(false);setPickQ('');area.current?.focus()};
  const picks=snippets.filter(s=>!pickQ||(s.title+s.body).includes(pickQ));
  const status=th?.contact.status||item?.status,assignee=th?.contact.assignee??item?.assignee??null;
  const when=(at:string)=>new Date(at).toLocaleString('ar-EG',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const day=(at:string)=>new Date(at).toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'});
  return<div className="dk-thread-in">
    <div className="dk-convo">
      <header className="dk-thead"><button className="dk-icon dk-back" onClick={onBack} aria-label="رجوع"><ArrowRight size={19}/></button>
        <div className="dk-thead-main"><h2>{sel.kind==='t'?(th?.subject||item?.sub):name}</h2><p>{sel.kind==='t'?<><Building2 size={13}/>{company}{th?.contact.name&&<> · {th.contact.name}{th.contact.role&&<> ({ROLES[th.contact.role]||th.contact.role})</>}</>}</>:<><Globe size={13}/>زائر{th?.customer&&<b className="dk-known"> · عميل: {th.customer.company}</b>}</>}</p></div>
        <div className="dk-thead-actions">
          <label className="dk-assign"><User size={14}/><select value={assignee||''} disabled={busy} onChange={e=>void act(()=>deskCall('assign',{...sel,to:e.target.value||null}))} aria-label="مستلم المحادثة">
            <option value="">مش مستلمة</option>{agents.map(a=><option key={a.id} value={a.id}>{a.id===me.id?'أنا ('+a.name+')':a.name}</option>)}</select><ChevronDown size={13}/></label>
          {!assignee&&<button className="button small" disabled={busy} onClick={()=>void act(()=>deskCall('assign',{...sel,to:'me'}))}>استلام</button>}
          {status==='open'?<button className="button small" disabled={busy} onClick={()=>void act(()=>deskCall('status',{...sel,open:false}))}><Check size={14}/>إنهاء</button>
            :<button className="button small" disabled={busy} onClick={()=>void act(()=>deskCall('status',{...sel,open:true}))}><RotateCcw size={14}/>إعادة فتح</button>}
          <button className="dk-icon dk-ctx-toggle" onClick={()=>setShowCtx(!showCtx)} aria-label="بيانات العميل"><User size={18}/></button></div></header>
      <div className="dk-msgs" ref={box} aria-live="polite">{!th&&!error&&<div className="dk-empty"><LoaderCircle className="spin" size={22}/></div>}
        {timeline.map((m,i)=><div key={m.id}>{(i===0||day(timeline[i-1].at)!==day(m.at))&&<div className="dk-day"><span>{day(m.at)}</span></div>}
          <article className={'dk-msg '+m.from}><b>{m.from==='note'?<><StickyNote size={12}/>ملاحظة داخلية · {m.name}</>:m.from==='bot'?'رد تلقائي':mine.includes(m.id)?'مساعد حضوري':m.name}</b><p>{m.body}</p>
            {m.image&&<ImageButton path={m.image}/>}<time>{when(m.at)}</time></article></div>)}</div>
      {error&&<p className="dk-error" role="alert">{error}</p>}
      <div className={'dk-compose'+(mode==='note'?' note':'')}>
        <div className="dk-tabs"><button className={mode==='reply'?'on':''} onClick={()=>setMode('reply')}><Send size={13}/>رد على {sel.kind==='t'?'العميل':'الزائر'}</button><button className={mode==='note'?'on':''} onClick={()=>setMode('note')}><StickyNote size={13}/>ملاحظة داخلية</button>
          <button className="dk-snip-btn" onClick={()=>setPick(!pick)} aria-expanded={pick}><Zap size={13}/>رد جاهز</button></div>
        {pick&&<div className="dk-picker" role="listbox"><input autoFocus value={pickQ} onChange={e=>setPickQ(e.target.value)} placeholder="دوّر في الردود الجاهزة…" aria-label="بحث في الردود"/>{picks.map(s=><button key={s.id} role="option" aria-selected="false" onClick={()=>insert(s)}><b>{s.title}</b><span>{fillSnippet(s.body,{name,company})}</span></button>)}{!picks.length&&<p>مفيش ردود بالكلمة دي.</p>}</div>}
        <textarea ref={area} value={draft} rows={3} maxLength={sel.kind==='t'?4000:2000} placeholder={mode==='note'?'ملاحظة لفريق الدعم بس، العميل مش هيشوفها…':'اكتب ردك… (اكتب / للردود الجاهزة)'} aria-label={mode==='note'?'ملاحظة داخلية':'الرد'}
          onChange={e=>{const v=e.target.value;setDraft(v);const m=v.match(/(?:^|\s)\/([^\s]*)$/);if(m){setPick(true);setPickQ(m[1])}else if(pick&&!v.includes('/'))setPick(false)}}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();send(false)}if(e.key==='Escape')setPick(false)}}/>
        <div className="dk-send">{mode==='reply'&&status==='open'&&<button className="button" disabled={busy||!draft.trim()} onClick={()=>send(true)}><CheckCheck size={15}/>إرسال وإنهاء</button>}
          <button className="button primary" disabled={busy||!draft.trim()} onClick={()=>send(false)}>{busy?<LoaderCircle className="spin" size={15}/>:mode==='note'?<StickyNote size={15}/>:<Send size={15}/>}{mode==='note'?'حفظ الملاحظة':'إرسال'}</button></div>
      </div>
    </div>
    <aside className={'dk-ctx'+(showCtx?' show':'')}><button className="dk-icon dk-ctx-close" onClick={()=>setShowCtx(false)} aria-label="إغلاق"><X size={18}/></button>{th&&<Context sel={sel} th={th} openOther={()=>{}}/>}</aside>
  </div>
}

function ImageButton({path}:{path:string}){const[busy,setBusy]=useState(false);return<button className="dk-image" disabled={busy} onClick={async()=>{setBusy(true);try{const{data,error}=await deskClient()!.functions.invoke('media-url',{body:{bucket:'attend-support',path}});if(error||!data?.url)throw error;window.open(data.url,'_blank','noopener')}catch{alert('الصورة مش متاحة (بتتمسح بعد 72 ساعة).')}finally{setBusy(false)}}}>{busy?<LoaderCircle className="spin" size={14}/>:<ImageIcon size={14}/>}عرض الصورة المرفقة</button>}

function Context({sel,th}:{sel:{kind:Kind;id:string};th:Thread;openOther:(k:Kind,id:string)=>void}){
  const c=th.contact,co=th.company,v=th.visit,wa=waNumber(c.phone||co?.ownerPhone);
  const date=(d?:string|null)=>d?new Date(d).toLocaleDateString('ar-EG',{day:'numeric',month:'short',year:'numeric'}):'—';
  const status=co?(co.billingStatus==='exempt'?'خاصة (بدون دفع)':co.billingStatus==='cancelled'?'ملغية':!co.live?'متوقفة':co.billingStatus==='trial'?'فترة البداية':'شغّالة'):'';
  return<div className="dk-ctx-in">
    <section><h3><User size={15}/>{sel.kind==='t'?'صاحب الرسالة':'الزائر'}</h3><p className="dk-big">{c.name||'—'}</p>
      {c.role&&<p className="dk-muted">{ROLES[c.role]||c.role}</p>}
      <div className="dk-links">{c.email&&<a href={'mailto:'+c.email} dir="ltr"><Mail size={14}/>{c.email}</a>}{c.phone&&<a href={'tel:'+c.phone} dir="ltr"><Phone size={14}/>{c.phone}</a>}
        {wa&&<a className="wa" href={'https://wa.me/'+wa} target="_blank" rel="noreferrer">واتساب</a>}</div>
      {th.customer&&<p className="dk-known-box"><Building2 size={14}/>الزائر ده عميل عندنا: <b>{th.customer.company}</b> ({ROLES[th.customer.role]||th.customer.role})</p>}</section>
    {co&&<section><h3><Building2 size={15}/>الشركة</h3><p className="dk-big">{co.name}</p>
      <dl><dt>الباقة</dt><dd>{co.plan==='premium'?'الاحترافية':'القياسية'}</dd><dt>الاشتراك</dt><dd className={co.live?'':'bad'}>{status}</dd><dt>ينتهي</dt><dd>{co.billingStatus==='exempt'?'—':date(co.expiresAt)}</dd>
        <dt>الموظفين</dt><dd>{co.employees}</dd><dt>الحسابات</dt><dd>{co.members}</dd><dt>الإعداد</dt><dd>{co.setupDone?'خلص':'لسه'}</dd><dt>آخر حضور</dt><dd>{date(co.lastAttendance)}</dd><dt>اشترك</dt><dd>{date(co.createdAt)}</dd>
        <dt>أخطاء 7 أيام</dt><dd className={co.errors7d?'bad':''}>{co.errors7d}</dd></dl>
      {(co.ownerName||co.ownerEmail)&&<><h4>صاحب الشركة</h4><p>{co.ownerName}</p><div className="dk-links">{co.ownerEmail&&<a href={'mailto:'+co.ownerEmail} dir="ltr"><Mail size={14}/>{co.ownerEmail}</a>}{co.ownerPhone&&<a href={'tel:'+co.ownerPhone} dir="ltr"><Phone size={14}/>{co.ownerPhone}</a>}</div></>}
      {co.errors7d>0&&<CompanyErrors tenant={co.id}/>}</section>}
    {v&&<section><h3><Globe size={15}/>الزيارة</h3><dl><dt>جاي من</dt><dd>{CHANNELS[v.channel||'']||v.channel}</dd>{v.utm?.campaign&&<><dt>الحملة</dt><dd>{v.utm.campaign}</dd></>}{v.utm?.content&&<><dt>الإعلان</dt><dd>{v.utm.content}</dd></>}
      <dt>الجهاز</dt><dd>{[v.device,v.os,v.browser].filter(Boolean).join(' · ')}</dd>{v.country&&<><dt>البلد</dt><dd>{v.country}</dd></>}<dt>الزيارات</dt><dd>{v.visits}</dd><dt>أول زيارة</dt><dd>{date(v.startedAt)}</dd></dl>
      {!!v.actions?.length&&<ol className="dk-journey">{v.actions.slice().reverse().map((a,i)=><li key={i}><span>{EVENTS[a.t]||a.t}{a.t==='view'&&a.n?' '+(VIEWS[a.n]||a.n):''}</span><time>{ago(a.at)}</time></li>)}</ol>}</section>}
    {!!th.history.length&&<section><h3><MessagesSquare size={15}/>محادثات تانية ({th.history.length})</h3><ul className="dk-history">{th.history.slice(0,8).map(h=><li key={h.id}><a href={'?'+(h.kind==='c'?'chat=':'ticket=')+h.id}>{h.title}</a><small>{h.status==='open'?'مفتوحة':'مقفولة'} · {ago(h.lastAt)}</small></li>)}</ul></section>}
  </div>
}

function CompanyErrors({tenant}:{tenant:string}){const[rows,setRows]=useState<ClientError[]|null>(null);
  return<div className="dk-errs">{rows===null?<button className="text-button" onClick={async()=>{try{setRows((await deskCall<{errors:ClientError[]}>('errors',{tenant})).errors)}catch{setRows([])}}}>اعرض الأخطاء</button>
    :rows.slice(0,5).map((e,i)=><p key={i}><b>{e.message}</b><small>{e.page} · {e.hits}× · {ago(e.lastAt)}</small></p>)}</div>}

function PushButton(){
  const[state,setState]=useState<'off'|'on'|'busy'|'na'>('off');
  useEffect(()=>{if(!('serviceWorker'in navigator)||!('PushManager'in window)){setState('na');return}void navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(s=>{if(s&&Notification.permission==='granted')setState('on')}).catch(()=>{})},[]);
  if(state==='na')return null;
  return<button className={'dk-icon'+(state==='on'?' on':'')} disabled={state==='busy'} title={state==='on'?'الإشعارات شغّالة':'فعّل إشعارات الموبايل والكمبيوتر'} aria-label="الإشعارات" onClick={async()=>{
    if(state==='on')return;setState('busy');
    try{const perm=await Notification.requestPermission();if(perm!=='granted')throw Error('denied');const c=deskClient()!;const{data:cfg}=await c.functions.invoke('public-config');const key=cfg?.vapidPublicKey||process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;if(!key)throw Error('nokey');
      const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;const bytes=Uint8Array.from(atob(String(key).replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0));
      const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});await deskCall('push_subscribe',sub.toJSON()as Record<string,unknown>);setState('on')}
    catch{setState('off');alert('ماقدرناش نفعّل الإشعارات. اسمح بالإشعارات للموقع من إعدادات المتصفح، وعلى الآيفون ثبّت اللوحة على الشاشة الرئيسية الأول.')}}}>{state==='on'?<Bell size={18}/>:<BellOff size={18}/>}</button>
}
function InstallButton({label}:{label?:boolean}){
  const{installed,start}=useInstall();if(installed)return null;
  return<button className={label?'dk-install':'dk-icon dk-install-icon'} onClick={()=>void start()} title="ثبّت اللوحة كتطبيق" aria-label="ثبّت اللوحة كتطبيق"><Download size={18}/>{label&&<span>ثبّت اللوحة كتطبيق</span>}</button>
}
function SnippetsPage({snippets,setSnippets}:{snippets:Snippet[];setSnippets:(s:Snippet[])=>void}){
  const[edit,setEdit]=useState<Partial<Snippet>|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function save(e:React.FormEvent){e.preventDefault();if(!edit)return;setBusy(true);setError('');try{setSnippets((await deskCall<{snippets:Snippet[]}>('snippet_save',edit as Record<string,unknown>)).snippets);setEdit(null)}catch(err){setError(deskError(err))}finally{setBusy(false)}}
  return<section className="dk-page"><header><h1><Zap size={20}/>الردود الجاهزة</h1><p>استخدمها من الرد بزرار «رد جاهز» أو بكتابة <kbd>/</kbd>. تقدر تكتب <code>{'{name}'}</code> مكان اسم العميل و<code>{'{company}'}</code> مكان اسم الشركة.</p>
    <button className="button primary" onClick={()=>setEdit({title:'',body:''})}>رد جديد</button></header>
    {edit&&<form className="dk-form" onSubmit={save}><label>العنوان<input value={edit.title||''} maxLength={60} required onChange={e=>setEdit({...edit,title:e.target.value})}/></label><label>النص<textarea value={edit.body||''} rows={4} maxLength={2000} required onChange={e=>setEdit({...edit,body:e.target.value})}/></label>
      {error&&<p className="dk-error">{error}</p>}<div className="dk-send"><button type="button" className="button" onClick={()=>setEdit(null)}>إلغاء</button><button className="button primary" disabled={busy}>حفظ</button></div></form>}
    <div className="dk-cards">{snippets.map(s=><article key={s.id}><b>{s.title}</b><p>{s.body}</p><div><button className="text-button" onClick={()=>setEdit(s)}>تعديل</button><button className="text-button bad" onClick={async()=>{if(confirm('تشيل الرد ده؟'))setSnippets((await deskCall<{snippets:Snippet[]}>('snippet_remove',{id:s.id})).snippets)}}><Trash2 size={13}/>شيل</button></div></article>)}</div></section>
}

function TeamPage({me,setMe}:{me:Me;setMe:(m:Me)=>void}){
  const[rows,setRows]=useState<TeamMember[]>([]),[error,setError]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[myName,setMyName]=useState(me.name);
  useEffect(()=>{void deskCall<{agents:TeamMember[]}>('team').then(d=>setRows(d.agents)).catch(e=>setError(deskError(e)))},[]);
  async function add(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const f=e.currentTarget,d=new FormData(f),email=String(d.get('email')||'').trim(),name=String(d.get('name')||'').trim();setBusy(true);setError('');setMsg('');
    try{const r=await deskCall<{agents?:TeamMember[];needInvite?:boolean}>('agent_add',{email,name});
      if(r.needInvite){const{data,error:er}=await deskClient()!.functions.invoke('desk-invite',{body:{email,name}});if(er||!data?.ok)throw Error(data?.error||'INVITE_FAILED');setRows((await deskCall<{agents:TeamMember[]}>('team')).agents);setMsg(`اتبعتت دعوة لـ ${email}. هيوصله إيميل فيه رابط يختار منه كلمة المرور ويدخل.`)}
      else{setRows(r.agents||[]);setMsg(`${name} اتضاف للفريق ويقدر يدخل بحسابه دلوقتي.`)}f.reset()}catch(err){setError(deskError(err))}finally{setBusy(false)}}
  return<section className="dk-page"><header><h1><Users size={20}/>فريق الدعم</h1><p>حسابات الدعم بتدخل اللوحة دي بس، ومالهاش أي وصول لبيانات الشركات جوه حضوري.</p></header>
    <form className="dk-form row" onSubmit={async e=>{e.preventDefault();try{await deskCall('agent_set',{id:me.id,name:myName});setMe({...me,name:myName});setMsg('اسمك اتحفظ.')}catch(err){setError(deskError(err))}}}><label>اسمك اللي بيظهر للفريق<input value={myName} maxLength={60} onChange={e=>setMyName(e.target.value)}/></label><button className="button">حفظ</button></form>
    <form className="dk-form row" onSubmit={add}><label>الاسم<input name="name" required maxLength={60}/></label><label>الإيميل<input name="email" type="email" required dir="ltr"/></label><button className="button primary" disabled={busy}>{busy?<LoaderCircle className="spin" size={15}/>:<UserPlus size={15}/>}إضافة للفريق</button></form>
    {error&&<p className="dk-error" role="alert">{error}</p>}{msg&&<p className="entry-message" role="status">{msg}</p>}
    <table className="dk-table"><thead><tr><th>الاسم</th><th>الإيميل</th><th>آخر ظهور</th><th>الحالة</th><th/></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td dir="ltr">{r.email}</td><td>{r.lastSeenAt?ago(r.lastSeenAt):'لسه مادخلش'}</td><td>{r.active?'شغّال':'موقوف'}</td>
      <td>{r.id!==me.id&&<button className="text-button" onClick={async()=>{try{setRows((await deskCall<{agents:TeamMember[]}>('agent_set',{id:r.id,active:!r.active})).agents)}catch(err){setError(deskError(err))}}}>{r.active?'إيقاف':'تشغيل'}</button>}</td></tr>)}</tbody></table>
    {!rows.length&&<p className="dk-muted">لسه مفيش حد في الفريق غيرك.</p>}</section>
}

function ErrorsPage(){
  const[rows,setRows]=useState<ClientError[]|null>(null);useEffect(()=>{void deskCall<{errors:ClientError[]}>('errors').then(d=>setRows(d.errors)).catch(()=>setRows([]))},[]);
  return<section className="dk-page"><header><h1><AlertTriangle size={20}/>أخطاء المستخدمين (آخر 7 أيام)</h1><p>أي خطأ حصل في متصفح أي مستخدم في حضوري، متجمّع. ده بيوريك المشاكل قبل ما حد يشتكي.</p></header>
    {rows===null?<div className="dk-empty"><LoaderCircle className="spin" size={22}/></div>:!rows.length?<div className="dk-empty"><CheckCheck size={30}/><p>مفيش أخطاء. 👌</p></div>:
    <div className="dk-cards">{rows.map((e,i)=><article key={i} className="err"><b>{e.message}</b><p>{e.company||'قبل الدخول'} · {e.role||'—'} · {e.page} · <span dir="ltr">{e.source?.split('/').pop()}{e.line?':'+e.line:''}</span></p><small>{e.hits} مرة · آخرها {ago(e.lastAt)} · {e.release?.slice(0,7)}</small><small dir="ltr">{e.ua}</small></article>)}</div>}</section>
}

// Owner switch: the assistant (support-assistant/) answers customers by itself. A team reply always pauses it for that conversation.
function AutoReply(){
  const[st,setSt]=useState<{on:boolean;linked:boolean;today:number}|null>(null),[busy,setBusy]=useState(false);
  const call=useCallback(async(on?:boolean)=>{const c=deskClient();if(!c)return;setBusy(true);try{const{data,error}=await c.rpc('hodoory_support_auto',{p_on:on??null});if(!error&&data)setSt(data)}finally{setBusy(false)}},[]);
  useEffect(()=>{void call()},[call]);
  if(!st)return null;
  return<button className={'dk-auto'+(st.on?' on':'')} role="switch" aria-checked={st.on} disabled={busy} onClick={()=>void call(!st.on)} title={(st.on?'مساعد حضوري بيرد على العملاء لوحده. لو رديت بنفسك بيسكت في المحادثة دي نص ساعة.':'الرد التلقائي مقفول')+(st.linked?' · آخر 24 ساعة: '+st.today+' محادثة':' · لسه مش مربوط')}><Bot size={16}/><span>الرد التلقائي</span><i>{st.on?'شغّال':'مقفول'}</i></button>
}

const SEV:Record<string,string>={critical:'عاجل',warn:'تنبيه',info:'معلومة'};
function AlertsPage({onCount}:{onCount:(n:number)=>void}){
  const[rows,setRows]=useState<OpsAlert[]|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[error,setError]=useState('');
  const call=useCallback(async(action:string,body:Record<string,unknown>={})=>{const c=deskClient();if(!c)return;const{data,error:e}=await c.rpc('hodoory_ops',{p_action:action,p_body:body});if(e)throw Error(e.message);setRows(data.alerts);onCount(Number(data.open)||0)},[onCount]);
  useEffect(()=>{void call('list').catch(e=>setError(deskError(e)));const t=setInterval(()=>{if(document.visibilityState==='visible')void call('list').catch(()=>{})},30000);return()=>clearInterval(t)},[call]);
  const act=async(action:string,body:Record<string,unknown>={},done='')=>{setBusy(true);setError('');setMsg('');try{await call(action,body);if(done)setMsg(done)}catch(e){setError(deskError(e))}finally{setBusy(false)}};
  const open=(rows||[]).filter(r=>r.new).length;
  return<section className="dk-page"><header><h1><Siren size={20}/>تنبيهات المشاكل</h1><p>أي مشكلة في حضوري بتوصلك إشعار على موبايلك على طول، وبتتسجّل هنا: أخطاء عند المستخدمين، ودفعات محتاجة مراجعة، وتجديد تلقائي فشل، ومهام خلفية واقفة، وإيميلات أو إشعارات متأخرة، والمساحة، ولو السيستم وقع. نفس المشكلة مابتبعتش إشعار تاني غير بعد فترة.</p>
    <div className="dk-send"><button className="button" disabled={busy} onClick={()=>void act('test',{},'اتبعت تنبيه تجربة. المفروض يوصلك إشعار على الموبايل خلال دقيقة.')}><Bell size={15}/>ابعت تنبيه تجربة</button>{open>0&&<button className="button primary" disabled={busy} onClick={()=>void act('review')}><CheckCheck size={15}/>اتراجع الكل ({open})</button>}</div></header>
    {error&&<p className="dk-error" role="alert">{error}</p>}{msg&&<p className="entry-message" role="status">{msg}</p>}
    {rows===null?<div className="dk-empty"><LoaderCircle className="spin" size={22}/></div>:!rows.length?<div className="dk-empty"><CheckCheck size={30}/><p>مفيش أي مشاكل. كله شغّال 👌</p></div>:
    <div className="dk-alerts">{rows.map(r=><article key={r.key} className={'dk-alert '+r.severity+(r.new?' new':'')}>
      <div className="dk-alert-top"><em>{SEV[r.severity]}</em><b>{r.title}</b>{r.hits>1&&<small>{r.hits} مرة</small>}<time>{ago(r.lastAt)}</time></div>
      <p>{r.body}</p><div className="dk-alert-foot"><small>أول مرة {new Date(r.firstAt).toLocaleString('ar-EG',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}{r.sentAt?' · آخر إشعار '+ago(r.sentAt):''}</small>
      {r.new?<button className="text-button" disabled={busy} onClick={()=>void act('review',{key:r.key})}><Check size={13}/>اتراجع</button>:<small className="dk-ok"><Check size={12}/>اتراجع</small>}</div></article>)}</div>}
  </section>
}

// «اسأل حضوري» بيتعلّم من الناس: الأسئلة اللي مااتفهمتش، واختيارات «تقصد إيه»، والتصحيحات، و«غير مفيد» (من غير أسامي ولا أرقام)
type AskLearnItem={question:string;n:number;companies:number;last:string;open:boolean;events:Record<string,number>;understood?:string;picked?:string};
const ASK_EV:Record<string,string>={miss:'مااتفهمش',suggest:'عرض «تقصد إيه»',pick:'اختار من الاقتراحات',fix:'صحّح السؤال',down:'غير مفيد',up:'مفيد'};
function AskLearnPage(){
  const[rows,setRows]=useState<AskLearnItem[]|null>(null),[open,setOpen]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[days,setDays]=useState(30),[only,setOnly]=useState(true);
  const call=useCallback(async(action:string,body:Record<string,unknown>={})=>{const c=deskClient();if(!c)return;const{data,error:e}=await c.rpc('hodoory_ask_learning',{p_action:action,p_body:{days,...body}});if(e)throw Error(e.message);setRows(data.items);setOpen(Number(data.open)||0)},[days]);
  useEffect(()=>{setRows(null);void call('list').catch(e=>setError(deskError(e)))},[call]);
  const act=async(body:Record<string,unknown>={})=>{setBusy(true);setError('');try{await call('review',body)}catch(e){setError(deskError(e))}finally{setBusy(false)}};
  const shown=(rows||[]).filter(r=>!only||r.open);
  return<section className="dk-page"><header><h1><Sparkles size={20}/>أسئلة اسأل حضوري</h1><p>الأسئلة اللي «اسأل حضوري» مافهمهاش، أو عرض فيها «تقصد إيه»، أو الناس صحّحوها أو قالوا «غير مفيد»، من كل الشركات ومن غير أسامي ولا أرقام. بنضيفها لبنك الأسئلة عشان الفهم يزيد، وبعدها «اتراجع». بتتمسح بعد 180 يوم.</p>
    <div className="dk-send"><select value={days} onChange={e=>setDays(Number(e.target.value))} aria-label="الفترة"><option value={7}>آخر 7 أيام</option><option value={30}>آخر 30 يوم</option><option value={90}>آخر 90 يوم</option><option value={180}>آخر 180 يوم</option></select>
      <label className="dk-check"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>اللي لسه ماتراجعش بس</label>
      {open>0&&<button className="button primary" disabled={busy} onClick={()=>void act()}><CheckCheck size={15}/>اتراجع الكل ({open})</button>}</div></header>
    {error&&<p className="dk-error" role="alert">{error}</p>}
    {rows===null?<div className="dk-empty"><LoaderCircle className="spin" size={22}/></div>:!shown.length?<div className="dk-empty"><CheckCheck size={30}/><p>{only?'مفيش أسئلة جديدة محتاجة مراجعة.':'مفيش أسئلة في الفترة دي.'}</p></div>:
    <div className="dk-alerts">{shown.map(r=><article key={r.question} className={'dk-alert info'+(r.open?' new':'')}>
      <div className="dk-alert-top"><b dir="rtl">{r.question}</b><small>{r.n} مرة{r.companies>1?' · '+r.companies+' شركات':''}</small><time>{ago(r.last)}</time></div>
      <p>{Object.entries(r.events||{}).map(([k,v])=>(ASK_EV[k]||k)+' '+v).join(' · ')}</p>
      {r.picked&&<p>اختاروا / كتبوا: <strong>{r.picked}</strong></p>}{r.understood&&<p><small>فهم السيستم: {r.understood}</small></p>}
      <div className="dk-alert-foot"><span/>{r.open?<button className="text-button" disabled={busy} onClick={()=>void act({question:r.question})}><Check size={13}/>اتراجع</button>:<small className="dk-ok"><Check size={12}/>اتراجع</small>}</div></article>)}</div>}
  </section>
}
