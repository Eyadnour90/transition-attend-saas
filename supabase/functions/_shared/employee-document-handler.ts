type Dependencies={admin:()=>any;user:(request:Request)=>Promise<{client:any}>;response:(request:Request,body:unknown,status?:number)=>Response};
export function employeeDocumentHandler({admin,user,response}:Dependencies){return async(request:Request)=>{
 if(request.method==='OPTIONS')return response(request,{});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 let finalizing=false;let retryable=false;
 let reservation:{tenant:string;employee:string;id:string;path:string}|null=null;
 try{
  const{client}=await user(request),db=admin();
  const rpc=async(t:string,e:string,action:string,body:unknown)=>{const r=await client.rpc('hodoory_employee_document',{p_tenant:t,p_employee:e,p_action:action,p_body:body});if(r.error)throw r.error;return r.data};
  if((request.headers.get('content-type')||'').includes('multipart/form-data')){
   if(Number(request.headers.get('content-length')||0)>2200000)throw Error('INVALID_DOCUMENT');
   const body=await boundedBody(request,2200000);const form=await new Response(body,{headers:{'content-type':request.headers.get('content-type')!}}).formData(),file=form.get('file'),t=String(form.get('tenantId')||''),e=String(form.get('employeeId')||'');
   if(!(file instanceof File)||file.size<1||file.size>2097152||file.type!=='application/pdf')throw Error('INVALID_DOCUMENT');
   const bytes=new Uint8Array(await file.arrayBuffer());if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('INVALID_DOCUMENT');
   const requestedId=String(form.get('documentId')||'');if(requestedId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedId))throw Error('INVALID_DOCUMENT');
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
   retryable=!!requestedId;
   const id=requestedId||crypto.randomUUID(),d=await rpc(t,e,'reserve',{id,contentHash:hash,title:String(form.get('title')||''),category:String(form.get('category')||''),expiresOn:String(form.get('expiresOn')||''),fileName:file.name,size:file.size});
   if(d.state==='ready')return response(request,{ok:true});
   reservation={tenant:t,employee:e,id,path:d.path};
   const up=await db.storage.from('attend-employee-documents').upload(d.path,bytes,{contentType:'application/pdf',upsert:false,cacheControl:'0'});if(up.error){
    // A prior attempt may have uploaded successfully before losing its reply.
    if(!requestedId)throw up.error;
    const existing=await db.storage.from('attend-employee-documents').download(d.path);if(existing.error||!existing.data)throw up.error;
    const storedHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await existing.data.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');if(storedHash!==hash)throw Error('INVALID_DOCUMENT');
   }
   finalizing=true;await rpc(t,e,'complete',{id});reservation=null;return response(request,{ok:true});
  }
  const raw=new TextDecoder().decode(await boundedBody(request,4096));const b=JSON.parse(raw);
  if(!['open','remove'].includes(b.action))throw Error('INVALID_DOCUMENT');
  const d=await rpc(b.tenantId,b.employeeId,b.action,{id:b.id});
  if(b.action==='open'){
   // Check live authorization and document state for every download. Never expose
   // a signed Storage URL: CDN copies of that URL can outlive object deletion.
   const file=await db.storage.from('attend-employee-documents').download(d.path);
   if(file.error||!file.data||file.data.size<1||file.data.size>2097152)throw Error('DOCUMENT_UNAVAILABLE');
   const headers=new Headers(response(request,{}).headers);
   headers.set('Content-Type','application/pdf');
   headers.set('Content-Disposition','attachment; filename="hodoory-document.pdf"');
   headers.set('Cache-Control','private, no-store, max-age=0');
   headers.set('Pragma','no-cache');headers.set('X-Content-Type-Options','nosniff');
   return new Response(file.data,{status:200,headers});
  }
  const removed=await db.storage.from('attend-employee-documents').remove([d.path]);if(removed.error)throw removed.error;
  const clean=await db.rpc('hodoory_employee_document_cleanup',{p_ids:[d.id]});if(clean.error)throw clean.error;return response(request,{ok:true});
 }catch(error){
  // Any incomplete upload is either removed here or reclaimed by maintenance.
  if(reservation&&!finalizing&&!retryable){await admin().storage.from('attend-employee-documents').remove([reservation.path]).catch(()=>{});}
  const code=error&&typeof error==='object'&&'message'in error?String(error.message):'';
  const known=['FORBIDDEN','UNAUTHENTICATED','INVALID_DOCUMENT','DOCUMENT_LIMIT','DOCUMENT_NOT_FOUND','SUBSCRIPTION_BLOCKED'];
  return response(request,{error:known.includes(code)?code:'DOCUMENT_UNAVAILABLE'},code==='UNAUTHENTICATED'?401:409);
 }
};}


async function boundedBody(request:Request,max:number){const reader=request.body?.getReader();if(!reader)throw Error('INVALID_DOCUMENT');const chunks:Uint8Array[]=[];let size=0;while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();throw Error('INVALID_DOCUMENT');}chunks.push(part.value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;}
