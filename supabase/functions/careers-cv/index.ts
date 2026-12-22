import{admin,user,response,cors}from'../_shared/runtime.ts';
import{files}from'../_shared/files.ts';
// Job applications from the public careers page, with the CV PDF stored on R2 (bucket "attend-careers",
// key "<tenant>/<candidate>.pdf") instead of the database. Staff download goes through the same
// permission check as before (hodoory_people 'cv' as the signed-in user), so keys never reach browsers.
const BUCKET='attend-careers',MAX=1048576;
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const code=(e:unknown)=>{const m=String((e as{message?:string})?.message||'');return(['CLOSED','INVALID_APPLICATION','TRY_LATER','INVALID_PDF','FORBIDDEN'].find(k=>m.includes(k)))||'UNAVAILABLE'};
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  const type=request.headers.get('content-type')||'';
  // Staff download (JSON): {action:'download', tenant, id}
  if(type.includes('application/json')){
   const raw=await request.text();if(raw.length>512)return response(request,{error:'INVALID_INPUT'},400);
   const b=JSON.parse(raw);if(b.action!=='download'||!uuid(b.tenant)||!uuid(b.id))return response(request,{error:'INVALID_INPUT'},400);
   const auth=await user(request);
   const r=await auth.client.rpc('hodoory_people',{t:b.tenant,op:'cv',p:{id:b.id}});
   if(r.error)return response(request,{error:code(r.error)},403);
   const d=r.data as{pdf?:string;path?:string};
   if(d?.pdf)return response(request,{pdf:d.pdf});
   if(!d?.path)return response(request,{error:'FILE_UNAVAILABLE'},404);
   const got=await files(admin()).download(BUCKET,d.path);
   if(got.error||!got.data)return response(request,{error:'FILE_UNAVAILABLE'},404);
   const bytes=new Uint8Array(await got.data.arrayBuffer());let bin='';for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
   return response(request,{pdf:btoa(bin)});
  }
  // Public application (multipart): tenant, job, name, email, resume, consent, optional file (PDF up to 1 MB)
  const len=Number(request.headers.get('content-length')||0);if(len>MAX+40000)return response(request,{error:'INVALID_PDF'},413);
  const form=await request.formData(),t=form.get('tenant'),job=form.get('job'),file=form.get('file');
  if(!uuid(t)||!uuid(job))return response(request,{error:'INVALID_APPLICATION'},400);
  let pdf:Uint8Array|null=null;
  if(file instanceof File&&file.size>0){
   if(file.size>MAX)return response(request,{error:'INVALID_PDF'},400);
   pdf=new Uint8Array(await file.arrayBuffer());
   if(new TextDecoder().decode(pdf.subarray(0,5))!=='%PDF-')return response(request,{error:'INVALID_PDF'},400);
  }
  const db=admin(),email=String(form.get('email')||'');
  const applied=await db.rpc('hodoory_careers',{t,job,p:{name:String(form.get('name')||''),email,resume:String(form.get('resume')||''),consent:form.get('consent')==='true'}});
  if(applied.error)return response(request,{error:code(applied.error)},400);
  if(!pdf)return response(request,{ok:true,cv:false});
  const claim=await db.rpc('hodoory_careers_service',{p_action:'claim',p_body:{tenant:t,job,email}});
  const id=(claim.data as{id?:string}|null)?.id;
  if(claim.error||!id)return response(request,{ok:true,cv:false});
  const path=`${t}/${id}.pdf`;
  const up=await files(db).upload(BUCKET,path,pdf,{contentType:'application/pdf'});
  if(up.error)return response(request,{ok:true,cv:false,error:'CV_UPLOAD_FAILED'});
  const at=await db.rpc('hodoory_careers_service',{p_action:'attach',p_body:{tenant:t,id,path}});
  if(at.error)return response(request,{ok:true,cv:false,error:'CV_UPLOAD_FAILED'});
  return response(request,{ok:true,cv:true});
 }catch(e){const un=e instanceof Error&&e.message==='UNAUTHENTICATED';return response(request,{error:un?'UNAUTHENTICATED':'UNAVAILABLE'},un?401:400)}
});
