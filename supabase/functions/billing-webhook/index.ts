import{admin,response}from'../_shared/runtime.ts';
import{extraMethods,normalizePaymob,normalizeToken,verifyPaymob,verifyPaymobToken}from'../_shared/paymob.ts';
import{provisionSignup}from'../_shared/signup.ts';
// Paymob processed callbacks (HMAC-SHA512): TRANSACTION applies a payment, TOKEN saves the card.
Deno.serve(async request=>{
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 try{
  if(Number(request.headers.get('content-length'))>65536)return response(request,{error:'INVALID_CALLBACK'},400);
  const raw=await request.text();if(raw.length>65536)return response(request,{error:'INVALID_CALLBACK'},400);
  let payload;try{payload=JSON.parse(raw)}catch{return response(request,{error:'INVALID_CALLBACK'},400)}
  if(!['TRANSACTION','TOKEN'].includes(payload?.type)||!payload.obj||typeof payload.obj!=='object')return response(request,{error:'UNSUPPORTED_CALLBACK'},400);
  const db=admin(),cfg=await db.rpc('hodoory_billing_service',{p_action:'config',p_body:{}});if(cfg.error||!cfg.data||!['test','live'].includes(cfg.data.mode))return response(request,{error:'BILLING_NOT_CONFIGURED'},503);
  const signatures=new URL(request.url).searchParams.getAll('hmac');if(signatures.length!==1)return response(request,{error:'INVALID_SIGNATURE'},401);
  if(payload.type==='TOKEN'){
   if(!await verifyPaymobToken(payload.obj,signatures[0],cfg.data.hmac))return response(request,{error:'INVALID_SIGNATURE'},401);
   let card;try{card=normalizeToken(payload.obj)}catch{return response(request,{error:'INVALID_CALLBACK'},400)}
   const saved=await db.rpc('hodoory_billing_service',{p_action:'card',p_body:card});
   if(saved.error)return response(request,{error:saved.error.message==='ORDER_NOT_BOUND'?'ORDER_NOT_BOUND':'CARD_NOT_SAVED'},409);
   return response(request,{ok:true});
  }
  if(!await verifyPaymob(payload.obj,signatures[0],cfg.data.hmac))return response(request,{error:'INVALID_SIGNATURE'},401);
  let body;try{body=normalizePaymob(payload.obj,[Number(cfg.data.integrationId),Number(cfg.data.motoIntegrationId||0),...extraMethods(cfg.data)],cfg.data.mode==='live')}catch{return response(request,{error:'PAYMENT_MISMATCH'},400)}
  const applied=await db.rpc('hodoory_billing_service',{p_action:'callback',p_body:body});
  if(applied.error)return response(request,{error:applied.error.message==='ORDER_NOT_BOUND'?'ORDER_NOT_BOUND':'PAYMENT_NOT_APPLIED'},409);
  // A paid 10 EGP activation: create the owner account and the company now (maintenance retries if this fails).
  if(applied.data?.provision){try{await provisionSignup(db,applied.data.provision)}catch{/* retried */}}
  return response(request,{ok:true,mode:cfg.data.mode,state:applied.data.state});
 }catch{return response(request,{error:'CALLBACK_UNAVAILABLE'},503)}
});
