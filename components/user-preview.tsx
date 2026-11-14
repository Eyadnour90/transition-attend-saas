'use client';
import{useEffect,useState}from'react';import Workspace from'./workspace';import{setPreviewContext}from'../lib/client';import{validCompanyId,companyPath}from'../lib/company-portal';
export default function UserPreview(){const[name,setName]=useState('');const[context,setContext]=useState<{tenant:string;employee:string}|null>(null),[error,setError]=useState(false);
 useEffect(()=>{const q=new URLSearchParams(location.search),tenant=q.get('id')||'',employee=q.get('employee')||'';if(!validCompanyId(tenant)||!validCompanyId(employee)){setError(true);return}const named=(event:Event)=>setName((event as CustomEvent<string>).detail);window.addEventListener('hodoory-preview-name',named);setPreviewContext({tenant,employee});setContext({tenant,employee});return()=>{setPreviewContext(null);window.removeEventListener('hodoory-preview-name',named)}},[]);
 if(error)return <p role="alert">رابط المعاينة غير صالح / Invalid preview link</p>;if(!context)return <p>جاري فتح المعاينة… / Loading preview…</p>;
 return <><div className="user-preview-banner"role="status"><strong>أنت تعاين حساب: {name||'…'} · للمشاهدة فقط / Read-only preview</strong><a className="button"href={companyPath(context.tenant)}>الخروج من المعاينة / Exit preview</a></div><Workspace review={false}tenantId={context.tenant}/></>;
}
