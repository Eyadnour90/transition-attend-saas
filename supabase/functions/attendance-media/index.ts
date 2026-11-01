import{admin,user,service,response,cors}from'../_shared/runtime.ts';
Deno.serve(async request=>{if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);let bucket='',path='';try{
const auth=await user(request),form=await request.formData(),file=form.get('file'),tenantId=String(form.get('tenantId')||''),kind=String(form.get('kind')||'');
if(!(file instanceof File)||!['in','out','logo','support'].includes(kind))return response(request,{error:'INVALID_FILE'},400);
const max=kind==='support'?1048576:kind==='logo'?524288:262144;if(file.size>max||file.size<16)return response(request,{error:'INVALID_FILE_SIZE'},400);
const bytes=new Uint8Array(await file.arrayBuffer()),jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71,webp=new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP';
if(!jpg&&!webp&&!(['logo','support'].includes(kind)&&png))return response(request,{error:'INVALID_IMAGE'},400);
const{data:workspace,error}=await auth.client.rpc('attend_workspace',{p_tenant:tenantId,p_month:null});if(error||!workspace)return response(request,{error:'FORBIDDEN'},403);
if(kind==='logo'&&!['owner','platform_owner'].includes(workspace.me.role))return response(request,{error:'FORBIDDEN'},403);
if(kind!=='logo'&&kind!=='support'&&(workspace.company.plan!=='premium'||String(form.get('employeeId'))!==workspace.me.employeeId))return response(request,{error:'FORBIDDEN'},403);
if(kind!=='support'&&Date.parse(workspace.company.expiresAt)+3*86400000<=Date.now()&&workspace.me.role!=='platform_owner')return response(request,{error:'SUBSCRIPTION_BLOCKED'},403);
bucket=kind==='support'?'attend-support':kind==='logo'?'attend-branding':'attend-attendance';const ext=jpg?'jpg':png?'png':'webp';path=tenantId+'/'+auth.user.id+'/'+crypto.randomUUID()+'.'+ext;
const{error:upload}=await admin().storage.from(bucket).upload(path,bytes,{contentType:jpg?'image/jpeg':png?'image/png':'image/webp',cacheControl:'60',upsert:false});if(upload)throw upload;
const registered=kind==='support'?await admin().rpc('hodoory_support_media',{p_tenant:tenantId,p_user:auth.user.id,p_path:path}).then(({data,error})=>{if(error)throw error;return data}):await service('media.register',{tenantId,userId:auth.user.id,employeeId:workspace.me.employeeId||workspace.employees[0]?.id,kind,path});return response(request,{id:registered.id,path});
}catch(error){if(path)await admin().storage.from(bucket).remove([path]).catch(()=>{});const unauthenticated=error instanceof Error&&error.message==='UNAUTHENTICATED';return response(request,{error:unauthenticated?'UNAUTHENTICATED':'MEDIA_UPLOAD_FAILED'},unauthenticated?401:400)}});
