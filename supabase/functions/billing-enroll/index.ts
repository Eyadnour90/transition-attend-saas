import{admin,response}from'../_shared/runtime.ts';
import{checkoutMode,checkoutUrl,chosenMethods,extraMethods,intentionBody}from'../_shared/paymob.ts';
import{provisionSignup}from'../_shared/signup.ts';
import{weakPassword}from'../_shared/password.ts';
import bcrypt from'npm:bcryptjs@2.4.3';
// New subscriber (no login): nothing is created until the 10 EGP activation is paid.
//  begin  {email,password,profile}  -> {url, enrollmentToken}   (only a bcrypt hash of the password is stored)
//  retry  {token}                   -> {url}                    (same data after a failed payment, within 24 hours)
//  status {token}                   -> {state, url?}            (the browser asks after Paymob, even if Paymob did not send it back)
//  finish {token}                   -> {state, session?}        (one-time sign-in for the browser that paid)
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const TOKEN=/^([0-9a-f-]{36}){2}$/;
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return response(request,{});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 const db=admin(),rpc=async(action:string,body:unknown)=>{const r=await db.rpc('hodoory_enrollment_service',{p_action:action,p_body:body});if(r.error)throw Error(r.error.message);return r.data},billing=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_billing_service',{p_action:action,p_body:body});if(r.error)throw Error(r.error.message);return r.data};
 let attempt='',enrollmentToken='';
 async function checkout(a:Parameters<typeof intentionBody>[0],method?:string){
  const cfg=await billing('config');if(!['test','live'].includes(cfg.mode)||!cfg.secretKey?.startsWith('egy_sk_'+cfg.mode+'_'))throw Error('BILLING_NOT_CONFIGURED');
  attempt=a.id;
  const gateway=await fetch('https://accept.paymob.com/v1/intention/',{method:'POST',headers:{Authorization:'Token '+cfg.secretKey,'Content-Type':'application/json'},body:JSON.stringify(intentionBody(a,cfg.mode==='live',extraMethods(cfg),chosenMethods(cfg,method))),signal:AbortSignal.timeout(20000)});
  if(!gateway.ok)throw Error('PAYMOB_UNAVAILABLE');
  const data=await gateway.json(),url=checkoutUrl(cfg.publicKey,data.client_secret);
  if(!Number.isSafeInteger(data.intention_order_id)||data.intention_order_id<=0||typeof data.id!=='string')throw Error('INVALID_PROVIDER_RESPONSE');
  await billing('bind',{id:a.id,orderId:String(data.intention_order_id),intentionId:data.id,url});attempt='';
  return url;
 }
 try{
  const raw=await request.text();if(raw.length>8192)throw Error('INVALID_ENROLLMENT');const b=JSON.parse(raw);
  if(b.action==='begin'){
   if(b.profile?.termsAccepted!==true||b.profile?.termsVersion!=='2026-12-10.1'||!['ar','en'].includes(b.profile?.termsLanguage))throw Error('TERMS_REQUIRED');
   const email=String(b.email||'').trim().toLowerCase(),password=b.password;
   if(!b.profile||b.profile.paymentMethod!=='card')throw Error('INVALID_ENROLLMENT');
   // 10+ characters with upper, lower, digit and symbol; bcrypt reads at most 72 bytes.
   if(weakPassword(password))throw Error('WEAK_PASSWORD');
   const ip=(request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim();
   const ipHash=await hash(ip);
   const admitted=await rpc('admit',{email,ipHash});
   if(admitted.error)return response(request,{error:admitted.error},409);
   const token=crypto.randomUUID()+crypto.randomUUID();
   const {termsAccepted:_a,termsVersion:_v,termsLanguage,...profile}=b.profile;
   const a=await rpc('prepare',{email,pwHash:bcrypt.hashSync(password,10),profile,termsLanguage,tokenHash:await hash(token),ipHash});
   enrollmentToken=token;
   const url=await checkout(a,['card','wallet','apple_pay'].includes(b.method)?b.method:'card');
   return response(request,{url,mode:checkoutMode(url),amountMinor:a.amountMinor,enrollmentToken:token});
  }
  if(!['retry','status','finish'].includes(b.action)||typeof b.token!=='string'||!TOKEN.test(b.token))throw Error('INVALID_ENROLLMENT');
  const tokenHash=await hash(b.token);
  if(b.action==='retry'){
   enrollmentToken=b.token;
   const a=await rpc('retry',{tokenHash});
   if(a.state==='signin'||a.state==='expired')return response(request,{state:a.state});
   if(a.state==='reuse')return response(request,{url:a.url,mode:checkoutMode(a.url),amountMinor:a.amountMinor,enrollmentToken:b.token});
   const url=await checkout(a);
   return response(request,{url,mode:checkoutMode(url),amountMinor:a.amountMinor,enrollmentToken:b.token});
  }
  let status=await rpc('status',{tokenHash});
  if(status.state==='activating'){
   // Paid but the account is not ready yet (webhook still running or failed): create it now.
   try{await provisionSignup(db,status.signupId)}catch{/* maintenance retries every 5 minutes */}
   status=await rpc('status',{tokenHash});
  }
  if(b.action==='status'||status.state!=='confirmed')return response(request,{state:status.state==='activating'?'activating':status.state,url:status.url||undefined});
  const consumed=await rpc('consume',{tokenHash});
  if(consumed.state!=='confirmed')return response(request,{state:consumed.state});
  try{
   const link=await db.auth.admin.generateLink({type:'magiclink',email:consumed.email});
   if(link.error||!link.data.properties?.hashed_token)throw Error('HANDOFF_FAILED');
   const session=await db.auth.verifyOtp({type:'magiclink',token_hash:link.data.properties.hashed_token});
   if(session.error||!session.data.session||session.data.user?.id!==consumed.userId)throw Error('HANDOFF_FAILED');
   return response(request,{state:'confirmed',session:{access_token:session.data.session.access_token,refresh_token:session.data.session.refresh_token}});
  }catch{
   // The one-time sign-in was not delivered: allow the same browser to try again.
   await rpc('release',{tokenHash}).catch(()=>{});
   return response(request,{state:'activating'});
  }
 }catch(e){
  if(attempt){try{await billing('failure',{id:attempt})}catch{}}
  const known=['WEAK_PASSWORD','TERMS_REQUIRED','ACCOUNT_EXISTS','INVALID_PROFILE','INVALID_ENROLLMENT','ENROLLMENT_RATE_LIMIT','BILLING_NOT_CONFIGURED','CHECKOUT_RATE_LIMIT','CHECKOUT_IN_PROGRESS','CARD_TEST_ONLY'];
  const code=e&&typeof e==='object'&&'message'in e?String(e.message):'';
  return response(request,{error:known.includes(code)?code:'PAYMOB_UNAVAILABLE',...(enrollmentToken?{enrollmentToken}:{})},enrollmentToken?200:409);
 }
});
