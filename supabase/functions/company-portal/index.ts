import{admin,cors,response,url}from'../_shared/runtime.ts';
import{managedClientIp}from'../_shared/tour-handler.ts';
import{files}from'../_shared/files.ts';
Deno.serve(async request=>{
  if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
  if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
  if(cors(request)['Access-Control-Allow-Origin']==='null')return response(request,{error:'ORIGIN_NOT_ALLOWED'},403);
  try{
    if(Number(request.headers.get('content-length')||0)>2048)return response(request,{error:'INVALID_INPUT'},400);
    const raw=await request.text();if(raw.length>2048)return response(request,{error:'INVALID_INPUT'},400);
    const body=JSON.parse(raw),id=String(body.tenantId||''),action=String(body.action||'branding');
    if(action!=='subscriber'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!['branding','eligibility','subscriber','recovery'].includes(action))return response(request,{error:'INVALID_INPUT'},400);
    const email=action==='eligibility'||action==='subscriber'||action==='recovery'?String(body.email||'').trim().toLowerCase():null;
    if(email!==null&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return response(request,{error:'INVALID_INPUT'},400);
    const ip=managedClientIp(request,url());if(!ip)return response(request,{error:'IP_UNAVAILABLE'},503);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('portal:'+ip+':'+Math.floor(Date.now()/60000)));
    const key=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    const client=admin();if(action==='recovery'){const result=await client.rpc('hodoory_portal_recovery',{p_tenant:id,p_email:email,p_rate_key:key});if(result.error)throw result.error;if(result.data?.limited)return response(request,{error:'RATE_LIMITED'},429);if(!result.data)return response(request,{error:'COMPANY_NOT_FOUND'},404);return response(request,{staff:result.data.staff===true})}if(action==='subscriber'){const result=await client.rpc('hodoory_subscriber_lookup',{p_email:email,p_rate_key:key});if(result.error)throw result.error;if(result.data?.limited)return response(request,{error:'RATE_LIMITED'},429);return response(request,{allowed:result.data?.allowed===true})}const{data,error}=await client.rpc('hodoory_portal_lookup',{p_tenant:id,p_email:email,p_rate_key:key});
    if(error)throw error;if(data?.limited)return response(request,{error:'RATE_LIMITED'},429);
    if(!data)return response(request,{error:'COMPANY_NOT_FOUND'},404);
    if(action==='eligibility')return response(request,{allowed:data.allowed===true});
    let logo='';if(data.logo){const signed=await files(client).signedUrl('attend-branding',data.logo,300);logo=signed.data?.signedUrl||'';}
    return response(request,{id:data.id,name:data.name,theme:data.theme,logo});
  }catch{return response(request,{error:'PORTAL_UNAVAILABLE'},503)}
});

