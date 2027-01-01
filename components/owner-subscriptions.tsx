'use client';
// Platform owner's subscriptions page (like Dawami's): every company, its subscription, owner contact and size,
// with extend / change plan / pause / special / note. Reads and writes go through hodoory_platform_subscriptions.
import {useEffect,useMemo,useState} from 'react';
import {ArrowUpRight,CalendarPlus,Gem,Mail,MessageCircle,Pause,Phone,Play,Search,StickyNote,Star} from 'lucide-react';
import {getClient} from '../lib/client';
import type {Lang} from '../lib/types';

type Company={id:string;name:string;plan:string;status:string;billingStatus?:string;expiresAt?:string;created:string;internal:boolean;special:boolean;autoRenew:boolean;card?:string|null;
  owner?:string;email?:string;phone?:string;city?:string;employees:number;branches:number;paidTotal:number;lastPaid?:string;payments:number;note:string;noteAt?:string;pausedAt?:string;cancelledAt?:string;cancelReason?:string};
type Totals={all:number;active:number;trial:number;cancelled:number;expired:number;paused:number;special:number;expiring7:number;mrr:number;paidAll:number};
type Filter='all'|'active'|'trial'|'expiring'|'cancelled'|'expired'|'paused'|'special';

const DAY=864e5;
export default function OwnerSubscriptions({lang,openCompany}:{lang:Lang;openCompany:(id:string)=>Promise<void>}){
  const say=(ar:string,en:string)=>lang==='ar'?ar:en;
  const [data,setData]=useState<{companies:Company[];totals:Totals}|null>(null),[error,setError]=useState(''),[filter,setFilter]=useState<Filter>('all'),[q,setQ]=useState('');
  const [open,setOpen]=useState(''),[busy,setBusy]=useState(false),[days,setDays]=useState('30'),[reason,setReason]=useState(''),[note,setNote]=useState(''),[confirm,setConfirm]=useState('');
  async function load(){const{data:d,error:e}=await getClient()!.rpc('hodoory_platform_subscriptions',{p_action:'list',p_body:{}});if(e)throw e;setData(d)}
  useEffect(()=>{void load().catch(()=>setError(say('تعذر تحميل الاشتراكات. حاول مرة أخرى.','Unable to load subscriptions. Please retry.')));
    const t=setInterval(()=>{if(document.visibilityState==='visible')void load().catch(()=>{})},60000);return()=>clearInterval(t)},[]);
  const money=(n:number)=>new Intl.NumberFormat(lang==='ar'?'ar-EG-u-nu-latn':'en-EG',{style:'currency',currency:'EGP',maximumFractionDigits:0}).format(n||0);
  const date=(s?:string)=>s?new Date(s).toLocaleDateString(lang==='ar'?'ar-EG-u-nu-latn':'en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Africa/Cairo'}):'—';
  const left=(c:Company)=>c.expiresAt?Math.ceil((new Date(c.expiresAt).getTime()-Date.now())/DAY):null;
  const expiring=(c:Company)=>['trial','active','cancelled'].includes(c.status)&&(left(c)??99)<=7;
  const label:Record<string,[string,string]>={active:['مشترك','Active'],trial:['فترة البداية','Trial'],cancelled:['ملغي','Cancelled'],expired:['منتهي','Expired'],paused:['موقوف','Paused'],special:['خاص','Special'],pending:['مستني تفعيل','Pending'],pending_verification:['مستني تفعيل','Pending']};
  const rows=useMemo(()=>(data?.companies||[]).filter(c=>{
    const f=filter==='all'||(filter==='expiring'?expiring(c):filter==='special'?c.special:c.status===filter);
    const s=q.trim().toLocaleLowerCase();return f&&(!s||[c.name,c.owner,c.email,c.phone,c.city].some(v=>(v||'').toLocaleLowerCase().includes(s)))}),[data,filter,q]);
  async function act(fn:()=>Promise<{error:unknown}>,okMsg?:string){if(busy)return;setBusy(true);setError('');try{const r=await fn();if(r.error)throw r.error;setConfirm('');await load();if(okMsg)setError('')}catch(e){const m=String((e as{message?:string})?.message||'');
    setError(m.includes('PLAN_LIMIT')?say('الشركة عندها أكتر من 30 موظف أو أكتر من فرع، فماينفعش تنزل للقياسية.','This company has more than 30 employees or more than one branch, so it cannot move to Standard.')
      :m.includes('SPECIAL_NO_PAYMENT')?say('الشركة دي خاصة (من غير اشتراك)، فمفيش تمديد أو إيقاف ليها.','This is a special company (no subscription), so it cannot be extended or paused.')
      :m.includes('PAUSED')?say('الشركة موقوفة. شغّلها الأول وبعدين مدّد.','The company is paused. Resume it first, then extend.')
      :m.includes('INVALID_DAYS')?say('اكتب عدد أيام من 1 لـ 366.','Enter 1 to 366 days.')
      :say('ماتمش. حاول تاني.','That did not go through. Please retry.'))}finally{setBusy(false)}}
  const rpc=(action:string,body:Record<string,unknown>)=>()=>getClient()!.rpc('hodoory_platform_subscriptions',{p_action:action,p_body:body}) as unknown as Promise<{error:unknown}>;
  const wa=(p?:string)=>{const d=(p||'').replace(/\D/g,'');return d?'https://wa.me/'+(d.startsWith('0')?'2'+d:d):''};
  if(!data)return <section className="subs">{error?<p className="form-error"role="alert">{error}</p>:<p className="owner-empty">{say('جاري تحميل الاشتراكات…','Loading subscriptions…')}</p>}</section>;
  const T=data.totals;
  const chips:[Filter,string,string,number][]=[['all','الكل','All',T.all],['active','مشتركين','Active',T.active],['trial','فترة البداية','Trial',T.trial],['expiring','بيخلص خلال 7 أيام','Ending in 7 days',T.expiring7],['cancelled','ملغي','Cancelled',T.cancelled],['expired','منتهي','Expired',T.expired],['paused','موقوف','Paused',T.paused],['special','خاص','Special',T.special]];
  return <section className="subs">
    <div className="subs-kpis">
      <div className="kpi-go"role="button"tabIndex={0}onClick={()=>setFilter('active')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('active')}}}><span>{say('مشتركين بيدفعوا','Paying')}</span><strong>{T.active}</strong></div>
      <div className="kpi-go"role="button"tabIndex={0}onClick={()=>setFilter('trial')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('trial')}}}><span>{say('في فترة البداية','On trial')}</span><strong>{T.trial}</strong></div>
      <div className={(T.expiring7?'warn ':'')+'kpi-go'}role="button"tabIndex={0}onClick={()=>setFilter('expiring')}onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFilter('expiring')}}}><span>{say('بيخلص خلال 7 أيام','Ending in 7 days')}</span><strong>{T.expiring7}</strong></div>
      <div><span>{say('الدخل الشهري المتكرر','Monthly recurring')}</span><strong>{money(T.mrr)}</strong></div>
      <div><span>{say('إجمالي المدفوع','Total paid')}</span><strong>{money(T.paidAll)}</strong></div>
    </div>
    <div className="subs-tools"><label className="search-input"><Search size={17}/><input aria-label={say('ابحث','Search')}placeholder={say('اسم الشركة أو المالك أو الإيميل أو الموبايل…','Company, owner, email or phone…')}value={q}onChange={e=>setQ(e.target.value)}/></label>
      <div className="subs-chips"role="tablist">{chips.map(([k,ar,en,n])=><button key={k}role="tab"aria-selected={filter===k}className={filter===k?'on':''}onClick={()=>setFilter(k)}>{say(ar,en)} <b>{n}</b></button>)}</div></div>
    {error&&<p className="form-error"role="alert">{error}</p>}
    <div className="subs-list">{rows.map(c=>{const d=left(c),isOpen=open===c.id,[ar,en]=label[c.special&&c.status!=='paused'?'special':c.status]||[c.status,c.status];
      return <article key={c.id}className={'subs-row'+(isOpen?' open':'')+(expiring(c)?' soon':'')}>
        <button className="subs-head"aria-expanded={isOpen}onClick={()=>{setOpen(isOpen?'':c.id);setNote(c.note);setDays('30');setReason('');setConfirm('');setError('')}}>
          <span className="subs-name"><strong>{c.name}</strong><small>{c.owner||'—'}{c.city&&c.city!=='N/A'?' · '+c.city:''}</small></span>
          <span className={'subs-plan '+c.plan}>{c.plan==='premium'?'Premium':'Standard'}</span>
          <span className={'subs-status s-'+(c.special&&c.status!=='paused'?'special':c.status)}>{say(ar,en)}</span>
          <span className="subs-exp">{c.special&&c.status!=='paused'?say('من غير انتهاء','No expiry'):c.pausedAt?<>{say('موقوفة','Paused')}<small>{say('من ','since ')+date(c.pausedAt)}</small></>:<>{date(c.expiresAt)}<small>{d===null?'':d>=0?say(`باقي ${d} يوم`,`${d} days left`):say(`من ${-d} يوم`,`${-d} days ago`)}</small></>}</span>
          <span className="subs-size">{c.employees} {say('موظف','staff')} · {c.branches} {say('فرع','br.')}</span>
          {c.note&&<StickyNote className="subs-note-mark"size={16}aria-label={say('فيه ملاحظة','Has a note')}/>}
        </button>
        {isOpen&&<div className="subs-body">
          <dl className="subs-facts">
            <div><dt>{say('المالك','Owner')}</dt><dd>{c.owner||'—'}</dd></div>
            <div><dt>{say('الإيميل','Email')}</dt><dd>{c.email?<a href={'mailto:'+c.email}><Mail size={14}/>{c.email}</a>:'—'}</dd></div>
            <div><dt>{say('الموبايل','Phone')}</dt><dd>{c.phone?<><a href={'tel:'+c.phone}><Phone size={14}/>{c.phone}</a> <a href={wa(c.phone)}target="_blank"rel="noreferrer"><MessageCircle size={14}/>{say('واتساب','WhatsApp')}</a></>:'—'}</dd></div>
            <div><dt>{say('اتسجّلت','Joined')}</dt><dd>{date(c.created)}</dd></div>
            <div><dt>{say('المدفوع','Paid')}</dt><dd>{money(c.paidTotal)} · {c.payments} {say('دفعة','payments')}{c.lastPaid?' · '+say('آخر دفعة ','last ')+date(c.lastPaid):''}</dd></div>
            <div><dt>{say('التجديد التلقائي','Auto-renew')}</dt><dd>{c.autoRenew?say('شغّال','On'):say('مقفول','Off')}{c.card?' · '+c.card:say(' · مفيش كارت محفوظ',' · no saved card')}</dd></div>
            {c.cancelledAt&&<div><dt>{say('الإلغاء','Cancelled')}</dt><dd>{date(c.cancelledAt)}{c.cancelReason?' · '+c.cancelReason:''}</dd></div>}
            {c.pausedAt&&<div><dt>{say('موقوفة من','Paused since')}</dt><dd>{date(c.pausedAt)}</dd></div>}
          </dl>
          <div className="subs-actions">
            {!c.special&&!c.pausedAt&&<div className="subs-box"><h3><CalendarPlus size={17}/>{say('تمديد الاشتراك','Extend')}</h3>
              <div className="subs-inline"><select aria-label={say('عدد الأيام','Days')}value={['7','15','30','90','365'].includes(days)?days:'x'}onChange={e=>setDays(e.target.value==='x'?'':e.target.value)}>
                {['7','15','30','90','365'].map(n=><option key={n}value={n}>{n} {say('يوم','days')}</option>)}<option value="x">{say('عدد تاني','Other')}</option></select>
                {!['7','15','30','90','365'].includes(days)&&<input type="number"min={1}max={366}inputMode="numeric"aria-label={say('عدد الأيام','Days')}value={days}onChange={e=>setDays(e.target.value)}/>}
                <input aria-label={say('السبب (اختياري)','Reason (optional)')}placeholder={say('السبب (اختياري)','Reason (optional)')}value={reason}onChange={e=>setReason(e.target.value)}/>
                <button className="button primary"disabled={busy||!Number(days)}onClick={()=>void act(rpc('extend',{tenant:c.id,days:Number(days),reason}))}>{say('مدّد','Extend')}</button></div>
              <small>{say('بيتحسب من تاريخ الانتهاء لو لسه ماجاش، أو من النهارده لو عدّى.','Counted from the expiry date if still ahead, otherwise from today.')}</small></div>}
            <div className="subs-box"><h3><Gem size={17}/>{say('الباقة','Plan')}</h3>
              <div className="subs-inline">{['standard','premium'].map(p=><button key={p}className={'button'+(c.plan===p?' primary':'')}disabled={busy||c.plan===p}onClick={()=>void act(rpc('plan',{tenant:c.id,plan:p}))}>{p==='premium'?'Premium · 999':'Standard · 699'}</button>)}</div>
              <small>{say('التغيير فوري ومن غير دفع، والتاريخ مابيتغيّرش.','Takes effect now with no charge; the expiry date stays the same.')}</small></div>
            {!c.internal&&<div className="subs-box"><h3><Star size={17}/>{say('شركة خاصة','Special company')}</h3>
              <div className="subs-inline"><button className="button"disabled={busy||!!c.pausedAt}onClick={()=>confirm==='special'?void act(()=>getClient()!.rpc('hodoory_billing',{p_tenant:c.id,p_action:'special',p_body:{on:!c.special}}) as unknown as Promise<{error:unknown}>):setConfirm('special')}>
                {confirm==='special'?say('أكّد','Confirm'):c.special?say('رجّعها اشتراك عادي','Make it a normal subscription'):say('خليها خاصة من غير دفع','Make it special, no payment')}</button></div>
              <small>{c.special?say('لما ترجع عادي بتاخد 7 أيام على الأقل عشان يدفع.','Returning to normal gives at least 7 days to pay.'):say('من غير دفع ومن غير تاريخ انتهاء، ومش بتتحسب في الدخل.','No payment, no expiry, not counted in revenue.')}</small></div>}
            {!c.special&&<div className="subs-box"><h3>{c.pausedAt?<Play size={17}/>:<Pause size={17}/>}{c.pausedAt?say('تشغيل الشركة','Resume company'):say('إيقاف الشركة','Pause company')}</h3>
              <div className="subs-inline"><button className={'button'+(c.pausedAt?' primary':' danger')}disabled={busy}onClick={()=>confirm==='pause'?void act(rpc('pause',{tenant:c.id,on:!c.pausedAt})):setConfirm('pause')}>
                {confirm==='pause'?say('أكّد','Confirm'):c.pausedAt?say('شغّلها','Resume'):say('أوقفها','Pause')}</button></div>
              <small>{c.pausedAt?say('بترجع بنفس الأيام اللي كانت فاضلالها (يوم على الأقل).','Returns with the days it had left (at least one).'):say('الشركة بتتقفل زي الاشتراك المنتهي، والمالك والموظفين مايقدروش يستخدموها، والتجديد التلقائي بيقف. البيانات بتفضل.','The company locks like an expired subscription, nobody can use it and auto-renew stops. Data is kept.')}</small></div>}
            <div className="subs-box wide"><h3><StickyNote size={17}/>{say('ملاحظة داخلية','Internal note')}</h3>
              <textarea rows={2}maxLength={1000}aria-label={say('ملاحظة','Note')}placeholder={say('مثلاً: كلّمته يوم الأحد، مستني رده.','e.g. Called on Sunday, waiting for an answer.')}value={note}onChange={e=>setNote(e.target.value)}/>
              <div className="subs-inline"><button className="button"disabled={busy||note===c.note}onClick={()=>void act(rpc('note',{tenant:c.id,note}))}>{say('احفظ الملاحظة','Save note')}</button>{c.noteAt&&<small>{say('آخر تعديل ','Updated ')}{date(c.noteAt)}</small>}</div>
              <small>{say('بتظهر هنا بس، العميل مابيشوفهاش.','Only shown here; the customer never sees it.')}</small></div>
          </div>
          <button className="button subs-open"disabled={busy}onClick={()=>void act(async()=>{await openCompany(c.id);return{error:null}})}>{say('افتح السيستم بتاعها','Open its workspace')}<ArrowUpRight size={16}/></button>
        </div>}
      </article>})}</div>
    {!rows.length&&<p className="owner-empty">{q||filter!=='all'?say('مفيش شركات هنا.','No companies here.'):say('لسه مفيش شركات.','No companies yet.')}</p>}
  </section>;
}
