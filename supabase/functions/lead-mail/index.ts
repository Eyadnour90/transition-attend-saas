import{admin,user,response,cors}from'../_shared/runtime.ts';
import{leadMail}from'../_shared/lead-mail.ts';
// hodoory.com/admin: send one follow-up email to an unpaid signup, now. The database decides who may
// send and to whom (hodoory_an_lead_mail, called as the user) and records it in mail_outbox.
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  const raw=await request.text();if(raw.length>20000)return response(request,{error:'INVALID_MAIL'},400);
  const b=JSON.parse(raw),auth=await user(request);
  const key=Deno.env.get('RESEND_API_KEY');if(!key)return response(request,{error:'MAIL_NOT_CONFIGURED'},503);
  const q=await auth.client.rpc('hodoory_an_lead_mail',{p_email:String(b.email||''),p_subject:String(b.subject||''),p_body:String(b.body||'')});
  if(q.error)return response(request,{error:(q.error.message.match(/[A-Z_]{5,}/)||['FORBIDDEN'])[0]},403);
  const row=q.data as{id:number;to:string;subject:string;body:string},payload=JSON.stringify(leadMail(row.to,row.subject,row.body));
  let id='',error='SEND_FAILED',final=false;
  // Up to 3 tries; the idempotency key stops a repeat from being delivered twice.
  for(let n=0;n<3&&!id&&!final;n++){
   if(n)await new Promise(r=>setTimeout(r,1200));
   try{
    const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'hodoory-mail-'+row.id},body:payload,signal:AbortSignal.timeout(10000)});
    const d=await r.json().catch(()=>({}));if(r.ok)id=String(d?.id||'ok');else{error=String(d?.name||'HTTP '+r.status).slice(0,120);final=r.status===422}
   }catch(e){error=(e as Error).message||error}
  }
  const db=admin();
  if(id){await db.rpc('hodoory_an_lead_mail_done',{p_id:row.id,p_provider:id});return response(request,{status:'sent'})}
  console.error('lead mail',error);await db.rpc('hodoory_an_lead_mail_done',{p_id:row.id,p_provider:null});
  return response(request,{error:final?'ADDRESS_REJECTED':'SEND_FAILED'},502);
 }catch(e){const un=e instanceof Error&&e.message==='UNAUTHENTICATED';return response(request,{error:un?'UNAUTHENTICATED':'SEND_FAILED'},un?401:500)}
});
