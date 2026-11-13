'use client';
import{RunnerMark}from'../../../components/brand';
import{useEffect,useState,useRef}from'react';
import{readRequest}from'../../../lib/read-request';
import AppActions from'../../../components/app-actions';
import{getClient}from'../../../lib/client';
import{requireCompanyRecovery}from'../../../lib/account-entry';
import{companyPath,takeCompanyReturn,validCompanyId}from'../../../lib/company-portal';
export default function Callback(){const[message,setMessage]=useState('جاري تأكيد الحساب… / Confirming your account…'),started=useRef(false);useEffect(()=>{if(started.current)return;started.current=true;const c=getClient();if(!c){setMessage('الاتصال غير جاهز / Connection unavailable');return}const params=new URLSearchParams(location.search),code=params.get('code'),recovery=params.get('recovery')==='1',scope=params.get('scope'),explicit=params.get('company');(async()=>{
 const initialized=await c.auth.initialize();if(initialized.error)throw initialized.error;
 if(code&&new URLSearchParams(location.search).has('code')){const exchanged=await c.auth.exchangeCodeForSession(code);if(exchanged.error)throw exchanged.error;}
 const actor=await c.auth.getUser();if(actor.error||!actor.data.user)throw Error('NO_SESSION');
 const saved=takeCompanyReturn();
 if(recovery&&scope==='subscriber'){
  const identity=await c.rpc('hodoory_identity');if(identity.error||identity.data?.entry!=='subscriber')throw Error('SUBSCRIBER_NOT_REGISTERED');location.replace('/account/recovery/');return;
 }
 let company=explicit||saved?.id||'';
 if(explicit&&!validCompanyId(explicit))throw Error('COMPANY_NOT_FOUND');
 if(company)await requireCompanyRecovery(c,company);
 else{const routes=await c.rpc('hodoory_employee_routes');if(routes.error)throw routes.error;if(routes.data?.length===1)company=routes.data[0].id;else if(routes.data?.length>1){location.replace('/company/'+(recovery?'?mode=recovery':''));return}}
 if(company){if(!recovery){const claimed=await c.rpc('hodoory_employee_claim',{p_tenant:company,p_name:saved?.name||null});if(claimed.error){location.replace(companyPath(company));return}}location.replace(companyPath(company,recovery));return}
 location.replace(recovery?'/account/recovery/':'/');
})().catch(()=>setMessage('تعذر تأكيد الحساب. اطلب رابطًا جديدًا من صفحة شركتك. / Unable to confirm. Request a new link from your company page.'))},[]);return <main className="auth-page"><section className="auth-box"><AppActions lang="ar"device={false}onRefresh={async()=>{const result=await readRequest(()=>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');return c.auth.getUser()});if(result?.error)throw result.error}}/><div className="brand-empty-mark"><RunnerMark/></div><p>{message}</p></section></main>}
