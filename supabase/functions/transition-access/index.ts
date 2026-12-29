import{admin,cors,response,url,user}from'../_shared/runtime.ts';
import{managedClientIp}from'../_shared/tour-handler.ts';
import{verifyTransitionPassword}from'../_shared/transition-password.ts';
import bcrypt from'npm:bcryptjs@2.4.3';
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 if(cors(request)['Access-Control-Allow-Origin']==='null')return response(request,{error:'ORIGIN_NOT_ALLOWED'},403);
 const client=admin();async function rpc(action:string,body:unknown={}){const{data,error}=await client.rpc('hodoory_transition_service',{p_action:action,p_body:body});if(error)throw error;return data}
 let privileged=false;
 try{
 const text=await request.text();if(text.length>4096)return response(request,{error:'INVALID_INPUT'},400);const body=JSON.parse(text);
 if(body.action==='sales'){
  const actor=await user(request);const context=await actor.client.rpc('hodoory_transition_sales_context',{p_tenant:body.tenantId,p_month:body.month});if(context.error||!context.data)throw Error('FORBIDDEN');if(!context.data.refresh)return response(request,{ok:true});
  const config=await rpc('source.config');const source=await fetch(config.sourceUrl,{method:'POST',headers:{authorization:'Bearer '+config.key,'content-type':'application/json'},body:JSON.stringify({action:'sales',month:body.month}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!source.ok)throw Error('SOURCE_UNAVAILABLE');const sales=await source.json();if(sales.stale||!Array.isArray(sales.accounts))return response(request,{ok:false,stale:true});
  const applied=await client.rpc('hodoory_transition_sales_apply',{p_tenant:body.tenantId,p_month:body.month,p_accounts:sales.accounts});if(applied.error)throw applied.error;return response(request,{ok:true,applied:true});
 }
 if(body.action==='provision'||body.action==='photos'){
  if(await rpc('authorize',{key:body.key})!==true)return response(request,{error:'UNAUTHORIZED'},401);privileged=true;
  if(body.action==='provision'){
   const pending=await rpc('pending');let count=0;
   for(const row of pending){if(row.existingUserId){await rpc('attach',{employeeId:row.employeeId,userId:row.existingUserId});count++;continue;}const created=await client.auth.admin.createUser({email:row.email,password:crypto.randomUUID()+crypto.randomUUID(),email_confirm:true,user_metadata:{display_name:row.name},app_metadata:{transition_import:true}});if(created.error||!created.data.user)throw Error('PROVISION_FAILED');await rpc('attach',{employeeId:row.employeeId,userId:created.data.user.id});count++;}
   return response(request,{count,more:pending.length===10});
  }
  const config=await rpc('source.config'),pending=await rpc('photo.pending');let copied=0,missing=0;
  await Promise.all(pending.map(async(row:any)=>{
   const source=await fetch(config.sourceUrl,{method:'POST',headers:{authorization:'Bearer '+config.key,'content-type':'application/json'},body:JSON.stringify({action:'photo',id:row.source_id}),redirect:'error',signal:AbortSignal.timeout(15000)});
   if(source.status===404){await rpc('photo.done',{sourceId:row.source_id,state:'missing'});missing++;return;}
   if(!source.ok||!source.headers.get('content-type')?.startsWith('image/'))throw Error('SOURCE_UNAVAILABLE');
   const data=await source.arrayBuffer();if(data.byteLength>8*1024*1024)throw Error('PHOTO_TOO_LARGE');
   const path=row.tenant_id+'/'+row.employee_id+'/legacy/'+row.source_id+'.jpg';const upload=await client.storage.from('attend-attendance').upload(path,data,{contentType:'image/jpeg',upsert:true});if(upload.error)throw upload.error;
   await rpc('photo.done',{sourceId:row.source_id,state:'copied',path,tenantId:row.tenant_id,employeeId:row.employee_id,day:row.day,kind:row.kind});copied++;
  }));
  return response(request,{copied,missing,more:pending.length===12});
 }
 if(body.action!=='login'||typeof body.email!=='string'||typeof body.password!=='string'||body.email.length>254||body.password.length<1||body.password.length>256)return response(request,{error:'INVALID_INPUT'},400);
 const email=body.email.trim().toLowerCase(),ip=managedClientIp(request,url());if(!ip)return response(request,{error:'LOGIN_UNAVAILABLE'},503);
 async function digest(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')}
 const row=await rpc('credentials',{email,emailKey:await digest('email:'+email),ipKey:await digest('ip:'+ip)});
 if(row?.limited)return response(request,{error:'RATE_LIMITED'},429);
 const valid=await verifyTransitionPassword(body.password,row?.salt||'invalid-transition-salt',row?.passwordHash||'invalid-transition-hash');
 if(!row||!valid)return response(request,{error:'INVALID_CREDENTIALS'},401);
 const lease=await rpc('lease',{employeeId:row.employeeId});if(!lease)return response(request,{error:'RETRY_LOGIN'},409);
 const changed=await client.auth.admin.updateUserById(row.userId,{password_hash:await bcrypt.hash(body.password,10)});if(changed.error){await rpc('release',{employeeId:row.employeeId,lease});throw Error('LOGIN_UNAVAILABLE')}
 await rpc('complete',{employeeId:row.employeeId,lease});return response(request,{ok:true});
 }catch(error){return response(request,privileged?{error:'TRANSFER_FAILED',detail:String((error as{message?:string})?.message||'UNAVAILABLE')}:{error:'LOGIN_UNAVAILABLE'},503)}
});
