'use client';
// Employee join-link card (same idea as Dwaami's joinCard): the company's own link
// in large type, copy and WhatsApp buttons, a warning not to send the plain app
// address, and the four steps an employee follows.
import{useRef}from'react';
import{AlertTriangle,Copy,Link2,MessageCircle}from'lucide-react';
import type{Lang}from'../lib/types';

export default function JoinCard({link,lang,company,compact=false,onMessage}:{link:string;lang:Lang;company:string;compact?:boolean;onMessage:(text:string)=>void}){
  const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,field=useRef<HTMLInputElement>(null);
  async function copy(){
    try{if(!navigator.clipboard?.writeText)throw Error('NO_CLIPBOARD');await navigator.clipboard.writeText(link);onMessage(say('اتنسخ رابط الموظفين. ابعته لفريقك.','Employee link copied. Send it to your team.'))}
    catch{field.current?.focus();field.current?.select();onMessage(say('الرابط متحدد؛ اختار «نسخ» من المتصفح.','The link is selected. Use your browser’s Copy action.'))}
  }
  const text=say(`أهلًا 👋\nده رابط دخول الموظفين على حضوري الخاص بـ ${company}:\n${link}\n\n1) افتح الرابط\n2) اختار «تفعيل حساب جديد» واكتب نفس الإيميل اللي الإدارة سجّلته\n3) أكّد الإيميل من الرسالة اللي هتوصلك، واختار كلمة مرور\n4) بعد كده ادخل من نفس الرابط دايمًا`,`Hi 👋\nThis is the employee sign-in link for ${company} on Hodoory:\n${link}\n\n1) Open the link\n2) Choose “Activate a new account” and enter the same email the company registered\n3) Confirm the email you receive and pick a password\n4) Always sign in from this link`);
  const wa='https://wa.me/?text='+encodeURIComponent(text);
  if(compact)return <section className="join-card compact"aria-label={say('رابط الموظفين','Employee link')}>
    <Link2 size={18}aria-hidden="true"/><div><strong>{say('رابط الموظفين','Employee link')}</strong><bdi dir="ltr">{link.replace(/^https?:\/\//,'')}</bdi></div>
    <button type="button"className="button small"onClick={()=>void copy()}><Copy size={15}aria-hidden="true"/>{say('نسخ','Copy')}</button>
    <a className="button small join-wa"href={wa}target="_blank"rel="noopener noreferrer"><MessageCircle size={15}aria-hidden="true"/>{say('واتساب','WhatsApp')}</a>
    <input ref={field}className="company-link-fallback"readOnly value={link}aria-label={say('رابط الموظفين للنسخ','Employee link for copying')}/>
  </section>;
  return <section className="join-card"aria-labelledby="join-card-title">
    <div className="join-card-head"><span className="join-card-icon"><Link2 size={20}aria-hidden="true"/></span><div><h3 id="join-card-title">{say('رابط الموظفين (رابط شركتك)','Employee link (your company link)')}</h3><p>{say('ده الرابط اللي الموظفين بيفعّلوا منه حساباتهم ويدخلوا منه كل يوم.','Employees activate their accounts and sign in every day from this link.')}</p></div></div>
    <bdi className="join-card-link"dir="ltr">{link.replace(/^https?:\/\//,'')}</bdi>
    <input ref={field}className="company-link-fallback"readOnly value={link}aria-label={say('رابط الموظفين للنسخ','Employee link for copying')}/>
    <div className="join-card-actions"><button type="button"className="button primary"onClick={()=>void copy()}><Copy size={16}aria-hidden="true"/>{say('نسخ رابط الموظفين','Copy employee link')}</button><a className="button join-wa"href={wa}target="_blank"rel="noopener noreferrer"><MessageCircle size={16}aria-hidden="true"/>{say('إرسال عبر واتساب','Send via WhatsApp')}</a></div>
    <p className="join-card-warn"><AlertTriangle size={16}aria-hidden="true"/>{say('ماتبعتش للموظفين app.hodoory.com العادي. الرابط ده بس هو اللي بيعرّفهم بشركتك.','Do not send employees the plain app.hodoory.com address. Only this link identifies your company.')}</p>
    <ol className="join-card-steps">
      <li>{say('أضف الموظف من «الموظفين» بإيميله','Add the employee in “Employees” with their email')}</li>
      <li>{say('ابعتله الرابط ده (نسخ أو واتساب)','Send them this link (copy or WhatsApp)')}</li>
      <li>{say('يختار «تفعيل حساب جديد» بنفس الإيميل، ويأكّد الإيميل من الرسالة اللي توصله، ويحط كلمة مرور','They choose “Activate a new account” with the same email, confirm it from the email they receive, and set a password')}</li>
      <li>{say('بعد كده يدخل من نفس الرابط دايمًا، ويقدر يثبّته على موبايله','From then on they sign in from the same link and can install it on their phone')}</li>
    </ol>
  </section>;
}
