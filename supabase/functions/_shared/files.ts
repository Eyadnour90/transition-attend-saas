// One place for every stored file (attendance photos, logos, support images, employee PDFs).
// With the R2_* secrets set, files go to Cloudflare R2 (bucket R2_BUCKET, key "<bucket>/<path>")
// and each object is recorded in attend_private.r2_objects. Without them, or for a file that was
// stored before R2, Supabase Storage is used. Same return shapes as supabase-js Storage, so the
// callers did not change their logic. Keys never leave the server; browsers only get short links.
type Db={storage:{from:(b:string)=>any};rpc:(fn:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>};
// aws4fetch is loaded only when R2 is configured, so Node tests (no R2) never need it.
type Aws={fetch:(u:string,i?:RequestInit)=>Promise<Response>;sign:(r:Request,o:unknown)=>Promise<Request>};
type R2={aws:Aws;base:string};
const env=(k:string)=>typeof Deno!=='undefined'?Deno.env.get(k)||'':'';
let cached:Promise<R2|null>|undefined;
export function r2():Promise<R2|null>{
 if(!cached)cached=load();return cached;
}
async function load():Promise<R2|null>{
 const id=env('R2_ACCESS_KEY_ID'),secret=env('R2_SECRET_ACCESS_KEY'),bucket=env('R2_BUCKET'),endpoint=env('R2_ENDPOINT').trim().replace(/\/+$/,'');
 if(!id||!secret||!bucket||!/^https:\/\/[a-z0-9.-]+\.r2\.cloudflarestorage\.com(\/[a-z0-9-]+)?$/i.test(endpoint))return null;
 // The endpoint may be copied with or without the bucket at the end.
 const host=endpoint.replace(new RegExp('/'+bucket.replace(/[^a-z0-9-]/gi,'')+'$','i'),'');
 const{AwsClient}=await import('npm:aws4fetch@1.0.20');
 return{aws:new AwsClient({accessKeyId:id,secretAccessKey:secret,service:'s3',region:'auto'})as unknown as Aws,base:host+'/'+encodeURIComponent(bucket)};
}
const objectUrl=(c:R2,bucket:string,path:string)=>c.base+'/'+[bucket,...path.split('/')].map(encodeURIComponent).join('/');
const tenantOf=(path:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i.test(path)?path.slice(0,36):null;
const fail=(code:string)=>({message:code});
export function files(db:Db){
 let c:R2|null=null;const ready=r2().then(v=>{c=v});
 const track=async(action:string,body:unknown)=>{const r=await db.rpc('hodoory_files_service',{p_action:action,p_body:body});if(r.error)throw Error('FILE_RECORD_FAILED')};
 return{
  async backend(){await ready;return c?'r2':'supabase'},
  // upsert:false keeps an existing file (same as Storage): the caller gets an error and can compare.
  async upload(bucket:string,path:string,bytes:Uint8Array,opts:{contentType:string;upsert?:boolean}){
   await ready;
   if(!c)return db.storage.from(bucket).upload(path,bytes,{contentType:opts.contentType,upsert:opts.upsert===true,cacheControl:'0'});
   try{
    const r=await c.aws.fetch(objectUrl(c,bucket,path),{method:'PUT',body:bytes as unknown as BodyInit,headers:{'Content-Type':opts.contentType,...(opts.upsert?{}:{'If-None-Match':'*'})},signal:AbortSignal.timeout(20000)});
    if(r.status===412)return{data:null,error:fail('Duplicate')};
    if(!r.ok)return{data:null,error:fail('UPLOAD_FAILED')};
    await track('put',{bucket,path,tenantId:tenantOf(path),size:bytes.byteLength,type:opts.contentType});
    return{data:{path},error:null};
   }catch{return{data:null,error:fail('UPLOAD_FAILED')}}
  },
  async download(bucket:string,path:string){
   await ready;
   if(c){try{const r=await c.aws.fetch(objectUrl(c,bucket,path),{method:'GET',signal:AbortSignal.timeout(20000)});
    if(r.ok)return{data:await r.blob(),error:null};if(r.status!==404)return{data:null,error:fail('DOWNLOAD_FAILED')}}catch{return{data:null,error:fail('DOWNLOAD_FAILED')}}}
   return db.storage.from(bucket).download(path);
  },
  async remove(bucket:string,paths:string[]){
   await ready;
   if(!paths.length)return{data:[],error:null};
   if(c){try{
    for(const p of paths){const r=await c.aws.fetch(objectUrl(c,bucket,p),{method:'DELETE',signal:AbortSignal.timeout(15000)});if(!r.ok&&r.status!==404)return{data:null,error:fail('REMOVE_FAILED')}}
    await track('delete',{bucket,paths});
   }catch{return{data:null,error:fail('REMOVE_FAILED')}}}
   // Files from before R2 live in Storage; removing a missing name there is harmless.
   const old=await db.storage.from(bucket).remove(paths);
   return c?{data:paths,error:null}:old;
  },
  // A short-lived read link. R2 links are signed here; older files fall back to Storage links.
  async signedUrl(bucket:string,path:string,seconds:number){
   await ready;
   if(c){try{
    const head=await c.aws.fetch(objectUrl(c,bucket,path),{method:'HEAD',signal:AbortSignal.timeout(10000)});
    if(head.ok){const u=new URL(objectUrl(c,bucket,path));u.searchParams.set('X-Amz-Expires',String(Math.min(Math.max(seconds,10),3600)));
     const signed=await c.aws.sign(new Request(u.href,{method:'GET'}),{aws:{signQuery:true}});return{data:{signedUrl:signed.url},error:null}}
    if(head.status!==404)return{data:null,error:fail('LINK_FAILED')};
   }catch{return{data:null,error:fail('LINK_FAILED')}}}
   return db.storage.from(bucket).createSignedUrl(path,seconds);
  },
 };
}
// Quick end-to-end check used by maintenance (storageSelfTest): write, read back, delete.
export async function selfTest(db:Db){
 const f=files(db),path='_qa/'+crypto.randomUUID()+'/pixel.png';
 const data=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG2QAAAAASUVORK5CYII='),ch=>ch.charCodeAt(0));
 const up=await f.upload('attend-support',path,data,{contentType:'image/png'});if(up.error)throw Error('PROBE_UPLOAD');
 const back=await f.download('attend-support',path);if(back.error||!back.data||back.data.size!==data.byteLength)throw Error('PROBE_READ');
 const link=await f.signedUrl('attend-support',path,60);if(link.error||!link.data?.signedUrl)throw Error('PROBE_LINK');
 const removed=await f.remove('attend-support',[path]);if(removed.error)throw Error('PROBE_DELETE');
 return{backend:await f.backend(),uploaded:true,read:true,linked:true,removed:true};
}
