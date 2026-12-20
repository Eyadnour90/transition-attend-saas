'use client';
// "Change your temporary password" bar. Shown while the signed-in account has
// user_metadata.must_change_password === true (set when an account is created with a temporary password).
import{useCallback,useEffect,useState}from'react';
import{KeyRound,LoaderCircle,X}from'lucide-react';
import NewPassword from'./new-password';
import{getClient}from'../lib/client';
import{strongPassword}from'../lib/password-rules';
import type{Lang}from'../lib/types';

export default function TempPasswordBar({lang,onMessage}:{lang:Lang;onMessage:(m:string)=>void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b;
 const[email,setEmail]=useState(''),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[valid,setValid]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let alive=true;const c=getClient();if(!c)return;void c.auth.getUser().then(({data})=>{const u=data.user;if(alive&&u?.email&&u.user_metadata?.must_change_password===true)setEmail(u.email)}).catch(()=>{});return()=>{alive=false}},[]);
 const close=useCallback(()=>{if(!busy){setOpen(false);setError('')}},[busy]);
 useEffect(()=>{if(!open)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};addEventListener('keydown',key);return()=>removeEventListener('keydown',key)},[open,close]);
 if(!email)return null;
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget),current=String(f.get('current')||''),next=String(f.get('password')||'');setError('');
  if(next!==String(f.get('confirm')||'')){setError(say('الكلمتين مش متطابقتين.','The passwords do not match.'));return}
  if(!strongPassword(next)){setError(say('كلمة المرور الجديدة مش مطابقة للشروط.','The new password does not meet the rules.'));return}
  if(next===current){setError(say('اختار كلمة مرور جديدة غير المؤقتة.','Choose a new password, not the temporary one.'));return}
  const c=getClient();if(!c)return;setBusy(true);
  try{
   // Confirm the temporary password first, so an open session alone cannot change it.
   const check=await c.auth.signInWithPassword({email,password:current});
   if(check.error){setError(say('كلمة المرور الحالية غير صحيحة.','The current password is incorrect.'));return}
   const done=await c.auth.updateUser({password:next,data:{must_change_password:false}});
   if(done.error){setError(say('تعذر تغيير كلمة المرور. حاول تاني.','Unable to change the password. Try again.'));return}
   setOpen(false);setEmail('');onMessage(say('اتغيّرت كلمة المرور. استخدم الجديدة من هنا ورايح.','Password changed. Use the new one from now on.'));
  }catch{setError(say('تعذر الاتصال. حاول تاني.','Connection problem. Try again.'))}finally{setBusy(false)}}
 return <>
  <div className="temp-pw-bar"role="status"><KeyRound size={16}aria-hidden="true"/><span>{say('بتستخدم كلمة مرور مؤقتة. غيّرها دلوقتي عشان تأمّن حسابك.','You are using a temporary password. Change it now to secure your account.')}</span><button type="button"className="button small primary"onClick={()=>setOpen(true)}>{say('غيّر كلمة المرور','Change password')}</button></div>
  {open&&<div className="sub-overlay"role="dialog"aria-modal="true"aria-labelledby="temp-pw-title"onClick={e=>{if(e.target===e.currentTarget)close()}}><form className="sub-dialog"onSubmit={submit}>
   <button type="button"className="sub-close"aria-label={say('إغلاق','Close')}onClick={close}disabled={busy}><X size={18}/></button>
   <h2 id="temp-pw-title">{say('غيّر كلمة المرور المؤقتة','Change your temporary password')}</h2>
   <label className="field"><span>{say('كلمة المرور الحالية (المؤقتة)','Current (temporary) password')}</span><input name="current"type="password"required autoComplete="current-password"maxLength={128}/></label>
   <NewPassword lang={lang}label={say('كلمة المرور الجديدة','New password')}confirmLabel={say('تأكيد كلمة المرور الجديدة','Confirm the new password')}onValid={setValid}/>
   {error&&<p className="form-error"role="alert">{error}</p>}
   <div className="sub-actions"><button type="button"className="button"onClick={close}disabled={busy}>{say('بعدين','Later')}</button><button className="button primary"disabled={busy||!valid}>{busy&&<LoaderCircle size={16}className="spin"/>}{say('حفظ كلمة المرور','Save password')}</button></div>
  </form></div>}
 </>;
}
