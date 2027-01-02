// Link between the support desk and Claude.
//   POST ?a=fire (worker secret, from the database): starts a Claude session for every queued conversation or fault.
//   POST (session token) {request,token,do,...}: that session reads, replies, reports a fault or hands over, for its one
//        conversation only. Every rule and limit is in public.hodoory_support_bot. `wait` holds the request up to 50 s.
// Secrets: SUPPORT_ROUTINE_TOKEN (answers customers) and SUPPORT_FIX_TOKEN (repairs faults).
import{admin,cronAuthorized}from'../_shared/runtime.ts';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const UUID=/^[0-9a-f-]{36}$/;
Deno.serve(async request=>{
 if(request.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
 const db=admin(),rpc=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_support_bot',{p_action:action,p_body:body});if(r.error)throw Error((r.error.message.match(/[A-Z_]{5,}/)||['FAILED'])[0]);return r.data};
 try{
  if(new URL(request.url).searchParams.get('a')==='fire'){
   if(!await cronAuthorized(request))return json({error:'FORBIDDEN'},403);
   const list=await rpc('claim')as{request:string;token:string;fix:boolean;routine:string|null}[];let started=0;
   for(const s of list){
    const key=Deno.env.get(s.fix?'SUPPORT_FIX_TOKEN':'SUPPORT_ROUTINE_TOKEN');let error='';
    if(!key||!s.routine)error='NOT_LINKED';
    else try{
     const r=await fetch(`https://api.anthropic.com/v1/claude_code/routines/${s.routine}/fire`,{method:'POST',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+key.trim(),'anthropic-beta':'experimental-cc-routine-2026-04-01','anthropic-version':'2023-06-01','Content-Type':'application/json'},
      body:JSON.stringify({text:JSON.stringify({request:s.request,token:s.token})})});
     if(!r.ok){const d=await r.json().catch(()=>({}));error='HTTP '+r.status+' '+String(d?.error?.type||'')}
    }catch{error='NETWORK'}
    if(error)console.error('support fire',error);else started++;
    await rpc('fired',{request:s.request,ok:!error,error});
   }
   return json({started,of:list.length});
  }
  const raw=await request.text();if(raw.length>20000)return json({error:'INVALID_INPUT'},400);
  const b=JSON.parse(raw);
  if(!UUID.test(String(b.request||''))||typeof b.token!=='string'||typeof b.do!=='string')return json({state:'closed'});
  const until=Date.now()+(b.do==='wait'?50000:0);
  for(;;){const r=await rpc('talk',b);if(r?.state!=='idle'||Date.now()>until)return json(r);await new Promise(x=>setTimeout(x,1500))}
 }catch(e){return json({error:e instanceof Error&&/^[A-Z_]+$/.test(e.message)?e.message:'FAILED'},400)}
});
