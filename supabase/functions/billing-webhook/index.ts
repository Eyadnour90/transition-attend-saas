import{admin,response}from'../_shared/runtime.ts';
import{normalizePaymob,verifyPaymob}from'../_shared/paymob.ts';
Deno.serve(async request=>{
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  if(Number(request.headers.get('content-length'))>65536)return response(request,{error:'INVALID_CALLBACK'},400);
  const raw=await request.text();if(raw.length>65536)return response(request,{error:'INVALID_CALLBACK'},400);
  let payload;try{payload=JSON.parse(raw)}catch{return response(request,{error:'INVALID_CALLBACK'},400)}
  if(payload?.type!=='TRANSACTION'||!payload.obj||typeof payload.obj!=='object')return response(request,{error:'UNSUPPORTED_CALLBACK'},400);
  const db=admin(),cfg=await db.rpc('hodoory_billing_service',{p_action:'config',p_body:{}});if(cfg.error||!cfg.data||cfg.data.mode!=='test')return response(request,{error:'BILLING_NOT_CONFIGURED'},503);
  const signatures=new URL(request.url).searchParams.getAll('hmac');if(signatures.length!==1||!await verifyPaymob(payload.obj,signatures[0],cfg.data.hmac))return response(request,{error:'INVALID_SIGNATURE'},401);
  let body;try{body=normalizePaymob(payload.obj,Number(cfg.data.integrationId))}catch{return response(request,{error:'PAYMENT_MISMATCH'},400)}
  const applied=await db.rpc('hodoory_billing_service',{p_action:'callback',p_body:body});
  if(applied.error)return response(request,{error:applied.error.message==='ORDER_NOT_BOUND'?'ORDER_NOT_BOUND':'PAYMENT_NOT_APPLIED'},409);
  return response(request,{ok:true,mode:'test',state:applied.data.state});
 }catch{return response(request,{error:'CALLBACK_UNAVAILABLE'},503)}
});
