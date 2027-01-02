// Hodoory emails: one place for every message the system sends, in Hodoory's look
// (gold #a8822b on #f5f5f1, ink #24282d, El Messiri), Arabic first with English below.
// Pure functions + one sender. The API key only comes from the environment.
export type Mail={subject:string;html:string;text:string;from?:string;replyTo?:string};
type Data=Record<string,unknown>;
const APP='https://app.hodoory.com';
const LOGO=APP+'/brand/hodoory-install-192-v2.png';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const oneLine=(v:unknown)=>String(v??'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120);
export function day(v:unknown,lang:'ar'|'en'='ar'){const d=new Date(String(v??''));if(!Number.isFinite(d.getTime()))return '';return d.toLocaleDateString(lang==='ar'?'ar-EG-u-nu-latn':'en-GB',{timeZone:'Africa/Cairo',day:'numeric',month:'long',year:'numeric'})}
export function money(minor:unknown){const n=Number(minor);if(!Number.isFinite(n))return '';return (n/100).toLocaleString('en-US',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})+' EGP'}
type Part={ar:string;en:string};
type Body={subject:Part;title:Part;lines:Part[];button?:{label:Part;url:string};note?:Part};
function layout(b:Body):Mail{
 const p=(t:string,dir:'rtl'|'ltr',size=15,color='#3d444a')=>`<p dir="${dir}" style="margin:0 0 12px;font-size:${size}px;line-height:1.9;color:${color};text-align:${dir==='rtl'?'right':'left'}">${t}</p>`;
 const ar=b.lines.map(l=>p(l.ar,'rtl')).join(''),en=b.lines.map(l=>p(l.en,'ltr',13,'#6b7176')).join('');
 const btn=b.button?`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px auto 6px"><tr><td style="border-radius:10px;background:#c7a34c;background-image:linear-gradient(115deg,#bc943d,#dfc67c 40%,#c7a34c 70%,#a78127)"><a href="${esc(b.button.url)}" style="display:inline-block;padding:13px 30px;font-size:15px;font-weight:700;color:#262014;text-decoration:none;font-family:'El Messiri',Tahoma,Arial,sans-serif">${b.button.label.ar} · ${b.button.label.en}</a></td></tr></table>`:'';
 const note=b.note?`<div style="margin-top:22px;padding:14px 16px;border:1px solid #eadfbe;background:#fbf7ea;border-radius:10px">${p(b.note.ar,'rtl',13,'#7d6a3c')}${p(b.note.en,'ltr',12,'#8f8160')}</div>`:'';
 const html=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(b.subject.ar)}</title><link href="https://fonts.googleapis.com/css2?family=El+Messiri:wght@400;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#f5f5f1;font-family:'El Messiri',Tahoma,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f1"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 18px"><img src="${LOGO}" width="56" height="56" alt="حضوري Hodoory" style="display:block;border:0;border-radius:14px"></td></tr>
<tr><td style="background:#ffffff;border:1px solid #ecebe3;border-radius:18px;padding:30px 28px">
<h1 dir="rtl" style="margin:0 0 6px;font-size:22px;line-height:1.6;color:#24282d;text-align:right;font-weight:700">${b.title.ar}</h1>
<p dir="ltr" style="margin:0 0 20px;font-size:14px;color:#8a8f93;text-align:left">${b.title.en}</p>
<div style="height:3px;width:56px;background:#a8822b;border-radius:2px;margin:0 0 22px auto"></div>
${ar}${btn}${note}
<div style="border-top:1px solid #efefe8;margin:24px 0 18px"></div>
${en}
</td></tr>
<tr><td align="center" style="padding:18px 10px 0;font-size:11px;color:#9a9e98;line-height:1.8">حضوري · Hodoory — <a href="${APP}" style="color:#a8822b;text-decoration:none">app.hodoory.com</a><br>رسالة تلقائية، من فضلك ماترُدّش عليها. · Automatic message, please do not reply.</td></tr>
</table></td></tr></table></body></html>`;
 const text=[b.title.ar,...b.lines.map(l=>l.ar),b.button?`${b.button.label.ar}: ${b.button.url}`:'',b.note?.ar||'','—',b.title.en,...b.lines.map(l=>l.en),b.note?.en||'','',`Hodoory · ${APP}`].filter(Boolean).join('\n\n').replace(/<[^>]+>/g,'');
 return{subject:`${oneLine(b.subject.ar)} | ${oneLine(b.subject.en)}`.slice(0,200),html,text};
}
// A message written by a person in the admin dashboard: plain text, from the support mailbox, and replies reach it.
const SUPPORT='support@hodoory.com';
function personal(subject:unknown,body:unknown):Mail|null{
 const s=String(subject??'').replace(/\s+/g,' ').trim().slice(0,150),t=String(body??'').replace(/\r\n?/g,'\n').trim().slice(0,4000);if(!s||!t)return null;
 const html=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f1;font-family:'El Messiri',Tahoma,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f1"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 18px"><img src="${LOGO}" width="56" height="56" alt="حضوري Hodoory" style="display:block;border:0;border-radius:14px"></td></tr>
<tr><td dir="rtl" style="background:#ffffff;border:1px solid #ecebe3;border-radius:18px;padding:30px 28px;font-size:16px;line-height:1.9;color:#24282d;text-align:right">${esc(t).replace(/(^|[^\w./@])app\.hodoory\.com(?![\w/])/g,`$1<a href="${APP}" style="color:#a8822b">app.hodoory.com</a>`).replace(/\n/g,'<br>')}</td></tr>
</table></td></tr></table></body></html>`;
 return{subject:s,html,text:t,from:`دعم حضوري <${SUPPORT}>`,replyTo:SUPPORT};
}
// Turn a queued row into a message. Unknown kinds return null and are not sent.
export function render(kind:string,data:Data):Mail|null{
 const company=esc(oneLine(data.company)||'شركتك'),companyEn=esc(oneLine(data.company)||'your company');
 const ends=day(data.endsAt),endsEn=day(data.endsAt,'en');
 const sub={label:{ar:'افتح حضوري',en:'Open Hodoory'},url:APP+'/'};
 switch(kind){
  case 'lead_followup':return personal(data.subject,data.body);
  case 'welcome':return layout({subject:{ar:`أهلًا بك في حضوري، ${oneLine(data.company)||''}`.replace(/، $/,''),en:'Welcome to Hodoory'},
   title:{ar:'أهلًا بك في حضوري',en:'Welcome to Hodoory'},
   lines:[{ar:`تم تفعيل حساب <b>${company}</b> بنجاح، وفترة البداية 15 يوم بدأت من النهارده.`,en:`<b>${companyEn}</b> is active. Your 15-day start period begins today.`},
    {ar:'ابدأ بـ 3 خطوات: أضف الفرع وموقعه، ثم أضف الموظفين ببريدهم، ثم ابعتلهم <b>رابط الموظفين</b> من صفحة الموظفين عشان يفعّلوا حساباتهم ويسجّلوا الحضور.',en:'Start in 3 steps: add your branch and its location, add employees by email, then send them the <b>employee link</b> from the Employees page so they can activate their accounts and clock in.'}],
   button:sub,note:{ar:'محتاج مساعدة؟ افتح «الدعم» من جوه حضوري وإحنا معاك.',en:'Need help? Open “Support” inside Hodoory and we will help.'}});
  case 'cancelled':return layout({subject:{ar:`تم إلغاء اشتراك ${oneLine(data.company)}`,en:'Your subscription was cancelled'},
   title:{ar:'تم إلغاء الاشتراك',en:'Subscription cancelled'},
   lines:[{ar:`تم إلغاء اشتراك <b>${company}</b>. حضوري هيفضل شغّال عادي${ends?` لحد <b>${ends}</b>`:' لحد نهاية المدة المدفوعة'}، ومش هيتم خصم أي مبلغ تاني.`,en:`The subscription of <b>${companyEn}</b> was cancelled. Hodoory keeps working${endsEn?` until <b>${endsEn}</b>`:' until the end of the paid period'} and nothing more will be charged.`},
    {ar:'تقدر تتراجع عن الإلغاء في أي وقت قبل نهاية المدة من صفحة الاشتراك. بعد نهاية المدة النظام بيقف، وبيانات الشركة بتفضل محفوظة 90 يوم، ولو جدّدت خلالهم كل حاجة بترجع زي ما هي. بعد الـ 90 يوم البيانات بتتحذف نهائيًا.',en:'You can undo this from the Subscription page any time before the end date. After that the system stops; company data is kept for 90 days and everything comes back if you renew within them. After 90 days the data is permanently deleted.'}],
   button:{label:{ar:'صفحة الاشتراك',en:'Subscription'},url:APP+'/'},note:{ar:'لو مش إنت اللي لغيت، غيّر كلمة المرور فورًا وكلّمنا من «الدعم».',en:'If this was not you, change your password now and contact Support.'}});
  case 'resumed':return layout({subject:{ar:`تم استئناف اشتراك ${oneLine(data.company)}`,en:'Your subscription is active again'},
   title:{ar:'رجع الاشتراك تاني',en:'Subscription resumed'},
   lines:[{ar:`تم التراجع عن إلغاء اشتراك <b>${company}</b>، والاشتراك شغّال عادي${ends?` والتجديد الجاي يوم <b>${ends}</b>`:''}.`,en:`The cancellation for <b>${companyEn}</b> was undone and the subscription is active${endsEn?`; next renewal on <b>${endsEn}</b>`:''}.`}],
   button:sub,note:{ar:'لو مش إنت اللي عملت كده، غيّر كلمة المرور فورًا وكلّمنا من «الدعم».',en:'If this was not you, change your password now and contact Support.'}});
  case 'renewed':return layout({subject:{ar:`تم تجديد اشتراك ${oneLine(data.company)}`,en:'Your subscription was renewed'},
   title:{ar:'تم التجديد بنجاح',en:'Renewed successfully'},
   lines:[{ar:`تم تجديد اشتراك <b>${company}</b>${data.amountMinor!=null?` بمبلغ <b dir="ltr">${esc(money(data.amountMinor))}</b>`:''}${data.masked?` من البطاقة <span dir="ltr">${esc(oneLine(data.masked))}</span>`:''}.`,en:`<b>${companyEn}</b> was renewed${data.amountMinor!=null?` for <b>${esc(money(data.amountMinor))}</b>`:''}${data.masked?` on card ${esc(oneLine(data.masked))}`:''}.`},
    ...(ends?[{ar:`الاشتراك شغّال لحد <b>${ends}</b>. الإيصال موجود في صفحة الاشتراك.`,en:`Active until <b>${endsEn}</b>. The receipt is on the Subscription page.`}]:[])],
   button:{label:{ar:'الإيصالات',en:'Receipts'},url:APP+'/'}});
  case 'expiring':{
   const diff=Math.round((Date.parse(day(data.endsAt,'en')+' UTC')-Date.parse(day(new Date(),'en')+' UTC'))/86400000),when=diff===1?'بكره':diff===0?'النهارده':`يوم ${ends}`,whenEn=diff===1?'Tomorrow is':diff===0?'Today is':`${endsEn} is`;
   return layout({subject:{ar:`السيستم ${when} آخر يوم ليه: ${oneLine(data.company)}`,en:`${whenEn} the last day of your subscription`},
    title:{ar:`السيستم ${when} هيبقى آخر يوم ليه`.replace('النهارده هيبقى','النهارده'),en:`${whenEn} the last day of your subscription`},
    lines:[{ar:`اشتراك <b>${company}</b> في حضوري بيخلص يوم <b>${ends}</b>.`,en:`The Hodoory subscription of <b>${companyEn}</b> ends on <b>${endsEn}</b>.`},
     {ar:'بعد التاريخ ده معاك <b>يومين بس</b> للدفع، وبعدهم السيستم بيقف عندك وعند الـ HR وكل الموظفين لحد ما تجدّد.',en:'After that date you have <b>only 2 days</b> to pay. Then the system stops for you, HR and all employees until you renew.'}],
    button:{label:{ar:'جدّد الاشتراك',en:'Renew'},url:APP+'/'},note:{ar:'لو جدّدت بالفعل، تجاهل الرسالة دي.',en:'If you already renewed, ignore this message.'}});
  }
  case 'card_failed':return layout({subject:{ar:`تعذّر تجديد اشتراك ${oneLine(data.company)}`,en:'Automatic renewal failed'},
   title:{ar:'التجديد التلقائي ماتمّش',en:'Automatic renewal failed'},
   lines:[{ar:`حاولنا نجدّد اشتراك <b>${company}</b>${data.masked?` من البطاقة <span dir="ltr">${esc(oneLine(data.masked))}</span>`:''}${data.amountMinor!=null?` بمبلغ <b dir="ltr">${esc(money(data.amountMinor))}</b>`:''} والعملية اترفضت.`,en:`We tried to renew <b>${companyEn}</b>${data.masked?` on card ${esc(oneLine(data.masked))}`:''}${data.amountMinor!=null?` for <b>${esc(money(data.amountMinor))}</b>`:''} and it was declined.`},
    {ar:'عشان النظام مايقفش عند الموظفين، جدّد من صفحة الاشتراك ببطاقة تانية أو بعد ما تتأكد من رصيد البطاقة.',en:'So the system does not stop for your employees, renew from the Subscription page with another card or after checking the card balance.'}],
   button:{label:{ar:'جدّد الآن',en:'Renew now'},url:APP+'/'}});
  case 'retention_warning':{
   const stage=Math.min(3,Math.max(1,Number(data.stage)||1)),del=day(data.deleteAt),delEn=day(data.deleteAt,'en'),stop=day(data.stoppedAt),stopEn=day(data.stoppedAt,'en');
   return layout({subject:{ar:`تنبيه ${stage} من 3: بيانات ${oneLine(data.company)} هتتحذف يوم ${del}`,en:`Notice ${stage} of 3: ${oneLine(data.company)} data will be deleted on ${delEn}`},
    title:{ar:`تنبيه حذف البيانات (${stage} من 3)`,en:`Data deletion notice (${stage} of 3)`},
    lines:[{ar:`اشتراك <b>${company}</b> متوقف${stop?` من يوم ${stop}`:''}.`,en:`The subscription of <b>${companyEn}</b> has been stopped${stopEn?` since ${stopEn}`:''}.`},
     {ar:`لو ماتجدّدش، <b>كل بيانات الشركة هتتحذف نهائيًا يوم ${del}</b>: الموظفين والحضور والطلبات والرواتب والملفات، ومش هينفع ترجع.`,en:`If you do not renew, <b>all company data will be permanently deleted on ${delEn}</b>: employees, attendance, requests, payroll and files. It cannot be recovered.`},
     {ar:'عشان تحافظ عليها، ادخل بنفس الحساب وجدّد الاشتراك، وكل حاجة هترجع زي ما هي.',en:'To keep it, sign in with the same account and renew; everything comes back as it was.'}],
    button:{label:{ar:'جدّد الاشتراك',en:'Renew'},url:APP+'/'},
    note:stage<3?{ar:`فاضل ${3-stage===1?'تنبيه واحد':'تنبيهين'} قبل الحذف.`,en:`${3-stage} more notice${3-stage>1?'s':''} before deletion.`}:{ar:'ده آخر تنبيه.',en:'This is the last notice.'}});
  }
  case 'test':return layout({subject:{ar:'رسالة تجربة من حضوري',en:'Hodoory test email'},title:{ar:'الإيميلات شغّالة ✓',en:'Email works ✓'},
   lines:[{ar:'دي رسالة تجربة. لو وصلتك يبقى ربط الإيميلات في حضوري شغّال.',en:'This is a test. If you received it, Hodoory email is connected.'}],button:sub});
 }
 return null;
}
// Send through Resend. The idempotency key stops a retry from sending the same row twice.
export async function sendMail(to:string,mail:Mail,key:string,idempotency:string){
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':idempotency},
  body:JSON.stringify({from:mail.from||Deno.env.get('MAIL_FROM')||'حضوري Hodoory <no-reply@hodoory.com>',to:[to],subject:mail.subject,html:mail.html,text:mail.text,...(mail.replyTo||Deno.env.get('MAIL_REPLY_TO')?{reply_to:mail.replyTo||Deno.env.get('MAIL_REPLY_TO')}:{})}),signal:AbortSignal.timeout(15000)});
 const body=await r.json().catch(()=>({}));
 // 422 = the message itself is invalid (bad address): no retry. Anything else (429, 5xx, domain not verified yet) is retried later.
 if(!r.ok)return{ok:false as const,error:String(body?.name||body?.message||'HTTP '+r.status).slice(0,120),final:r.status===422};
 return{ok:true as const,id:String(body?.id||'')};
}
