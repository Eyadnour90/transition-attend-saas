'use client';
// Password + confirmation with a live checklist. The parent keeps its submit button disabled until onValid(true).
import{useEffect,useId,useState}from'react';
import{Check,Eye,EyeOff}from'lucide-react';
import{PASSWORD_MAX_BYTES,PASSWORD_RULES,passwordProblem}from'../lib/password-rules';
import type{Lang}from'../lib/types';
export default function NewPassword({lang,name='password',confirmName='confirm',label,confirmLabel,variant='field',onValid}:{lang:Lang;name?:string;confirmName?:string;label?:string;confirmLabel?:string;variant?:'field'|'entry';onValid:(ok:boolean)=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,id=useId(),[pw,setPw]=useState(''),[confirm,setConfirm]=useState(''),[visible,setVisible]=useState(false);
 const tooLong=new TextEncoder().encode(pw).length>PASSWORD_MAX_BYTES,match=pw.length>0&&pw===confirm,ok=passwordProblem(pw)===null&&match;
 useEffect(()=>{onValid(ok)},[ok,onValid]);
 const wrap=variant==='entry'?'entry-field':'field',action=visible?say('إخفاء','Hide'):say('إظهار','Show');
 const input=(n:string,v:string,set:(x:string)=>void,l:string,first:boolean)=><div className={wrap}><label htmlFor={id+n}>{l}</label><div className="password-control"><input id={id+n}name={n}type={visible?'text':'password'}required autoComplete="new-password"maxLength={128}value={v}onChange={e=>set(e.target.value)}aria-describedby={id+'rules'}/>{first&&<button type="button"className="password-toggle"aria-label={action+' '+l}aria-pressed={visible}onClick={()=>setVisible(x=>!x)}>{visible?<EyeOff size={18}aria-hidden="true"/>:<Eye size={18}aria-hidden="true"/>}<span>{action}</span></button>}</div></div>;
 return <div className="new-password">
  {input(name,pw,setPw,label||say('كلمة المرور','Password'),true)}
  {input(confirmName,confirm,setConfirm,confirmLabel||say('تأكيد كلمة المرور','Confirm password'),false)}
  <ul className="pw-rules"id={id+'rules'}aria-live="polite">
   {PASSWORD_RULES.map(r=>{const done=r.test(pw);return <li key={r.id}className={done?'done':''}><span className="pw-dot"aria-hidden="true">{done&&<Check size={11}strokeWidth={3}/>}</span>{ar?r.ar:r.en}<span className="sr-only">{done?say(' (تم)',' (done)'):''}</span></li>})}
   <li className={match?'done':''}><span className="pw-dot"aria-hidden="true">{match&&<Check size={11}strokeWidth={3}/>}</span>{say('الكلمتين متطابقتين','Both passwords match')}<span className="sr-only">{match?say(' (تم)',' (done)'):''}</span></li>
  </ul>
  {tooLong&&<p className="pw-warn"role="alert">{say('كلمة المرور طويلة جدًا (أقصى حد 72 حرف إنجليزي).','The password is too long (72 English characters at most).')}</p>}
 </div>;
}
