// One month on the company's saved card, merchant-initiated (MOTO integration, no customer on the page).
// Only the signed webhook activates the month; a clear decline here marks the attempt failed.
import type{SupabaseClient}from'npm:@supabase/supabase-js@2.118.0';
import{intentionBody}from'./paymob.ts';
export async function chargeSaved(db:SupabaseClient,tenant:string,user?:string){
 const billing=async(action:string,body:unknown={})=>{const r=await db.rpc('hodoory_billing_service',{p_action:action,p_body:body});if(r.error)throw Error(r.error.message);return r.data};
 const cfg=await billing('config');if(!['test','live'].includes(cfg.mode)||!cfg.secretKey?.startsWith('egy_sk_'+cfg.mode+'_'))throw Error('BILLING_NOT_CONFIGURED');
 const a=await billing('auto_create',user?{tenant,user}:{tenant});
 let created=false;
 try{
  const intention=await fetch('https://accept.paymob.com/v1/intention/',{method:'POST',headers:{Authorization:'Token '+cfg.secretKey,'Content-Type':'application/json'},body:JSON.stringify(intentionBody(a,cfg.mode==='live')),signal:AbortSignal.timeout(20000)});
  if(!intention.ok){await billing('failure',{id:a.id});return{mode:cfg.mode,status:'failed',reason:'INTENTION_FAILED'}}
  const data=await intention.json(),key=data?.payment_keys?.[0]?.key;
  if(!Number.isSafeInteger(data?.intention_order_id)||data.intention_order_id<=0||typeof data.id!=='string'||typeof key!=='string'){await billing('failure',{id:a.id});return{mode:cfg.mode,status:'failed',reason:'INVALID_PROVIDER_RESPONSE'}}
  await billing('bind',{id:a.id,orderId:String(data.intention_order_id),intentionId:data.id,url:null});created=true;
  const paid=await fetch('https://accept.paymob.com/api/acceptance/payments/pay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:{identifier:a.token,subtype:'TOKEN'},payment_token:key}),signal:AbortSignal.timeout(30000)});
  const r=await paid.json().catch(()=>({}));const o=r?.obj??r??{};
  if(o.success===true||o.pending===true)return{mode:cfg.mode,status:o.success===true?'submitted':'pending'};
  const reason=String(o?.data?.message||o?.data?.txn_response_code||(paid.ok?'DECLINED':'HTTP '+paid.status)).slice(0,120);
  // Only a clear answer from Paymob counts as a decline; network problems wait for the webhook.
  if(paid.ok&&o&&typeof o==='object'&&o.success===false){await billing('auto_failed',{id:a.id,reason});return{mode:cfg.mode,status:'failed',reason}}
  return{mode:cfg.mode,status:'unknown'};
 }catch{
  if(!created){try{await billing('failure',{id:a.id})}catch{}}
  return{mode:cfg.mode,status:'unknown'};
 }
}
