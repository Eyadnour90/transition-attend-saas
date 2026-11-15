import{admin,cronAuthorized,response,worker}from'../_shared/runtime.ts';
import{transformTransition}from'../_shared/transition-transform.mjs';
Deno.serve(async request=>{
 if(request.method!=='POST'||!await cronAuthorized(request))return response(request,{error:'UNAUTHORIZED'},401);
 const db=admin(),rpc=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_transition_sync',{p_action:action,p_body:body});if(r.error)throw r.error;return r.data};
 try{
  const cfg=await rpc('config');if(!cfg.enabled)return response(request,{ok:true,disabled:true});
  const source=await fetch(cfg.sourceUrl,{method:'POST',headers:{authorization:'Bearer '+cfg.key,'content-type':'application/json'},body:JSON.stringify({action:'snapshot'}),redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!source.ok)throw Error('SOURCE_UNAVAILABLE');const snapshot=await source.json();
  const tables=['users','branches','salaries','attendance','missing_checkins','attendance_exceptions','bonuses','financial_adjustments','departure_reviews','attendance_permissions','permission_requests','sales_payroll_cache'];
  if(snapshot.schemaVersion!==1||!tables.every(k=>Array.isArray(snapshot.tables?.[k]))||!snapshot.tables.users.length)throw Error('INVALID_SOURCE');
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit'}).format(new Date());
  const result=await rpc('apply',{schemaVersion:1,exportedAt:snapshot.exportedAt,source:snapshot.tables,data:transformTransition(snapshot.tables,month),baseline:cfg.baseline?transformTransition(cfg.baseline,month):null});
  // Reuse the existing first-login credential provisioning without resetting
  // any activated Hodoory password. New unactivated users keep their old login.
  const call=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_transition_service',{p_action:action,p_body:body});if(r.error)throw r.error;return r.data};
  for(let batch=0;batch<20;batch++){
   const pending=await call('pending');if(!pending.length)break;
   for(const row of pending){let id=row.existingUserId;if(!id){const made=await db.auth.admin.createUser({email:row.email,password:crypto.randomUUID()+crypto.randomUUID(),email_confirm:true,user_metadata:{display_name:row.name},app_metadata:{transition_import:true}});if(made.error||!made.data.user)throw Error('PROVISION_FAILED');id=made.data.user.id}await call('attach',{employeeId:row.employeeId,userId:id})}
  }
  let copied=0,missing=0;for(let batch=0;batch<20;batch++){
   const pending=await call('photo.pending');if(!pending.length)break;
   await Promise.all(pending.map(async(row:any)=>{
    const photo=await fetch(cfg.sourceUrl,{method:'POST',headers:{authorization:'Bearer '+cfg.key,'content-type':'application/json'},body:JSON.stringify({action:'photo',id:row.source_id}),redirect:'error',signal:AbortSignal.timeout(15000)});
    if(photo.status===404){await call('photo.done',{sourceId:row.source_id,state:'missing'});missing++;return}
    if(!photo.ok||!photo.headers.get('content-type')?.startsWith('image/'))throw Error('PHOTO_UNAVAILABLE');const bytes=await photo.arrayBuffer();if(bytes.byteLength>8*1024*1024)throw Error('PHOTO_TOO_LARGE');
    const path=row.tenant_id+'/'+row.employee_id+'/legacy/'+row.source_id+'.jpg';const up=await db.storage.from('attend-attendance').upload(path,bytes,{contentType:'image/jpeg',upsert:true});if(up.error)throw up.error;await call('photo.done',{sourceId:row.source_id,state:'copied',path,tenantId:row.tenant_id,employeeId:row.employee_id,day:row.day,kind:row.kind});copied++;
   }));
  }
  await worker('run.log',{job:'transition-sync',ok:true,detail:{...result,copied,missing}});return response(request,{ok:true,...result,copied,missing});
 }catch{await rpc('failure').catch(()=>{});await worker('run.log',{job:'transition-sync',ok:false,detail:{error:'SYNC_FAILED'}}).catch(()=>{});return response(request,{error:'SYNC_FAILED'},503)}
});
