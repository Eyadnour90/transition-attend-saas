'use client';
import{requestRecovery,requireCompanyRecovery}from'../lib/account-entry';
import{signInWithTransition}from'../lib/transition';

import{useEffect,useRef,useState}from'react';
import{Globe,LoaderCircle,Building2}from'lucide-react';
import Workspace from'./workspace';
import Brand,{BrowserBrand}from'./brand';
import AppActions from'./app-actions';
import NewPassword from'./new-password';
import{strongPassword}from'../lib/password-rules';
import{readRequest}from'../lib/read-request';
import{getClient}from'../lib/client';
import{companyPath,saveCompanyReturn,validCompanyId,slugFromPath,companyHomePath,companyManifest,rememberCompanyHome,type CompanyBrand}from'../lib/company-portal';
import type{Lang}from'../lib/types';

import {Gate,verify} from './devices';
export default function CompanyPortal(){
 const [binding,setBinding]=useState<{user:string;initial:Awaited<ReturnType<typeof verify>>}>();
  const[lang,setLang]=useState<Lang>('ar'),[id,setId]=useState(''),[brand,setBrand]=useState<CompanyBrand|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[passwordOk,setPasswordOk]=useState(false),[open,setOpen]=useState(false),[mode,setMode]=useState<'login'|'activate'|'reset'|'recovery'>('login'),[error,setError]=useState(''),[message,setMessage]=useState(''),[choices,setChoices]=useState<{id:string;name:string}[]>([]);
  const say=(ar:string,en:string)=>lang==='ar'?ar:en;
  async function refreshPortal(){const client=getClient();if(!client)throw Error('NOT_CONNECTED');if(id){const result=await readRequest(signal=>client.functions.invoke('company-portal',{body:{action:'branding',tenantId:id},signal}));if(result.error||!result.data?.id)throw Error('COMPANY_NOT_FOUND');setBrand(result.data);setError('')}else{const result=await readRequest(signal=>client.rpc('hodoory_employee_routes').abortSignal(signal));if(result.error)throw result.error;setChoices(result.data||[])}}
  const [reconnecting,setReconnecting]=useState(false);
  async function claim(tenantId:string,name?:string,current=()=>true){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.auth.getUser();if(error)throw error;if(!data.user?.email_confirmed_at)throw Error('VERIFY_EMAIL_FIRST');const result=await c.rpc('hodoory_employee_claim',{p_tenant:tenantId,p_name:name||null});if(result.error)throw result.error;const initial=await verify(tenantId,data.user.id);if(!current())return;
    try{localStorage.setItem('hodoory-company-last',tenantId)}catch{}
    setReconnecting(false);
    if(initial.state==='open'){setBinding(undefined);setOpen(true)}
    else{setOpen(false);setBinding({user:data.user.id,initial})}setError('');}
  const resetToken=useRef('');
  useEffect(()=>{
    let active=true;const client=getClient(),params=new URLSearchParams(location.search),slug=slugFromPath(location.pathname),recover=params.get('mode')==='recovery'||!!params.get('reset');let tenant=params.get('id')||'';const linkToken=params.get('reset')||'';if(linkToken){resetToken.current=linkToken;params.delete('reset');history.replaceState(null,'',location.pathname+(params.toString()?'?'+params.toString():''))}
    if('serviceWorker'in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{});const saved=localStorage.getItem('attend-lang');if(saved==='en')setLang('en');if(recover)setMode('recovery');
    async function load(){try{
      if(!client)throw Error('NOT_CONNECTED');
      // Opened as /<company-link>: find the company, and show its current link if an old one was used.
      if(!tenant&&slug){const found=await client.rpc('hodoory_company_slug',{p_slug:slug});if(found.error||!found.data?.id)throw Error('COMPANY_NOT_FOUND');tenant=String(found.data.id);if(found.data.slug&&found.data.slug!==slug)history.replaceState(null,'','/'+found.data.slug+location.search)}
      if(active)setId(tenant);
      if(!tenant){const routes=await client.rpc('hodoory_employee_routes');if(routes.error)throw routes.error;if(active)setChoices(routes.data||[]);return}
      if(!validCompanyId(tenant))throw Error('COMPANY_NOT_FOUND');
      const result=await readRequest(signal=>client.functions.invoke('company-portal',{body:{action:'branding',tenantId:tenant},signal}));if(result.error||!result.data?.id)throw Error('COMPANY_NOT_FOUND');if(!active)return;setBrand(result.data);
      const{data}=await client.auth.getSession();if(!active)return;
      if(data.session&&!recover){try{await claim(tenant)}catch{if(active)setError(say('حسابك غير مضاف أو غير مفعّل في الشركة دي. تواصل مع مسؤول الشركة.','Your account is not active in this company. Contact its administrator.'))}}
    }catch{if(active)setError(say('تعذر فتح رابط الشركة. راجع الرابط أو حاول مرة أخرى.','Unable to open this company link. Check it or try again.'))}finally{if(active)setLoading(false)}}
    void load();const sub=client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){setBinding(undefined);setReconnecting(false);setOpen(false);setMode('login')}}).data.subscription;
    return()=>{active=false;sub?.unsubscribe()};
  },[]);
  // Download/install from this page installs the company's own link; once signed in, the installed app always reopens it.
  useEffect(()=>{if(!id)return;const home=companyHomePath(location.pathname,location.search);companyManifest(home,brand?.name||'');if(open)rememberCompanyHome(home)},[id,brand?.name,open]);
  useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';try{localStorage.setItem('attend-lang',lang)}catch{}},[lang]);
  useEffect(()=>{
    if(!open||!id)return;
    let active=true,running=false,timer:ReturnType<typeof setTimeout>;
    async function recheck(){
      if(!active||running)return;
      clearTimeout(timer);
      let delay=60000;
      if(document.visibilityState==='visible'){
        running=true;
        try{await claim(id,undefined,()=>active)}
        catch(err){
          if(!active)return;
          const failure=err as {status?:number;message?:string;name?:string;code?:string};
          const denied=failure.status===401||failure.status===403||failure.name==='AuthSessionMissingError'||failure.code==='42501'||
            ['VERIFY_EMAIL_FIRST','EMPLOYEE_NOT_ALLOWED','INVALID_EMPLOYEE','EMAIL_ALREADY_LINKED','FORBIDDEN','SESSION_REVOKED'].includes(failure.message||'');
          if(denied){
            setBinding(undefined);setReconnecting(false);setOpen(false);
            setError(say('تعذّر تأكيد صلاحية دخولك. سجّل الدخول مجددًا أو راجع مسؤول الشركة.','Access could not be confirmed. Sign in again or contact your administrator.'));
            return;
          }
          setReconnecting(true);delay=5000;
        }finally{running=false}
      }
      if(active)timer=setTimeout(recheck,delay);
    }
    timer=setTimeout(recheck,60000);
    window.addEventListener('online',recheck);
    return()=>{active=false;clearTimeout(timer);window.removeEventListener('online',recheck)};
  },[open,id,lang]);
  async function submit(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(busy||!brand)return;const d=Object.fromEntries(new FormData(event.currentTarget)),email=String(d.email||'').trim().toLowerCase(),name=String(d.name||'').trim(),c=getClient();setBusy(true);setError('');setMessage('');try{
    if(!c)throw Error('NOT_CONNECTED');
    if(mode==='recovery'){
      if(d.password!==d.confirm)throw Error('PASSWORD_MISMATCH');if(!strongPassword(String(d.password)))throw Error('WEAK_PASSWORD');if(resetToken.current){const v=await c.auth.verifyOtp({token_hash:resetToken.current,type:'recovery'});if(v.error)throw Error('LINK_EXPIRED');resetToken.current=''}const user=await c.auth.getUser();if(user.error||!user.data.user)throw Error('RECOVERY_REQUIRED');
      await requireCompanyRecovery(c,id);const result=await c.auth.updateUser({password:String(d.password)});if(result.error)throw result.error;history.replaceState(null,'',companyPath(id));setMode('login');await claim(id);return;
    }
    if(mode==='reset'){
      const staff=await c.functions.invoke('company-portal',{body:{action:'recovery',tenantId:id,email}});if(staff.error)throw Error('PORTAL_UNAVAILABLE');
      if(staff.data?.staff){saveCompanyReturn(id);await requestRecovery(email,location.origin,id);}
      setMessage(say('لو إنت مالك الشركة أو من الموارد البشرية، هيوصلك إيميل استعادة من حضوري. لو إنت موظف، اطلب رابط تغيير كلمة المرور من الموارد البشرية.','If you are the company owner or in HR, Hodoory will e-mail you a recovery link. Employees: ask HR for a password change link.'));return;
    }
    const gate=await c.functions.invoke('company-portal',{body:{action:'eligibility',tenantId:id,email}});if(gate.error)throw Error('PORTAL_UNAVAILABLE');
    if(!gate.data?.allowed)throw Error('EMPLOYEE_NOT_ALLOWED');
    if(mode==='activate'){
      if(d.password!==d.confirm)throw Error('PASSWORD_MISMATCH');if(!strongPassword(String(d.password)))throw Error('WEAK_PASSWORD');if(name.length<1||name.length>100)throw Error('INVALID_NAME');saveCompanyReturn(id,name);
      const result=await c.auth.signUp({email,password:String(d.password),options:{emailRedirectTo:location.origin+'/auth/callback/',data:{display_name:name}}});if(result.error)throw result.error;
      if(result.data.session){await claim(id,name);return}
      setMessage(say('راجع بريدك وأكّد ملكية الإيميل لإكمال التفعيل. لو عندك حساب بالفعل، استخدم تسجيل الدخول أو نسيت كلمة المرور.','Check your inbox and confirm your email to finish activation. If you already have an account, sign in or reset your password.'));return;
    }
    const result=await signInWithTransition(c,email,String(d.password));if(result.error)throw result.error;await claim(id);
  }catch(reason){const code=reason instanceof Error?reason.message:String((reason as{message?:string})?.message||'');setError(code==='LINK_EXPIRED'?say('الرابط ده انتهى (صالح ساعة ولمرة واحدة). اطلب رابط جديد من الموارد البشرية.','This link has expired (it works once, for one hour). Ask HR for a new link.'):code==='EMPLOYEE_NOT_ALLOWED'?say('الإيميل ده مش مضاف للشركة أو حساب الموظف معطّل. راجع الأدمن.','This email is not listed or the employee is inactive. Contact your administrator.'):code==='PASSWORD_MISMATCH'?say('كلمتا المرور غير متطابقتين.','Passwords do not match.'):code==='WEAK_PASSWORD'?say('كلمة المرور لازم تكون 10 أحرف على الأقل وفيها حرف كبير وحرف صغير بالإنجليزي ورقم ورمز.','The password needs at least 10 characters with an uppercase letter, a lowercase letter, a number and a symbol.'):code==='VERIFY_EMAIL_FIRST'?say('أكّد إيميلك من الرسالة أولًا، وبعدها سجّل دخولك.','Confirm your email first, then sign in.'):say('تعذر إكمال الخطوة. راجع البيانات أو رابط الاستعادة وحاول مرة أخرى.','Unable to complete this step. Check your details or recovery link and retry.'))}finally{setBusy(false)}}
  if(open)return <><div style={{display:'contents'}} inert={reconnecting}><Workspace review={false}tenantId={id}/></div>
    {reconnecting&&<div role="status" style={{position:'fixed',inset:0,zIndex:2147483647,display:'grid',placeItems:'center',background:'#fcfaf4',padding:24}}>{say('جاري استعادة الاتصال والتحقق من الحساب. سيعود النموذج تلقائيًا.','Reconnecting and verifying access. Your form will resume automatically.')}</div>}</>;
  if(binding)return <Gate {...binding} t={id} ar={lang==='ar'} open={()=>{setBinding(undefined);setOpen(true)}}/>;
  const title=mode==='activate'?say('تفعيل حساب جديد','Activate your account'):mode==='reset'?say('نسيت كلمة المرور؟','Forgot your password?'):mode==='recovery'?say('اختار كلمة مرور جديدة','Choose a new password'):say('أهلًا بعودتك','Welcome back');
  return <main className={'company-portal theme-'+(brand?.theme||'gold')}dir={lang==='ar'?'rtl':'ltr'}><BrowserBrand name={brand?.name||say('مساحة الشركة','Company workspace')}logo={brand?.logo||''}/><header className="company-entry-header"><Brand name={brand?.name||say('مساحة الشركة','Company workspace')}logo={brand?.logo||''}/><button className="language-toggle"onClick={()=>setLang(lang==='ar'?'en':'ar')}><Globe size={16}/>{lang==='ar'?'English':'عربي'}</button></header><AppActions compact lang={lang}onInstall={()=>{if(brand)localStorage.setItem('hodoory-company-last',brand.id)}}onBack={()=>{if(mode!=='login'){if(mode==='recovery')history.replaceState(null,'',companyPath(id));setMode('login');setError('');setMessage('')}else if(!id)location.assign('/');else setMessage(say('أنت في صفحة الدخول الخاصة بشركتك.','You are on your company sign-in page.'))}}onRefresh={refreshPortal}/><section className="company-entry-card">
    {loading?<div className="company-entry-loading"><LoaderCircle className="spin"/><p>{say('جاري فتح مساحة شركتك…','Opening your company workspace…')}</p></div>:<>
      <div className="company-entry-brand"><Brand name={brand?.name||say('مساحة الشركة','Company workspace')}logo={brand?.logo||''}/><h1>{brand?.name||say('مساحة الشركة','Company workspace')}</h1><p>{say('الحضور، الطلبات وشغلك اليومي.','Attendance, requests and your working day.')}</p></div>
      {!id&&!error&&!choices.length&&<p role="status">{say('افتح رابط شركتك المباشر من مسؤول الموارد البشرية، أو اطلب منه إرساله لك.','Open your company’s direct link or ask HR to send it to you.')}</p>}
      {!id&&choices.length>0?<div className="company-choice-list">{choices.map(co=><a className="button"key={co.id}href={companyPath(co.id,mode==='recovery')}>{co.name}</a>)}</div>:brand&&<>
      {mode!=='recovery'&&<nav className="company-entry-tabs"><button className={mode==='login'?'selected':''}onClick={()=>{setMode('login');setError('');setMessage('')}}>{say('تسجيل الدخول','Sign in')}</button><button className={mode==='activate'?'selected':''}onClick={()=>{setMode('activate');setError('');setMessage('')}}>{say('تفعيل حساب جديد','Activate account')}</button></nav>}
      <h2>{title}</h2><form onSubmit={submit}key={mode}>
      {mode!=='recovery'&&<label className="field">{say('الإيميل المسجّل عند شركتك','Your company-listed email')}<input name="email"type="email"required maxLength={254}autoComplete="email"/></label>}
      {mode==='activate'&&<label className="field">{say('الاسم بالكامل','Full name')}<input name="name"required maxLength={100}autoComplete="name"/></label>}
      {mode==='login'&&<label className="field">{say('كلمة المرور','Password')}<input name="password"type="password"required minLength={1}autoComplete="current-password"/></label>}
      {(mode==='activate'||mode==='recovery')&&<NewPassword key={mode}lang={lang}onValid={setPasswordOk}/>}
      {error&&<p className="form-error"role="alert">{error}</p>}{message&&<p className="entry-message"role="status">{message}</p>}
      <button className="button primary"disabled={busy||((mode==='activate'||mode==='recovery')&&!passwordOk)}>{busy&&<LoaderCircle size={17}className="spin"/>}{mode==='activate'?say('تفعيل الحساب','Activate account'):mode==='reset'?say('إرسال رابط الاستعادة','Send recovery link'):mode==='recovery'?say('حفظ والدخول','Save and sign in'):say('الدخول للسيستم','Open workspace')}</button></form>
      {mode==='login'&&<button className="text-button"onClick={()=>{setMode('reset');setError('');setMessage('')}}>{say('نسيت كلمة المرور؟','Forgot your password?')}</button>}
      {mode==='reset'&&<button className="text-button"onClick={()=>{setMode('login');setError('');setMessage('')}}>{say('الرجوع لتسجيل الدخول','Back to sign in')}</button>}
      {mode==='activate'&&<p className="company-entry-note">{say('التفعيل للإيميلات اللي أضافها مسؤول شركتك فقط. هنأكد ملكية بريدك قبل فتح الحساب.','Only emails added by your company administrator can activate. Email verification is required.')}</p>}
      </>}
      {!brand&&error&&<p className="form-error"role="alert">{error}</p>}
    </>}
  </section><footer className="company-entry-footer">Developed by <b>Transition</b></footer></main>;
}

