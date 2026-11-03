// Pure gateway protocol helpers. No credentials in this module.
const fields=['amount_cents','created_at','currency','error_occured','has_parent_transaction','id','integration_id','is_3d_secure','is_auth','is_capture','is_refunded','is_standalone_payment','is_voided','order.id','owner','pending','source_data.pan','source_data.sub_type','source_data.type','success'];
type ObjectValue=Record<string,unknown>;
function field(o:ObjectValue,path:string):unknown{return path.split('.').reduce<unknown>((v,k)=>v&&typeof v==='object'?(v as ObjectValue)[k]:undefined,o)}
export function paymobCanonical(o:ObjectValue){return fields.map(path=>{const v=field(o,path);if(v===undefined||v===null||!['string','number','boolean'].includes(typeof v))throw Error('INVALID_CALLBACK');if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('INVALID_CALLBACK');return String(v)}).join('')}
export async function verifyPaymob(o:ObjectValue,signature:string,secret:string){if(!/^[0-9a-f]{128}$/i.test(signature)||!secret)return false;try{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-512'},false,['verify']);return await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g)!,b=>parseInt(b,16)),new TextEncoder().encode(paymobCanonical(o)))}catch{return false}}
function id(v:unknown){if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('INVALID_CALLBACK');const s=String(v);if(!/^[1-9][0-9]{0,31}$/.test(s))throw Error('INVALID_CALLBACK');return s}
function flag(o:ObjectValue,key:string){if(o[key]!==true&&o[key]!==false)throw Error('INVALID_CALLBACK');return o[key]===true}
export function normalizePaymob(o:ObjectValue,integration:number){
 const integrationId=id(o.integration_id);if(integrationId!==String(integration)||o.is_live===true)throw Error('PAYMENT_MISMATCH');
 const amountMinor=o.amount_cents;if(!Number.isSafeInteger(amountMinor)||Number(amountMinor)<=0||o.currency!=='EGP')throw Error('PAYMENT_MISMATCH');
 const success=flag(o,'success'),pending=flag(o,'pending'),error=flag(o,'error_occured'),refunded=flag(o,'is_refunded'),voided=flag(o,'is_voided'),authorization=flag(o,'is_auth'),standalone=flag(o,'is_standalone_payment');
 const state=refunded||voided?'reversed':pending?'pending':success&&!error&&!authorization&&standalone?'confirmed':'failed';
 return{mode:'test',transactionId:id(o.id),orderId:id(field(o,'order.id')),integrationId,amountMinor,currency:'EGP',state};
}
export function checkoutUrl(publicKey:string,clientSecret:string){if(!publicKey.startsWith('egy_pk_test_')||!clientSecret||clientSecret.length>1000)throw Error('INVALID_PROVIDER_RESPONSE');const u=new URL('https://accept.paymob.com/unifiedcheckout/');u.searchParams.set('publicKey',publicKey);u.searchParams.set('clientSecret',clientSecret);return u.href}
export function intentionBody(attempt:{id:string;amountMinor:number;integrationId:number;plan:string;profile:Record<string,string>;email:string}){
 const p=attempt.profile,words=p.name.trim().split(/\s+/),first=words.shift()||'Hodoory';return{amount:attempt.amountMinor,currency:'EGP',payment_methods:[attempt.integrationId],items:[{name:`Hodoory ${attempt.plan} TEST only`,amount:attempt.amountMinor,quantity:1}],billing_data:{first_name:first,last_name:words.join(' ')||first,email:attempt.email,phone_number:p.phone,street:p.address,building:'NA',floor:'NA',apartment:'NA',city:p.city,state:p.city,country:p.country,postal_code:p.postalCode},special_reference:attempt.id,expiration:3600,notification_url:'https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/billing-webhook',redirection_url:'https://app.hodoory.com/billing/return/'};
}
