import{admin,user,response,cors}from'../_shared/runtime.ts';
// Support desk: the platform owner invites a new support agent by email. The invite link opens
// support.hodoory.com/desk/, where the agent sets a password. Existing accounts are added by
// public.hodoory_desk('agent_add') directly and never reach this function.
const DESK=Deno.env.get('DESK_URL')||'https://support.hodoory.com/desk/';
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  const raw=await request.text();if(raw.length>1024)return response(request,{error:'INVALID_INPUT'},400);
  const b=JSON.parse(raw),email=String(b.email||'').trim().toLowerCase(),name=String(b.name||'').trim();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>160||!name||name.length>60)return response(request,{error:'INVALID_INPUT'},400);
  const auth=await user(request);
  const who=await auth.client.rpc('hodoory_desk',{p_action:'whoami',p_body:{}});
  if(who.error||who.data?.role!=='owner')return response(request,{error:'FORBIDDEN'},403);
  const db=admin();
  const invited=await db.auth.admin.inviteUserByEmail(email,{redirectTo:DESK,data:{desk_agent:true,name}});
  if(invited.error||!invited.data.user)return response(request,{error:/already/i.test(invited.error?.message||'')?'ALREADY_REGISTERED':'INVITE_FAILED'},400);
  const added=await db.rpc('hodoory_desk_service',{p_action:'add_agent',p_body:{user:invited.data.user.id,name,by:auth.user.id}});
  if(added.error)return response(request,{error:'INVITE_FAILED'},400);
  return response(request,{ok:true});
 }catch(e){const un=e instanceof Error&&e.message==='UNAUTHENTICATED';return response(request,{error:un?'UNAUTHENTICATED':'INVITE_FAILED'},un?401:400)}
});
