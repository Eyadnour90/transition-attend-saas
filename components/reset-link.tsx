'use client';
import{useState}from'react';
import{KeyRound,Copy,Check,LoaderCircle,MessageCircle}from'lucide-react';
import type{Employee,Lang,Snapshot}from'../lib/types';
import{getClient}from'../lib/client';

// Owner/HR: a one-hour password link for one employee, sent by them on WhatsApp.
// No e-mail is sent (so a big company can't flood the mail server).
export function canSendResetLink(state:Snapshot,employee:Employee|undefined,review:boolean){
 if(review||!employee||!employee.active||employee.id===state.me.employeeId)return false;
 const r=state.me.role;
 if(r==='owner'||r==='platform_owner')return true;
 return r==='hr'&&(employee.role==='employee'||employee.role==='manager');
}

const ERR:Record<string,[string,string]>={
 RATE_LIMITED:['عملت روابط كتير في الساعة دي. استنى شوية وجرّب تاني.','Too many links this hour. Try again later.'],
 NO_ACCOUNT:['الموظف ده لسه مافعّلش حسابه. ابعت له رابط الشركة يفعّل منه الأول.','This employee has not activated an account yet. Send them the company link to activate first.'],
 EMPLOYEE_INACTIVE:['الموظف ده موقوف.','This employee is inactive.'],
 FORBIDDEN:['مالكش صلاحية تعمل رابط للحساب ده.','You cannot create a link for this account.'],
};

// compact: a small button for the employees table; the link then opens in a box over the page.
export default function ResetLink({state,employee,lang,compact=false}:{state:Snapshot;employee:Employee;lang:Lang;compact?:boolean}){
 const ar=lang==='ar',say=(a:string,e:string)=>ar?a:e;
 const[busy,setBusy]=useState(false),[link,setLink]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 async function make(){
  setBusy(true);setError('');setCopied(false);
  try{
   const c=getClient();if(!c)throw Error('NOT_CONNECTED');
   const r=await c.functions.invoke('reset-link',{body:{tenantId:state.company.id,employeeId:employee.id}});
   let code='';if(r.error){try{code=(await (r.error as{context?:Response}).context?.json())?.error||''}catch{code=''}throw Error(code||'LINK_FAILED')}
   if(!r.data?.url)throw Error('LINK_FAILED');setLink(r.data.url);
  }catch(e){const code=e instanceof Error?e.message:'';const m=ERR[code];setError(m?say(m[0],m[1]):say('ماقدرناش نعمل الرابط دلوقتي. جرّب تاني.','Could not create the link. Try again.'))}
  finally{setBusy(false)}
 }
 const message=say(`أهلًا ${employee.name}، ده رابط تغيير كلمة المرور بتاعك في حضوري. افتحه واكتب كلمة المرور الجديدة مرتين. الرابط شغّال ساعة ولمرة واحدة:\n${link}`,`Hi ${employee.name}, here is your Hodoory password change link. Open it and enter your new password twice. It works once, for one hour:\n${link}`);
 const close=()=>{setLink('');setCopied(false);setError('')};
 return <div className={compact?'reset-link compact':'reset-link'}>
  {(!link||compact)&&<button type="button"className={compact?'button small':'button'}disabled={busy}onClick={()=>void make()}>{busy?<LoaderCircle size={16}className="spin"/>:<KeyRound size={16}/>}{compact?say('رابط الباسورد','Password link'):say('رابط تغيير كلمة المرور','Password change link')}</button>}
  {link&&<div className={compact?'reset-link-layer':''}onClick={compact?e=>{if(e.target===e.currentTarget)close()}:undefined}><div className="reset-link-box"role="status">
   <p>{say(`الرابط ده لـ ${employee.name} بس، وشغّال ساعة ولمرة واحدة. ابعته له على واتساب.`,`This link is for ${employee.name} only. It works once, for one hour. Send it on WhatsApp.`)}</p>
   <input readOnly value={link}aria-label={say('رابط تغيير كلمة المرور','Password change link')}onFocus={e=>e.currentTarget.select()}/>
   <div className="reset-link-actions">
    <button type="button"className="button"onClick={()=>{void navigator.clipboard?.writeText(link).then(()=>setCopied(true)).catch(()=>{})}}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?say('اتنسخ','Copied'):say('نسخ الرابط','Copy link')}</button>
    <a className="button primary"href={'https://wa.me/?text='+encodeURIComponent(message)}target="_blank"rel="noopener noreferrer"><MessageCircle size={16}/>{say('ابعت على واتساب','Send on WhatsApp')}</a>
    <button type="button"className="text-button"onClick={close}>{say('قفل','Close')}</button>
   </div>
  </div></div>}
  {error&&(compact?<div className="reset-link-layer"onClick={e=>{if(e.target===e.currentTarget)close()}}><div className="reset-link-box"role="alert"><p className="form-error">{error}</p><button type="button"className="text-button"onClick={close}>{say('قفل','Close')}</button></div></div>:<p className="form-error"role="alert">{error}</p>)}
 </div>;
}
