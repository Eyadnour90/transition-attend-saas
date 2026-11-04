import{admin,response,url}from'../_shared/runtime.ts';
import{checkoutUrl,intentionBody}from'../_shared/paymob.ts';
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return response(request,{});
 if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
 const db=admin(),rpc=async(action:string,body:unknown)=>{const r=await db.rpc('hodoory_enrollment_service',{p_action:action,p_body:body});if(r.error)throw r.error;return r.data},billing=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_billing_service',{p_action:action,p_body:body});if(r.error)throw r.error;return r.data};
 let attempt='',enrollmentToken='';
 try{
  const raw=await request.text();if(raw.length>8192)throw Error('INVALID_ENROLLMENT');const b=JSON.parse(raw);
  if(b.action==='begin'||b.action==='retry'){
let a:Parameters<typeof intentionBody>[0]&{state?:string;url?:string},token='';
if(b.action==='retry'){if(typeof b.token!=='string'||!/^([0-9a-f-]{36}){2}$/.test(b.token))throw Error('INVALID_ENROLLMENT');token=b.token;enrollmentToken=token;a=await rpc('retry',{tokenHash:await hash(token)});if(a.state==='signin')throw Error('INVALID_ENROLLMENT');}
else{
   if(b.profile?.termsAccepted!==true||b.profile?.termsVersion!=='2026-11-04.1'||!['ar','en'].includes(b.profile?.termsLanguage))throw Error('TERMS_REQUIRED');
   const email=String(b.email||'').trim().toLowerCase(),password=b.password;
   if(typeof password!=='string'||password.length<10||password.length>128||!b.profile||b.profile.paymentMethod!=='card')throw Error('INVALID_ENROLLMENT');
   const ip=(request.headers.get('x-forwarded-for')||request.headers.get('cf-connecting-ip')||'unknown').split(',')[0].trim();
   const admitted=await rpc('admit',{email,password,ipHash:await hash(ip)});
   if(admitted.error)return response(request,{error:admitted.error},409);
   let userId=admitted.userId;
   if(!userId){const created=await db.auth.admin.createUser({email,password,email_confirm:false,user_metadata:{display_name:b.profile.name},app_metadata:{enrollment:'paymob_pending'}});if(created.error||!created.data.user)return response(request,{error:'ACCOUNT_EXISTS'},409);userId=created.data.user.id}
   token=crypto.randomUUID()+crypto.randomUUID();
   a=await rpc('prepare',{userId,profile:b.profile,tokenHash:await hash(token)});enrollmentToken=token;}
if(a.state==='reuse')return response(request,{url:a.url,mode:'test',amountMinor:a.amountMinor,enrollmentToken:token});attempt=a.id;
   const cfg=await billing('config');if(cfg.mode!=='test'||!cfg.secretKey?.startsWith('egy_sk_test_'))throw Error('BILLING_NOT_CONFIGURED');
   const gateway=await fetch('https://accept.paymob.com/v1/intention/',{method:'POST',headers:{Authorization:'Token '+cfg.secretKey,'Content-Type':'application/json'},body:JSON.stringify(intentionBody(a)),signal:AbortSignal.timeout(20000)});
   if(!gateway.ok)throw Error('PAYMOB_UNAVAILABLE');
   const data=await gateway.json(),checkout=checkoutUrl(cfg.publicKey,data.client_secret);
   if(!Number.isSafeInteger(data.intention_order_id)||data.intention_order_id<=0||typeof data.id!=='string')throw Error('INVALID_PROVIDER_RESPONSE');
   await billing('bind',{id:attempt,orderId:String(data.intention_order_id),intentionId:data.id,url:checkout});attempt='';
   return response(request,{url:checkout,mode:'test',amountMinor:a.amountMinor,enrollmentToken:token});
  }
  if(!['status','finish'].includes(b.action)||typeof b.token!=='string'||!/^([0-9a-f-]{36}){2}$/.test(b.token))throw Error('INVALID_ENROLLMENT');
  const status=await rpc('status',{tokenHash:await hash(b.token),transactionId:String(b.transactionId||'')});
  if(b.action==='status'||status.state!=='confirmed')return response(request,{state:status.state,url:status.url||undefined});
  const consumed=await rpc('consume',{tokenHash:await hash(b.token),transactionId:String(b.transactionId||'')});
  if(consumed.state!=='confirmed')return response(request,{state:consumed.state});
  const confirmed=await db.auth.admin.updateUserById(consumed.userId,{email_confirm:true,app_metadata:{enrollment:'paymob_paid',email_ownership_verified:false}});
  if(confirmed.error)throw Error('HANDOFF_FAILED');
  const link=await db.auth.admin.generateLink({type:'magiclink',email:consumed.email});
  if(link.error||!link.data.properties?.hashed_token)throw Error('HANDOFF_FAILED');
  const session=await db.auth.verifyOtp({type:'magiclink',token_hash:link.data.properties.hashed_token});
  if(session.error||!session.data.session||session.data.user?.id!==consumed.userId)throw Error('HANDOFF_FAILED');
  return response(request,{state:'confirmed',session:{access_token:session.data.session.access_token,refresh_token:session.data.session.refresh_token}});
 }catch(e){
  if(attempt){try{await billing('failure',{id:attempt})}catch{}}
  const known=['TERMS_REQUIRED','ACCOUNT_EXISTS','INVALID_PROFILE','INVALID_ENROLLMENT','ENROLLMENT_RATE_LIMIT','BILLING_NOT_CONFIGURED'];
  const code=e&&typeof e==='object'&&'message'in e?String(e.message):'';
  return response(request,{error:known.includes(code)?code:'PAYMOB_UNAVAILABLE',...(enrollmentToken?{enrollmentToken}:{})},enrollmentToken?200:409);
 }
});

