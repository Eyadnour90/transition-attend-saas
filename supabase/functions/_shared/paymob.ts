// Pure gateway protocol helpers. No credentials in this module.
const fields=['amount_cents','created_at','currency','error_occured','has_parent_transaction','id','integration_id','is_3d_secure','is_auth','is_capture','is_refunded','is_standalone_payment','is_voided','order.id','owner','pending','source_data.pan','source_data.sub_type','source_data.type','success'];
type ObjectValue=Record<string,unknown>;
function field(o:ObjectValue,path:string):unknown{return path.split('.').reduce<unknown>((v,k)=>v&&typeof v==='object'?(v as ObjectValue)[k]:undefined,o)}
export function paymobCanonical(o:ObjectValue){return fields.map(path=>{const v=field(o,path);if(v===undefined||v===null||!['string','number','boolean'].includes(typeof v))throw Error('INVALID_CALLBACK');if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('INVALID_CALLBACK');return String(v)}).join('')}
async function verifyHmac(text:string,signature:string,secret:string){if(!/^[0-9a-f]{128}$/i.test(signature)||!secret)return false;try{const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-512'},false,['verify']);return await crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g)!,b=>parseInt(b,16)),new TextEncoder().encode(text))}catch{return false}}
export async function verifyPaymob(o:ObjectValue,signature:string,secret:string){let text='';try{text=paymobCanonical(o)}catch{return false}return verifyHmac(text,signature,secret)}
// Saved-card (TOKEN) callback: Paymob signs these 8 fields in this order.
const tokenFields=['card_subtype','created_at','email','id','masked_pan','merchant_id','order_id','token'];
export function tokenCanonical(o:ObjectValue){return tokenFields.map(k=>{const v=o[k];if(v===undefined||v===null||!['string','number'].includes(typeof v))throw Error('INVALID_CALLBACK');return String(v)}).join('')}
export async function verifyPaymobToken(o:ObjectValue,signature:string,secret:string){let text='';try{text=tokenCanonical(o)}catch{return false}return verifyHmac(text,signature,secret)}
export function normalizeToken(o:ObjectValue){const token=String(o.token||''),masked=String(o.masked_pan||''),subtype=String(o.card_subtype||'').slice(0,32);if(token.length<8||token.length>200||masked.length<4||masked.length>32)throw Error('INVALID_CALLBACK');return{orderId:id(o.order_id),token,masked,subtype}}
function id(v:unknown){if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('INVALID_CALLBACK');const s=String(v);if(!/^[1-9][0-9]{0,31}$/.test(s))throw Error('INVALID_CALLBACK');return s}
function flag(o:ObjectValue,key:string){if(o[key]!==true&&o[key]!==false)throw Error('INVALID_CALLBACK');return o[key]===true}
export function normalizePaymob(o:ObjectValue,integration:number|number[],live=false){
 const allowed=(Array.isArray(integration)?integration:[integration]).filter(n=>Number.isSafeInteger(n)&&n>0).map(String);
 const integrationId=id(o.integration_id);if(!allowed.includes(integrationId)||(o.is_live===true)!==live)throw Error('PAYMENT_MISMATCH');
 const amountMinor=o.amount_cents;if(!Number.isSafeInteger(amountMinor)||Number(amountMinor)<=0||o.currency!=='EGP')throw Error('PAYMENT_MISMATCH');
 const success=flag(o,'success'),pending=flag(o,'pending'),error=flag(o,'error_occured'),refunded=flag(o,'is_refunded'),voided=flag(o,'is_voided'),authorization=flag(o,'is_auth'),standalone=flag(o,'is_standalone_payment');
 const state=refunded||voided?'reversed':pending?'pending':success&&!error&&!authorization&&standalone?'confirmed':'failed';
 const sub=field(o,'source_data.sub_type'),pan=field(o,'source_data.pan'),card=[sub,pan].filter(v=>typeof v==='string'&&v).join(' ').replace(/[^A-Za-z0-9 *x-]/g,'').slice(0,40);
 return{mode:live?'live':'test',transactionId:id(o.id),orderId:id(field(o,'order.id')),integrationId,amountMinor,currency:'EGP',state,card};
}
// The mode of a checkout comes from its own public key, so an old test link is never shown as live.
export function checkoutMode(url:string):'test'|'live'{try{return new URL(url).searchParams.get('publicKey')?.startsWith('egy_pk_live_')?'live':'test'}catch{return 'test'}}
export function checkoutUrl(publicKey:string,clientSecret:string){if(!/^egy_pk_(test|live)_/.test(publicKey)||!clientSecret||clientSecret.length>1000)throw Error('INVALID_PROVIDER_RESPONSE');const u=new URL('https://accept.paymob.com/unifiedcheckout/');u.searchParams.set('publicKey',publicKey);u.searchParams.set('clientSecret',clientSecret);return u.href}
const itemNames:Record<string,string>={setup:'15-day start (EGP 10)',renew:'1 month',upgrade:'upgrade to Premium (rest of period)'};
// Extra customer-facing methods on the same checkout page (mobile wallet, Apple Pay). Never for MOTO renewals.
export function extraMethods(cfg:Record<string,unknown>){return[cfg.walletIntegrationId,cfg.applePayIntegrationId].map(v=>Number(v)).filter(n=>Number.isSafeInteger(n)&&n>0)}
// The method the customer picked on our signup form: only that one is offered on the Paymob page.
export function chosenMethods(cfg:Record<string,unknown>,method:unknown){const n=(v:unknown)=>{const x=Number(v);return Number.isSafeInteger(x)&&x>0?x:0},card=n(cfg.integrationId),wallet=n(cfg.walletIntegrationId),apple=n(cfg.applePayIntegrationId);if(method==='wallet'&&wallet)return[wallet];if(method==='apple_pay'&&apple)return[apple];if(method==='card'&&card)return[card];return[]}
export function intentionBody(attempt:{id:string;amountMinor:number;integrationId:number;plan:string;purpose?:string;profile:Record<string,string>;email:string},live=false,extra:number[]=[],only:number[]=[]){
 const p=attempt.profile,words=p.name.trim().split(/\s+/),first=words.shift()||'Hodoory';return{amount:attempt.amountMinor,currency:'EGP',payment_methods:only.length?only:[Number(attempt.integrationId),...extra.filter(n=>n!==Number(attempt.integrationId))],items:[{name:`Hodoory ${attempt.plan} ${itemNames[attempt.purpose||'']||''}${live?'':' TEST only'}`.replace(/\s+/g,' '),amount:attempt.amountMinor,quantity:1}],billing_data:{first_name:first,last_name:words.join(' ')||first,email:attempt.email,phone_number:p.phone,street:p.address,building:'NA',floor:'NA',apartment:'NA',city:p.city,state:p.city,country:p.country,postal_code:p.postalCode},special_reference:attempt.id,expiration:3600,notification_url:'https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/billing-webhook',redirection_url:'https://app.hodoory.com/billing/return/'};
}
