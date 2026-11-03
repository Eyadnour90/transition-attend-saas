'use client';
import{RunnerMark}from'../../../components/brand';
import{useEffect,useState,useRef}from'react';
import{readRequest}from'../../../lib/read-request';
import AppActions from'../../../components/app-actions';
import{getClient}from'../../../lib/client';
import{companyPath,takeCompanyReturn}from'../../../lib/company-portal';
export default function Callback(){const[message,setMessage]=useState('جاري تأكيد الحساب… / Confirming your account…'),started=useRef(false);useEffect(()=>{if(started.current)return;started.current=true;const c=getClient();if(!c){setMessage('الاتصال غير جاهز / Connection unavailable');return}const params=new URLSearchParams(location.search),code=params.get('code'),recovery=params.get('recovery')==='1';(async()=>{
  const initialized=await c.auth.initialize();if(initialized.error)throw initialized.error;const initial=await c.auth.getSession();if(initial.error)throw initial.error;let session=initial.data.session;
  if(code&&!session){const result=await c.auth.exchangeCodeForSession(code);if(result.error)throw result.error;session=result.data.session}
  if(!session)throw Error('NO_SESSION');
  const target=takeCompanyReturn();let company=target?.id||'';
  if(!company){const routes=await c.rpc('hodoory_employee_routes');if(!routes.error&&routes.data?.length===1)company=routes.data[0].id;else if(!routes.error&&routes.data?.length>1){location.replace('/company/'+(recovery?'?mode=recovery':''));return}}
  if(company){if(!recovery){const claimed=await c.rpc('hodoory_employee_claim',{p_tenant:company,p_name:target?.name||null});if(claimed.error){location.replace(companyPath(company));return}}location.replace(companyPath(company,recovery));return}
  location.replace(recovery?'/account/recovery/':'/');
})().catch(()=>setMessage('تعذر تأكيد الحساب. اطلب رابطًا جديدًا من صفحة شركتك. / Unable to confirm. Request a new link from your company page.'))},[]);return <main className="auth-page"><section className="auth-box"><AppActions lang="ar"device={false}onRefresh={async()=>{const result=await readRequest(()=>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');return c.auth.getUser()});if(result?.error)throw result.error}}/><div className="brand-empty-mark"><RunnerMark/></div><p>{message}</p></section></main>}
