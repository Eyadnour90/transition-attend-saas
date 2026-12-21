import{admin,user,response,cors}from'../_shared/runtime.ts';
import{files}from'../_shared/files.ts';
// A short read link for a logo, attendance photo or support image, after the same access check the
// old Storage policy used (public.hodoory_media_can_read as the signed-in user). Keys stay here.
const SECONDS:Record<string,number>={'attend-branding':300,'attend-attendance':60,'attend-support':60};
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  const raw=await request.text();if(raw.length>1024)return response(request,{error:'INVALID_INPUT'},400);
  const b=JSON.parse(raw),bucket=String(b.bucket||''),path=String(b.path||'');
  if(!SECONDS[bucket]||!/^[A-Za-z0-9_./-]{3,300}$/.test(path)||path.includes('..'))return response(request,{error:'INVALID_INPUT'},400);
  const auth=await user(request);
  const allowed=await auth.client.rpc('hodoory_media_can_read',{p_bucket:bucket,p_path:path});
  if(allowed.error||allowed.data!==true)return response(request,{error:'FORBIDDEN'},403);
  const link=await files(admin()).signedUrl(bucket,path,SECONDS[bucket]);
  if(link.error||!link.data?.signedUrl)return response(request,{error:'FILE_UNAVAILABLE'},404);
  return response(request,{url:link.data.signedUrl});
 }catch(e){const un=e instanceof Error&&e.message==='UNAUTHENTICATED';return response(request,{error:un?'UNAUTHENTICATED':'FILE_UNAVAILABLE'},un?401:400)}
});
