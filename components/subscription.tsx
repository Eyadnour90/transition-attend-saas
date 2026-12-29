'use client';
// Owner subscription page, expiry reminders and the lock-screen actions (Paymob).
import{useCallback,useEffect,useState}from'react';
import{ArrowUpRight,BadgeCheck,CalendarClock,CreditCard,LoaderCircle,LogOut,Printer,ShieldCheck,TriangleAlert,X}from'lucide-react';
import{billing,chargeSavedCard,checkout}from'../lib/transport';
import{errorText}from'../lib/i18n';
import{GRACE_DAYS}from'../lib/domain';
import type{Lang,Plan}from'../lib/types';

export type BillingStatus={plan:Plan;billingStatus?:string;expiresAt?:string;live:boolean;special:boolean;specialFlag:boolean;internal:boolean;autoRenew:boolean;card:{masked:string;subtype?:string}|null;cancelled:boolean;cancelledAt?:string;cancelReason?:string;upgrade:{free:boolean;amountMinor:number;days?:number}|null;prices:{standard:number;premium:number};graceDays:number;autoReady:boolean;role:string};
export type Payment={receiptNo:number;purpose:'setup'|'renew'|'upgrade';plan:Plan;amountMinor:number;paidAt:string;periodStart?:string|null;periodEnd?:string|null;card?:string|null;transactionId:string;auto:boolean;state:string};

const DAY=86400000;
const errors:Record<string,[string,string]>={
 DOWNGRADE_VIA_SUPPORT:['التحويل للباقة القياسية بيتم عن طريق الدعم الفني.','Moving down to Standard is done through support.'],
 SPECIAL_NO_PAYMENT:['اشتراك الشركة دي خاص ومفعّل بدون دفع.','This company has a special subscription with no payment.'],
 RENEW_FIRST:['الاشتراك منتهي. جدّد الأول، وبعدها رقّي الباقة.','Your subscription has ended. Renew first, then upgrade.'],
 NO_SAVED_CARD:['مفيش بطاقة محفوظة. ادفع بالبطاقة مرة وهتتحفظ.','No saved card. Pay by card once to save it.'],
 AUTO_RENEW_NOT_CONFIGURED:['الخصم من البطاقة المحفوظة لسه مش متفعّل من Paymob. ادفع ببطاقة من زرار الدفع.','Charging the saved card is not enabled by Paymob yet. Pay by card instead.'],
 BUSY:['في عملية تجديد شغّالة دلوقتي. استنى دقيقتين.','A renewal is already running. Wait two minutes.'],
 WRONG_PASSWORD:['كلمة المرور غير صحيحة.','Incorrect password.'],
 TOO_MANY_ATTEMPTS:['محاولات كتير. حاول تاني بعد 10 دقايق.','Too many attempts. Try again in 10 minutes.'],
 CANCEL_REASON_REQUIRED:['اختار سبب الإلغاء.','Choose a reason for cancelling.'],
 ALREADY_CANCELLED:['الاشتراك ملغي بالفعل.','The subscription is already cancelled.'],
 RENEW_INSTEAD:['الاشتراك خلص. جدّد عشان ترجع.','The subscription has ended. Renew to come back.'],
 RESUME_FIRST:['اتراجع عن الإلغاء الأول.','Undo the cancellation first.'],
 CHECKOUT_IN_PROGRESS:['في صفحة دفع مفتوحة لنفس العملية. كمّلها أو استنى ساعة.','A payment page is already open for this. Finish it or wait an hour.'],
 CHECKOUT_RATE_LIMIT:['محاولات دفع كتير. حاول بعد 10 دقايق.','Too many payment attempts. Try again in 10 minutes.'],
 DOWNGRADE_REQUIRES_SELECTION:['عدد الموظفين أو الفروع أكبر من حدود الباقة القياسية.','You have more employees or branches than Standard allows.'],
 BILLING_PROFILE_REQUIRED:['بيانات الفوترة ناقصة. تواصل مع الدعم.','Billing details are missing. Contact support.'],
 BILLING_NOT_CONFIGURED:['الدفع مش متاح دلوقتي. حاول بعد شوية.','Payments are not available right now. Try again later.'],
 PAYMOB_UNAVAILABLE:['تعذر فتح صفحة الدفع. حاول تاني.','Unable to open the payment page. Try again.'],
 INTERNAL_COMPANY:['ده حساب ترانزيشن الداخلي.','This is the internal Transition account.'],
 FORBIDDEN:['صاحب الشركة بس اللي يقدر يدير الاشتراك.','Only the company owner can manage the subscription.']};
export function billingError(e:unknown,lang:Lang){const raw=e instanceof Error?e.message:String((e as{message?:string})?.message||e);for(const[k,v]of Object.entries(errors))if(raw.includes(k))return v[lang==='ar'?0:1];return errorText(e,lang)}
export const money=(minor:number,lang:Lang)=>new Intl.NumberFormat(lang==='ar'?'ar-EG':'en-GB',{style:'currency',currency:'EGP',minimumFractionDigits:minor%100?2:0,maximumFractionDigits:2}).format(minor/100);
export const dayText=(iso:string|null|undefined,lang:Lang)=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat(lang==='ar'?'ar-EG':'en-GB',{dateStyle:'medium',timeZone:'Africa/Cairo'}).format(new Date(iso)):'—';
const planName=(p:string)=>p==='premium'?'Premium':'Standard';

export function useBillingStatus(tenantId:string,enabled:boolean,refreshKey:unknown){
 const[status,setStatus]=useState<BillingStatus|null>(null);
 const reload=useCallback(async()=>{if(!enabled||!tenantId){setStatus(null);return}try{setStatus(await billing<BillingStatus>(tenantId,'status'))}catch{setStatus(null)}},[tenantId,enabled]);
 useEffect(()=>{void reload()},[reload,refreshKey]);
 return{status,reload};
}

function statusLabel(s:BillingStatus,lang:Lang){const ar=lang==='ar',end=Date.parse(s.expiresAt||'');
 if(s.special)return ar?'اشتراك خاص · مفعّل بدون دفع':'Special subscription · active without payment';
 if(s.billingStatus==='pending_verification')return ar?'بانتظار تفعيل الدفع':'Waiting for payment activation';
 if(!s.live)return s.cancelled?(ar?'ملغي ومنتهي':'Cancelled and ended'):(ar?'منتهي':'Ended');
 if(s.cancelled)return ar?'ملغي · شغّال لحد نهاية المدة':'Cancelled · active until the end date';
 if(Number.isFinite(end)&&end<=Date.now())return ar?'فترة سماح':'Grace period';
 return s.billingStatus==='trial'?(ar?'فترة البداية (15 يوم)':'15-day start'):(ar?'مفعّل':'Active');
}

function printReceipt(p:Payment,company:string,lang:Lang){
 const ar=lang==='ar',w=window.open('','_blank','width=720,height=900');if(!w)return false;
 const what=p.purpose==='setup'?(ar?`تفعيل فترة البداية 15 يوم · باقة ${planName(p.plan)}`:`15-day start activation · ${planName(p.plan)}`):p.purpose==='upgrade'?(ar?'ترقية للباقة الاحترافية (باقي المدة)':'Upgrade to Premium (rest of the period)'):(ar?`تجديد شهر · باقة ${planName(p.plan)}${p.auto?' (تجديد تلقائي)':''}`:`One month · ${planName(p.plan)}${p.auto?' (auto-renewal)':''}`);
 const esc=(x:string)=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const row=(k:string,v:string)=>`<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`;
 w.document.write(`<!doctype html><html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><head><meta charset="utf-8"><title>${esc((ar?'إيصال دفع ':'Payment receipt ')+p.receiptNo)}</title><style>
 body{font-family:Tahoma,Arial,sans-serif;color:#24282d;margin:40px;font-size:14px}h1{font-size:22px;margin:0 0 4px}.brand{color:#a8822b;font-weight:700;font-size:18px}.muted{color:#777;font-size:12px}
 header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #a8822b;padding-bottom:14px;margin-bottom:22px}table{width:100%;border-collapse:collapse;margin:10px 0 20px}th,td{padding:10px;border-bottom:1px solid #eee;text-align:start;vertical-align:top}th{width:34%;color:#666;font-weight:400}
 .total{font-size:20px;font-weight:700}.note{background:#f8f4e8;border:1px solid #e8dcbc;padding:10px 12px;border-radius:8px;font-size:12px;line-height:1.9}footer{margin-top:30px;font-size:11px;color:#777;line-height:1.9}@media print{button{display:none}}</style></head><body>
 <header><div><div class="brand">حضوري | Hodoory</div><div class="muted">${ar?'نظام الحضور والموارد البشرية':'Attendance and HR system'}</div></div><div style="text-align:end"><h1>${ar?'إيصال دفع':'Payment receipt'}</h1><div class="muted">${ar?'رقم':'No.'} ${p.receiptNo}</div></div></header>
 <table>${row(ar?'الشركة':'Company',company)}${row(ar?'تاريخ الدفع':'Paid on',dayText(p.paidAt,lang))}${row(ar?'البيان':'Description',what)}${p.periodStart&&p.periodEnd?row(ar?'الفترة':'Period',`${dayText(p.periodStart,lang)} ← ${dayText(p.periodEnd,lang)}`):''}${p.card?row(ar?'البطاقة':'Card',p.card):''}${row(ar?'رقم العملية':'Transaction',p.transactionId)}<tr><th>${ar?'المبلغ':'Amount'}</th><td class="total">${esc(money(p.amountMinor,lang))}</td></tr></table>
 <p class="note">${ar?'إيصال دفع، وليس فاتورة ضريبية.':'Payment receipt, not a tax invoice.'}</p>
 <footer>${ar?'حضوري · تطوير Transition':'Hodoory · Developed by Transition'}<br>support@hodoory.com · +20 128 221 8330<br>${ar?'41 شارع مصطفى النحاس، مدينة نصر، القاهرة':'41 Mostafa El-Nahas St, Nasr City, Cairo'}</footer>
 <button onclick="window.print()" style="margin-top:20px;padding:10px 18px">${ar?'طباعة':'Print'}</button></body></html>`);
 w.document.close();w.focus();setTimeout(()=>{try{w.print()}catch{}},350);return true;
}

const REASONS:[string,string,string][]=[['price','السعر عالي','Too expensive'],['features','ناقصه حاجات محتاجها','Missing features I need'],['not_using','مش بنستخدمه كفاية','Not using it enough'],['switching','هنستخدم نظام تاني','Switching to another system'],['temporary','وقف مؤقت','Temporary pause'],['other','سبب تاني','Other']];

function CancelDialog({lang,status,tenantId,close,done}:{lang:Lang;status:BillingStatus;tenantId:string;close:()=>void;done:(msg:string)=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,[busy,setBusy]=useState(false),[error,setError]=useState('');
 const end=dayText(status.expiresAt,lang);
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);setBusy(true);setError('');
  if(f.get('agree')!=='on'){setBusy(false);setError(say('لازم توافق على الشروط.','Please accept the terms.'));return}
  try{await billing(tenantId,'cancel',{reason:String(f.get('reason')||''),note:String(f.get('note')||'').slice(0,500),password:String(f.get('password')||'')});done(say(`اتلغى الاشتراك. حسابك هيفضل شغّال لحد ${end}، ومفيش أي خصم تاني.`,`Subscription cancelled. Your account stays active until ${end} with no further charges.`))}
  catch(err){setError(billingError(err,lang))}finally{setBusy(false)}}
 return <div className="sub-overlay"role="dialog"aria-modal="true"aria-labelledby="sub-cancel-title"onClick={e=>{if(e.target===e.currentTarget&&!busy)close()}}><form className="sub-dialog"onSubmit={submit}>
  <button type="button"className="sub-close"aria-label={say('إغلاق','Close')}onClick={close}disabled={busy}><X size={18}/></button>
  <h2 id="sub-cancel-title">{say('إلغاء الاشتراك','Cancel subscription')}</h2>
  <label className="field"><span>{say('سبب الإلغاء','Reason')}</span><select name="reason"required defaultValue=""><option value=""disabled>{say('اختار السبب','Choose a reason')}</option>{REASONS.map(([v,a,b])=><option key={v}value={v}>{ar?a:b}</option>)}</select></label>
  <label className="field"><span>{say('تفاصيل (اختياري)','Details (optional)')}</span><textarea name="note"rows={3}maxLength={500}/></label>
  <ul className="sub-terms">
   <li>{say(`حسابك هيفضل شغّال عادي لحد ${end}.`,`Your account keeps working until ${end}.`)}</li>
   <li>{say('مفيش أي خصم تاني من بطاقتك.','No further charges to your card.')}</li>
   <li>{say('بعد التاريخ ده السيستم هيقف للموظفين ولك.','After that date the system stops for you and your employees.')}</li>
   <li>{say('بياناتك بتفضل محفوظة 90 يوم بعد الانتهاء. لو جدّدت في الفترة دي بتدخل بنفس الحساب وكل حاجة بترجع زي ما هي.','Your data is kept for 90 days after the end. Renew within that time and everything comes back on the same account.')}</li>
   <li>{say('تقدر تتراجع عن الإلغاء في أي وقت قبل تاريخ الانتهاء.','You can undo the cancellation any time before the end date.')}</li>
  </ul>
  <label className="sub-check"><input type="checkbox"name="agree"required/>{say('فاهم وموافق','I understand and agree')}</label>
  <label className="field"><span>{say('كلمة المرور للتأكيد','Password to confirm')}</span><input type="password"name="password"required autoComplete="current-password"maxLength={128}/></label>
  {error&&<p className="form-error"role="alert">{error}</p>}
  <div className="sub-actions"><button type="button"className="button"onClick={close}disabled={busy}>{say('رجوع','Back')}</button><button className="button sub-danger"disabled={busy}>{busy&&<LoaderCircle size={16}className="spin"/>}{say('تأكيد الإلغاء','Confirm cancellation')}</button></div>
 </form></div>;
}

export function SubscriptionPanel({lang,tenantId,companyName,review,onMessage,onChanged}:{lang:Lang;tenantId:string;companyName:string;review:boolean;onMessage:(m:string)=>void;onChanged:()=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
 const[status,setStatus]=useState<BillingStatus|null>(null),[payments,setPayments]=useState<Payment[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(''),[cancelOpen,setCancelOpen]=useState(false),[loadError,setLoadError]=useState('');
 const load=useCallback(async()=>{if(review){setLoading(false);return}try{const[s,p]=await Promise.all([billing<BillingStatus>(tenantId,'status'),billing<Payment[]>(tenantId,'payments')]);setStatus(s);setPayments(p);setLoadError('')}catch(e){setLoadError(billingError(e,lang))}finally{setLoading(false)}},[tenantId,review,lang]);
 useEffect(()=>{void load()},[load]);
 async function act(key:string,fn:()=>Promise<unknown>,ok?:string){if(busy)return;if(review){onMessage(say('ده عرض تجريبي بس.','This is a preview only.'));return}setBusy(key);try{await fn();if(ok)onMessage(ok);await load();onChanged()}catch(e){onMessage(billingError(e,lang))}finally{setBusy('')}}
 if(review)return <div className="sub-page"><p className="notice-box">{say('إدارة الاشتراك والدفع متاحة في الحساب الحقيقي بس.','Subscription and payments are available in the real account only.')}</p></div>;
 if(loading)return <div className="sub-page"><p className="sub-loading"><LoaderCircle size={18}className="spin"/>{say('جاري التحميل…','Loading…')}</p></div>;
 if(!status)return <div className="sub-page"><p className="notice-box">{loadError||say('تعذر تحميل الاشتراك.','Unable to load the subscription.')}</p><button className="button"onClick={()=>{setLoading(true);void load()}}>{say('حاول تاني','Try again')}</button></div>;
 const s=status,owner=s.role==='owner',platform=s.role==='platform_owner',end=Date.parse(s.expiresAt||''),daysLeft=Number.isFinite(end)?Math.max(0,Math.ceil((end-Date.now())/DAY)):0,price=s.prices[s.plan]||0;
 const spin=(k:string)=>busy===k?<LoaderCircle size={16}className="spin"/>:null;
 return <div className="sub-page">
  <section className={'sub-summary'+(s.special?' special':'')}>
   <div><span className="eyebrow">{planName(s.plan)}</span><h3>{statusLabel(s,lang)}</h3>
    {!s.special&&Number.isFinite(end)&&<p><CalendarClock size={15}/>{s.cancelled||s.billingStatus==='trial'?say('ينتهي يوم ','Ends on '):say('التجديد القادم يوم ','Next renewal on ')}<b>{dayText(s.expiresAt,lang)}</b>{end>Date.now()&&<span className="sub-days">{say(`باقي ${new Intl.NumberFormat('ar-EG').format(daysLeft)} يوم`,`${daysLeft} days left`)}</span>}</p>}
    {s.special&&<p><BadgeCheck size={15}/>{say('من غير دفع ومن غير تاريخ انتهاء.','No payment and no end date.')}</p>}
   </div>
   {!s.special&&<strong className="sub-price">{money(price,lang)}<small>{say(' / شهر',' / month')}</small></strong>}
  </section>

  {!s.special&&<>
   <section className="sub-box">
    <h4>{s.live?say('تجديد الاشتراك','Renew'):say('جدّد عشان ترجع','Renew to come back')}</h4>
    <p>{s.billingStatus==='trial'?say(`بعد فترة البداية بتتجدد باقة ${planName(s.plan)} بـ ${money(price,lang)} في الشهر.`,`After the 15-day start, ${planName(s.plan)} renews at ${money(price,lang)} a month.`):s.billingStatus==='pending_verification'?say('ادفع 10 جنيه عشان تبدأ فترة البداية 15 يوم.','Pay EGP 10 to start the 15-day trial.'):say(`شهر كامل بـ ${money(price,lang)}، والمدة الجديدة بتبدأ من نهاية مدتك الحالية، أو من النهارده لو الاشتراك منتهي.`,`One month for ${money(price,lang)}; it starts at the end of your current period, or today if it has ended.`)}</p>
    <button className="button primary"disabled={!!busy}onClick={()=>void act('renew',async()=>{await checkout(tenantId,s.plan,'auto')})}>{spin('renew')}{s.billingStatus==='pending_verification'?say('ادفع 10 جنيه','Pay EGP 10'):say('ادفع الآن (كارت أو Apple Pay أو محفظة)','Pay now (card, Apple Pay or wallet)')}<ArrowUpRight size={16}/></button>
   </section>

   {s.plan==='standard'&&s.upgrade&&<section className="sub-box">
    <h4>{say('الترقية للباقة الاحترافية','Upgrade to Premium')}</h4>
    <p>{s.upgrade.free?say('أنت في فترة البداية، فالترقية مجانية ودلوقتي. لحد 100 موظف و5 فروع والحضور بالصورة والموقع.','You are in the 15-day start, so the upgrade is free and immediate: up to 100 employees, 5 branches, photo and location attendance.'):say(`بتدفع الفرق للأيام الباقية بس (${new Intl.NumberFormat('ar-EG').format(s.upgrade.days||0)} يوم): ${money(s.upgrade.amountMinor,lang)}، وتاريخ التجديد مش هيتغير.`,`You pay only the difference for the ${s.upgrade.days} days left: ${money(s.upgrade.amountMinor,lang)}, and your renewal date stays the same.`)}</p>
    <button className="button primary"disabled={!!busy}onClick={()=>void act('upgrade',async()=>{const r=await checkout(tenantId,'premium','upgrade');if(r==='done')onMessage(say('تمت الترقية للباقة الاحترافية.','Upgraded to Premium.'))})}>{spin('upgrade')}{s.upgrade.free?say('رقّي مجانًا','Upgrade free'):say(`رقّي بـ ${money(s.upgrade.amountMinor,lang)}`,`Upgrade for ${money(s.upgrade.amountMinor,lang)}`)}<ArrowUpRight size={16}/></button>
   </section>}
   {s.plan==='premium'&&<p className="sub-hint">{say('التحويل للباقة القياسية بيتم عن طريق الدعم الفني.','Moving down to Standard is done through support.')}</p>}

   <section className="sub-box">
    <h4><CreditCard size={17}/>{say('البطاقة والتجديد التلقائي','Card and auto-renewal')}</h4>
    {s.card?<>
     <p className="sub-card"><b dir="ltr">{s.card.subtype?s.card.subtype+' ':''}{s.card.masked}</b></p>
     <label className="sub-switch"><input type="checkbox"checked={s.autoRenew}disabled={!!busy||s.cancelled}onChange={e=>{const on=e.target.checked;void act('auto',()=>billing(tenantId,'autorenew',{on}),on?say('التجديد التلقائي اشتغل.','Auto-renewal is on.'):say('التجديد التلقائي اتقفل.','Auto-renewal is off.'))}}/><span>{s.autoRenew?say('التجديد التلقائي شغّال: هيتخصم شهر من البطاقة دي قبل الانتهاء.','Auto-renewal is on: one month is charged to this card before the end.'):say('التجديد التلقائي مقفول.','Auto-renewal is off.')}</span></label>
     {!s.autoReady&&<p className="sub-hint">{say('الخصم من البطاقة المحفوظة هيشتغل أول ما Paymob يفعّل الخصم المتكرر.','Charging the saved card starts once Paymob enables recurring charges.')}</p>}
     <div className="sub-row">
      {s.autoReady&&<button className="button"disabled={!!busy}onClick={()=>void act('charge',async()=>{const r=await chargeSavedCard(tenantId);onMessage(r.status==='failed'?say('البطاقة رفضت الخصم. جرّب بطاقة تانية.','The card was declined. Try another card.'):say('اتبعت طلب التجديد. هيظهر في المدفوعات أول ما Paymob يأكده.','Renewal sent. It appears in payments once Paymob confirms it.'))})}>{spin('charge')}{say('جدّد الآن بالبطاقة المحفوظة','Renew now with the saved card')}</button>}
      <button className="button"disabled={!!busy}onClick={()=>{if(confirm(say('تحذف البطاقة المحفوظة؟ التجديد التلقائي هيقف.','Remove the saved card? Auto-renewal will stop.')))void act('forget',()=>billing(tenantId,'forget_card'),say('اتحذفت البطاقة.','Card removed.'))}}>{spin('forget')}{say('حذف البطاقة','Remove card')}</button>
     </div>
    </>:<p>{say('مفيش بطاقة محفوظة. لما تدفع بالبطاقة وتختار حفظها في صفحة Paymob، هتظهر هنا ويشتغل التجديد التلقائي.','No saved card yet. When you pay by card and choose to save it on the Paymob page, it appears here and auto-renewal works.')}</p>}
   </section>
  </>}

  <section className="sub-box">
   <h4>{say('المدفوعات والإيصالات','Payments and receipts')}</h4>
   {payments.length?<div className="table-wrap"><table className="sub-table"><thead><tr><th>{say('رقم الإيصال','Receipt')}</th><th>{say('التاريخ','Date')}</th><th>{say('البيان','Description')}</th><th>{say('الفترة','Period')}</th><th>{say('المبلغ','Amount')}</th><th></th></tr></thead><tbody>
    {payments.map(p=><tr key={p.receiptNo}><td><bdi>{p.receiptNo}</bdi></td><td>{dayText(p.paidAt,lang)}</td><td>{p.purpose==='setup'?say('فترة البداية · 15 يوم','15-day start'):p.purpose==='upgrade'?say('ترقية للاحترافية (باقي المدة)','Upgrade (rest of period)'):say('تجديد شهر','One month')}{p.auto?say(' · تلقائي',' · auto'):''}{p.state==='review'?say(' · قيد المراجعة',' · under review'):p.state==='reversed'?say(' · مُسترد',' · refunded'):''}</td><td>{p.periodStart&&p.periodEnd?<>{dayText(p.periodStart,lang)} ← {dayText(p.periodEnd,lang)}</>:'—'}</td><td><bdi>{money(p.amountMinor,lang)}</bdi></td><td><button className="button small"onClick={()=>{if(!printReceipt(p,companyName,lang))onMessage(say('اسمح بالنوافذ المنبثقة عشان تطبع الإيصال.','Allow pop-ups to print the receipt.'))}}><Printer size={14}/>{say('عرض / طباعة','View / print')}</button></td></tr>)}
   </tbody></table></div>:<p>{say('لسه مفيش مدفوعات.','No payments yet.')}</p>}
   {payments.some(p=>p.purpose==='setup')&&<p className="sub-hint">{say('بعد فترة البداية التجديد شهر بشهر.','After the 15-day start, renewal is month by month.')}</p>}
  </section>

  {!s.special&&owner&&<section className="sub-cancel">
   {s.cancelled?<>{s.live&&end>Date.now()&&<><p>{say(`الاشتراك ملغي وهيفضل شغّال لحد ${dayText(s.expiresAt,lang)}.`,`Cancelled. Active until ${dayText(s.expiresAt,lang)}.`)}</p><button className="button"disabled={!!busy}onClick={()=>void act('resume',()=>billing(tenantId,'resume'),say('رجعنا الاشتراك زي ما كان.','Your subscription is back as it was.'))}>{spin('resume')}{say('تراجع عن الإلغاء','Undo cancellation')}</button></>}</>
   :<button className="text-button sub-cancel-link"disabled={!!busy}onClick={()=>setCancelOpen(true)}>{say('إلغاء الاشتراك','Cancel subscription')}</button>}
  </section>}

  {platform&&!s.internal&&<section className="sub-box sub-platform">
   <h4><ShieldCheck size={17}/>{say('لوحة المنصة: شركة خاصة','Platform: special company')}</h4>
   <p>{say('الشركة الخاصة بتشتغل من غير دفع ومن غير تاريخ انتهاء. لو اتشالت، الشركة بتاخد 7 أيام على الأقل عشان تدفع.','A special company works with no payment and no end date. When removed, the company gets at least 7 days to pay.')}</p>
   <label className="sub-switch"><input type="checkbox"checked={s.specialFlag}disabled={!!busy}onChange={e=>{const on=e.target.checked;void act('special',()=>billing(tenantId,'special',{on}),on?say('بقت شركة خاصة.','Marked as special.'):say('اتشالت من الشركات الخاصة.','No longer special.'))}}/><span>{say('شركة خاصة (بدون دفع)','Special company (no payment)')}</span></label>
  </section>}

  {cancelOpen&&<CancelDialog lang={lang}status={s}tenantId={tenantId}close={()=>setCancelOpen(false)}done={msg=>{setCancelOpen(false);onMessage(msg);void load();onChanged()}}/>}
 </div>;
}

// Reminder for the owner and HR (Eyad, 2026-12-29): 4 days before, the day before, then red in the 2 grace days.
// The first two show once each; the red one shows once a day.
const cairoDay=(ms:number)=>Date.parse(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date(ms))+'T00:00:00Z')/DAY;
export type ReminderStage={stage:''|'d4'|'d1'|'grace';days:number};
export function reminderStage(c:{expiresAt?:string;billingStatus?:string},now=Date.now()):ReminderStage{
 const end=Date.parse(c.expiresAt||'');
 if(!['trial','active'].includes(c.billingStatus||'')||!Number.isFinite(end))return{stage:'',days:0};
 if(end<=now){const left=Math.ceil((end+GRACE_DAYS*DAY-now)/DAY);return left>0?{stage:'grace',days:left}:{stage:'',days:0}}
 const days=cairoDay(end)-cairoDay(now);
 return days<=1?{stage:'d1',days}:days<=4?{stage:'d4',days}:{stage:'',days};
}
export function BillingReminder({lang,tenantId,company,role,status,onRenew}:{lang:Lang;tenantId:string;company:{expiresAt?:string;billingStatus?:string};role:string;status:BillingStatus|null;onRenew:()=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,owner=role==='owner',[shown,setShown]=useState<(ReminderStage&{key:string})|null>(null);
 useEffect(()=>{
  // The owner waits for the billing status (cancelled, special); HR only has the company dates.
  if(!(owner?status&&!status.special&&!status.internal:role==='hr')){setShown(null);return}
  const check=()=>{const next=reminderStage(company);if(!next.stage){setShown(null);return}
   const key=`hodoory-billing-reminder-${tenantId}-${company.expiresAt}-${next.stage}${next.stage==='grace'?'-'+cairoDay(Date.now()):''}`;
   try{if(localStorage.getItem(key))return}catch{}
   setShown(old=>old?.key===key?old:{...next,key})};
  check();const timer=setInterval(check,60000);return()=>clearInterval(timer)},[owner,role,status,tenantId,company.expiresAt,company.billingStatus]);
 if(!shown)return null;
 const{stage,days}=shown,red=stage==='grace';
 const dismiss=()=>{try{localStorage.setItem(shown.key,'1')}catch{}setShown(null)};
 const end=dayText(company.expiresAt,lang),stop=dayText(new Date(Date.parse(company.expiresAt||'')+GRACE_DAYS*DAY).toISOString(),lang),cancelled=owner&&!!status?.cancelled,auto=owner&&!!status?.autoRenew&&!!status.card&&!cancelled&&status.autoReady;
 const count=days===2?say('يومين','2 days'):days===1?say('يوم واحد','1 day'):say(`${days} أيام`,`${days} days`);
 const title=red?say(`خلي بالك، السيستم معاك ${count} للدفع وإلا هيقف`,`Careful: you have ${count} to pay or the system stops`)
  :stage==='d1'?(days===1?say('السيستم بكره هيبقى آخر يوم ليه','Tomorrow is the last day of your system'):say('السيستم النهارده آخر يوم ليه','Today is the last day of your system'))
  :say(`السيستم فاضل له ${count} على التجديد، ماتنساش`,`${count} left until renewal, don't forget`);
 const body=red?say(`الاشتراك انتهى يوم ${end}. لو ماتجدّدش، السيستم هيقف عند كل الناس يوم ${stop}.`,`The subscription ended on ${end}. Without a renewal, the system stops for everyone on ${stop}.`)
  :cancelled?say(`الاشتراك ملغي وبيخلص يوم ${end}. لو عايز تكمل، جدّد أو اتراجع عن الإلغاء.`,`Cancelled; it ends on ${end}. To continue, renew or undo the cancellation.`)
  :auto?say(`هيتجدد تلقائيًا يوم ${end} من البطاقة ${status!.card!.masked}.`,`It renews automatically on ${end} from card ${status!.card!.masked}.`)
  :say(`الاشتراك بيخلص يوم ${end}. جدّده عشان الشغل يكمل من غير توقف.`,`The subscription ends on ${end}. Renew it so work continues without a stop.`);
 return <div className="sub-overlay"role={red?'alertdialog':'dialog'}aria-modal="true"aria-labelledby="sub-reminder-title"><div className={'sub-dialog sub-reminder'+(red?' danger':'')}>
  <button type="button"className="sub-close"aria-label={say('إغلاق','Close')}onClick={dismiss}><X size={18}/></button>
  <span className="sub-reminder-icon">{red?<TriangleAlert size={34}/>:<CalendarClock size={34}/>}</span><h2 id="sub-reminder-title">{title}</h2><p>{body}</p>
  {!owner&&<p><b>{say('راجع الأدمن (صاحب الشركة) عشان يدفع ويجدّد.','Ask the admin (company owner) to pay and renew.')}</b></p>}
  <div className="sub-actions">{owner?<><button className="button"onClick={dismiss}>{say('بعدين','Later')}</button><button className="button primary"onClick={()=>{dismiss();onRenew()}}>{red?say('ادفع دلوقتي','Pay now'):say('جدّد الاشتراك','Renew')}</button></>:<button className="button primary"onClick={dismiss}>{say('تمام','OK')}</button>}</div>
 </div></div>;
}

// Lock screen buttons after the grace days (owner: pay; others: sign out).
export function LockActions({lang,tenantId,plan,owner,status,onMessage,onSignOut,onChanged}:{lang:Lang;tenantId:string;plan:Plan;owner:boolean;status:BillingStatus|null;onMessage:(m:string)=>void;onSignOut:()=>void;onChanged:()=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,[busy,setBusy]=useState('');
 async function act(k:string,fn:()=>Promise<unknown>){if(busy)return;setBusy(k);try{await fn()}catch(e){onMessage(billingError(e,lang))}finally{setBusy('')}}
 const pending=status?.billingStatus==='pending_verification';
 // Same rule as the server (attend_private.retention_stop): end date + 2 grace days + 90 days. The server never deletes earlier.
 const end=Date.parse(status?.expiresAt||''),deleteAt=Number.isFinite(end)?new Date(end+(GRACE_DAYS+90)*DAY).toISOString():'';
 return <div className="sub-lock">
  {owner&&!pending&&<p className="sub-lock-note">{deleteAt?say(`بياناتك محفوظة لحد ${dayText(deleteAt,lang)}. جدّد قبلها بنفس الحساب وكل حاجة هترجع زي ما هي، والمدة الجديدة بتبدأ من يوم الدفع. بعد التاريخ ده بيانات الشركة بتتحذف نهائيًا.`,`Your data is kept until ${dayText(deleteAt,lang)}. Renew before then on the same account and everything comes back; the new month starts on the payment day. After that date the company data is permanently deleted.`):say('بياناتك محفوظة 90 يوم بعد الانتهاء. جدّد بنفس الحساب وكل حاجة هترجع زي ما هي، والمدة الجديدة بتبدأ من يوم الدفع.','Your data is kept for 90 days after the end. Renew on the same account and everything comes back; the new month starts on the payment day.')}</p>}
  <div className="sub-lock-actions">
   {owner&&status?.card&&status.autoReady&&!pending&&<button className="button primary"disabled={!!busy}onClick={()=>void act('charge',async()=>{const r=await chargeSavedCard(tenantId);if(r.status==='failed')onMessage(say('البطاقة رفضت الخصم. ادفع ببطاقة تانية.','The card was declined. Pay with another card.'));else{onMessage(say('اتبعت طلب التجديد. الصفحة هتتحدث أول ما Paymob يأكده.','Renewal sent. The page updates once Paymob confirms it.'));setTimeout(onChanged,6000)}})}>{busy==='charge'&&<LoaderCircle size={16}className="spin"/>}{say(`جدّد الآن بالبطاقة ${status.card.masked}`,`Renew now with ${status.card.masked}`)}</button>}
   {owner&&<button className={'button '+(status?.card&&status.autoReady&&!pending?'':'primary')}disabled={!!busy}onClick={()=>void act('pay',()=>checkout(tenantId,plan,'auto'))}>{busy==='pay'&&<LoaderCircle size={16}className="spin"/>}{pending?say('ادفع 10 جنيه وابدأ','Pay EGP 10 and start'):status?.card&&status.autoReady?say('ادفع بطريقة تانية (كارت أو Apple Pay أو محفظة)','Pay another way (card, Apple Pay or wallet)'):say('جدّد الآن / Pay Now','Renew now / Pay Now')}<ArrowUpRight size={16}/></button>}
   <button className="button"onClick={onSignOut}><LogOut size={16}/>{say('تسجيل الخروج','Sign out')}</button>
  </div>
 </div>;
}
