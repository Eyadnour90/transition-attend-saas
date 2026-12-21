import{admin,service,worker,response,cronAuthorized}from'../_shared/runtime.ts';
import{provisionSignup}from'../_shared/signup.ts';
import{chargeSaved}from'../_shared/renew.ts';
import{render,sendMail}from'../_shared/mail.ts';
// Billing upkeep: finish paid signups, delete unpaid ones after 24h, and charge saved cards that are due.
async function billingUpkeep(){const db=admin(),out:Record<string,unknown>={};const enroll=async(a:string,b:unknown={})=>{const r=await db.rpc('hodoory_enrollment_service',{p_action:a,p_body:b});if(r.error)throw Error(r.error.message);return r.data};
 try{let provisioned=0;for(const id of(await enroll('due_provision'))as string[]){try{await provisionSignup(db,id);provisioned++}catch{}}out.provisioned=provisioned}catch{out.provisioned='failed'}
 try{out.cleanup=await enroll('cleanup')}catch{out.cleanup='failed'}
 try{const cfg=await db.rpc('hodoory_billing_service',{p_action:'config',p_body:{}});if(!cfg.error&&cfg.data?.motoIntegrationId){const due=await db.rpc('hodoory_billing_service',{p_action:'due',p_body:{}});const renewed:unknown[]=[];for(const d of(due.data||[])as{tenant:string}[]){try{renewed.push((await chargeSaved(db,d.tenant)).status)}catch{renewed.push('error')}}out.autoRenew=renewed}}catch{out.autoRenew='failed'}
 return out}
// Data retention: warnings at 30/60/80 days after a stop, deletion at 90 days only when the three emails were sent.
async function retentionUpkeep(){const db=admin(),out:Record<string,unknown>={};const call=async(a:string,b:unknown={})=>{const r=await db.rpc('hodoory_retention_service',{p_action:a,p_body:b});if(r.error)throw Error(r.error.message);return r.data};
 try{const scan=await call('scan');out.warned=scan.warned;const purged:unknown[]=[];
  for(const tenant of(scan.due as string[]).slice(0,3)){try{
   const plan=await call('plan',{tenant})as{objects:{bucket:string;name:string}[];users:string[]};
   const byBucket=new Map<string,string[]>();for(const o of plan.objects){const list=byBucket.get(o.bucket)||[];list.push(o.name);byBucket.set(o.bucket,list)}
   for(const[bucket,names]of byBucket)for(let i=0;i<names.length;i+=100){const{error}=await db.storage.from(bucket).remove(names.slice(i,i+100));if(error)throw Error('STORAGE_REMOVE_FAILED')}
   const done=await call('purge',{tenant})as{users:string[]};let users=0;
   for(const id of done.users||[]){const{error}=await db.auth.admin.deleteUser(id);if(!error)users++}
   purged.push({tenant,files:plan.objects.length,users})}catch(e){purged.push({tenant,error:(e as Error).message.slice(0,80)})}}
  out.purged=purged}catch{out.retention='failed'}
 return out}
// Email: send what is queued (billing, deletion warnings, welcome) through Resend, a few per run, with retries.
async function mailUpkeep(){const key=Deno.env.get('RESEND_API_KEY');if(!key)return'not_configured';const db=admin();const call=async(a:string,b:unknown={})=>{const r=await db.rpc('hodoory_mail_service',{p_action:a,p_body:b});if(r.error)throw Error(r.error.message);return r.data};
 const out={sent:0,failed:0};try{const rows=await call('claim',{limit:20})as{id:number;to:string;kind:string;payload:Record<string,unknown>}[];
  for(const row of rows){const mail=render(row.kind,row.payload||{});if(!mail){await call('failed',{id:row.id,error:'UNKNOWN_KIND',final:true});out.failed++;continue}
   try{const r=await sendMail(row.to,mail,key,'hodoory-mail-'+row.id);if(r.ok){await call('sent',{id:row.id,providerId:r.id});out.sent++}else{await call('failed',{id:row.id,error:r.error,final:r.final});out.failed++}}
   catch(e){await call('failed',{id:row.id,error:(e as Error).message||'SEND_FAILED'}).catch(()=>{});out.failed++}
   await new Promise(r=>setTimeout(r,600))}
 }catch{return'failed'}return out}
Deno.serve(async request=>{if(!await cronAuthorized(request))return response(request,{error:'UNAUTHORIZED'},401);try{const exists=await worker('owner.exists');if(!exists.exists){const{error}=await admin().auth.admin.createUser({email:'eyad.nour.1@gmail.com',email_confirm:false,user_metadata:{display_name:'Eyad Nour'}});if(error&&!error.message.includes('already'))throw error}
let storageProbe:unknown=null;const input=await request.json().catch(()=>({}));if(input.storageSelfTest===true){const path='_qa/'+crypto.randomUUID()+'/pixel.png';const data=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG2QAAAAASUVORK5CYII='),c=>c.charCodeAt(0));const storage=admin().storage.from('attend-support');const up=await storage.upload(path,data,{contentType:'image/png'});if(up.error)throw up.error;const removed=await storage.remove([path]);if(removed.error)throw removed.error;const list=await storage.list(path.slice(0,path.lastIndexOf('/')));if(list.error||list.data?.some(x=>x.name==='pixel.png'))throw Error('STORAGE_DELETE_PROBE_FAILED');storageProbe={uploaded:true,removed:true}}
let deleted=0;for(let page=0;page<10;page++){const rows=await service('media.expired')as{id:string;path:string;kind:string}[];if(!rows.length)break;for(const bucket of ['attend-attendance','attend-support']){const batch=rows.filter(r=>(r.kind==='support'?'attend-support':'attend-attendance')===bucket);if(batch.length){const{error}=await admin().storage.from(bucket).remove(batch.map(r=>r.path));if(error)throw error;await service('media.deleted',{ids:batch.map(r=>r.id)});deleted+=batch.length}}}const pendingDocs=await admin().rpc('hodoory_employee_document_cleanup',{p_ids:null});if(pendingDocs.error)throw pendingDocs.error;const docRows=pendingDocs.data as {id:string;path:string}[];if(docRows.length){const removed=await admin().storage.from('attend-employee-documents').remove(docRows.map(d=>d.path));if(removed.error)throw removed.error;const clean=await admin().rpc('hodoory_employee_document_cleanup',{p_ids:docRows.map(d=>d.id)});if(clean.error)throw clean.error;}const reconcile=await service('daily.reconcile');const billing=await billingUpkeep();const retention=await retentionUpkeep();const mail=await mailUpkeep();await worker('run.log',{job:'maintenance',ok:true,detail:{deleted,reconcile,storageProbe,billing,retention,mail}});return response(request,{ok:true,deleted})}catch{await worker('run.log',{job:'maintenance',ok:false,detail:{error:'MAINTENANCE_FAILED'}}).catch(()=>{});return response(request,{error:'MAINTENANCE_FAILED'},500)}});

