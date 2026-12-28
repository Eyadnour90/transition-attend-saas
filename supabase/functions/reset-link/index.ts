import{admin,user,response,cors}from'../_shared/runtime.ts';
// Owner/HR: a one-hour password link for one employee, to send them directly (WhatsApp, etc.).
// No e-mail is sent. The link carries a token that is used only when the employee submits the
// new password, so a chat app opening the link for a preview does not use it up.
const APP='https://app.hodoory.com';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  const raw=await request.text();if(raw.length>512)return response(request,{error:'INVALID_INPUT'},400);
  const b=JSON.parse(raw),tenantId=String(b.tenantId||''),employeeId=String(b.employeeId||'');
  if(!UUID.test(tenantId)||!UUID.test(employeeId))return response(request,{error:'INVALID_INPUT'},400);
  const auth=await user(request);
  const target=await auth.client.rpc('hodoory_reset_authorize',{p_tenant:tenantId,p_employee:employeeId});
  if(target.error)return response(request,{error:(target.error.message.match(/[A-Z_]{5,}/)||['FORBIDDEN'])[0]},403);
  const link=await admin().auth.admin.generateLink({type:'recovery',email:target.data.email});
  const token=link.data?.properties?.hashed_token;if(link.error||!token)return response(request,{error:'LINK_FAILED'},500);
  const slug=String(target.data.slug||'');
  const path=/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)?'/'+slug:'/company/';
  const query=new URLSearchParams(path==='/company/'?{id:tenantId,reset:token}:{reset:token});
  return response(request,{url:APP+path+'?'+query.toString(),name:target.data.name||''});
 }catch(e){const un=e instanceof Error&&e.message==='UNAUTHENTICATED';return response(request,{error:un?'UNAUTHENTICATED':'LINK_FAILED'},un?401:500)}
});
