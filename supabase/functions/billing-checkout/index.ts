import{user,admin,response,cors}from'../_shared/runtime.ts';
import{checkoutMode,checkoutUrl,extraMethods,intentionBody}from'../_shared/paymob.ts';
import{chargeSaved}from'../_shared/renew.ts';
// Owner checkout: renew a month, upgrade Standard -> Premium (free in the 15-day start), or renew now on the saved card.
const known=new Set(['FORBIDDEN','INVALID_CHECKOUT','BILLING_PROFILE_REQUIRED','CARD_TEST_ONLY','TRIAL_ALREADY_USED','DOWNGRADE_REQUIRES_SELECTION','DOWNGRADE_VIA_SUPPORT','SPECIAL_NO_PAYMENT','RENEW_FIRST','CHECKOUT_IN_PROGRESS','CHECKOUT_RATE_LIMIT','BILLING_NOT_CONFIGURED','AUTO_RENEW_NOT_CONFIGURED','NO_SAVED_CARD','BUSY']);
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 let auth;try{auth=await user(request)}catch{return response(request,{error:'UNAUTHENTICATED'},401)}
 let attemptId='';const db=admin(),call=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_billing_service',{p_action:action,p_body:body});if(r.error)throw r.error;return r.data};
 try{
  if(Number(request.headers.get('content-length'))>4096)return response(request,{error:'INVALID_CHECKOUT'},400);
  const raw=await request.text();if(raw.length>4096)throw Error('INVALID_CHECKOUT');const body=JSON.parse(raw);
  if(body.paymentMethod&&body.paymentMethod!=='card')throw Error('CARD_TEST_ONLY');
  if(!(/^[0-9a-f-]{36}$/i.test(body.tenantId||'')))throw Error('INVALID_CHECKOUT');
  if(body.mode==='saved'){
   // Owner check happens in the database (auto_create with the caller's id).
   const result=await chargeSaved(db,body.tenantId,auth.user.id);
   return response(request,{mode:'test',...result});
  }
  if(!['standard','premium'].includes(body.plan)||!['setup','renew','auto','upgrade'].includes(body.mode||'auto'))throw Error('INVALID_CHECKOUT');
  const prepared=await auth.client.rpc('hodoory_checkout_prepare',{p_tenant:body.tenantId,p_plan:body.plan,p_purpose:body.mode||'auto'});if(prepared.error)throw prepared.error;const a=prepared.data;
  if(a.state==='done')return response(request,{done:true,mode:a.mode||'test'});
  if(a.state==='reuse')return response(request,{url:a.url,mode:checkoutMode(a.url),amountMinor:a.amountMinor});
  attemptId=a.id;const cfg=await call('config');if(!['test','live'].includes(cfg.mode)||!cfg.secretKey?.startsWith('egy_sk_'+cfg.mode+'_'))throw Error('BILLING_NOT_CONFIGURED');
  // No retry on timeout: the remote intention may have been created. It cannot grant access
  // without an exact order binding and signed final callback.
  const gateway=await fetch('https://accept.paymob.com/v1/intention/',{method:'POST',headers:{Authorization:'Token '+cfg.secretKey,'Content-Type':'application/json'},body:JSON.stringify(intentionBody(a,cfg.mode==='live',extraMethods(cfg))),signal:AbortSignal.timeout(20000)});
  if(!gateway.ok){await call('failure',{id:attemptId});attemptId='';return response(request,{error:gateway.status===404?'PAYMOB_INTEGRATION_MISMATCH':'PAYMOB_UNAVAILABLE'},503)}
  const data=await gateway.json(),url=checkoutUrl(cfg.publicKey,data.client_secret);
  if(!Number.isSafeInteger(data.intention_order_id)||data.intention_order_id<=0||typeof data.id!=='string')throw Error('INVALID_PROVIDER_RESPONSE');
  await call('bind',{id:attemptId,orderId:String(data.intention_order_id),intentionId:data.id,url});attemptId='';
  return response(request,{url,mode:checkoutMode(url),amountMinor:a.amountMinor});
 }catch(e){if(attemptId){try{await call('failure',{id:attemptId})}catch{/* no raw gateway or secret logging */}}const code=e&&typeof e==='object'&&'message'in e?String(e.message):'';return response(request,{error:known.has(code)?code:'PAYMOB_UNAVAILABLE'},known.has(code)?409:503)}
});
