import{displayRequest}from './transition-display';
import{previewContext}from './client';
import{signInWithTransition}from'./transition-auth';
import{verifiedCheckout}from'./billing';
import{createCommandDelivery}from'./command-delivery';
import type{Command,Snapshot}from './types';import{getClient}from './client';import{readRequest}from './read-request';
export async function loadWorkspace(tenantId?:string,month?:string,skipSales=false){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const {data,error}=await readRequest(signal=>c.rpc('attend_workspace',{p_tenant:tenantId||null,p_month:month||null}).abortSignal(signal));if(error)throw error;const state=data as Snapshot|null;if(state?.requests)state.requests=state.requests.filter(displayRequest);if(!previewContext()&&!skipSales&&state?.company.billingStatus==='exempt'&&state.employees.some(e=>(e as typeof e&{legacyRole?:string}).legacyRole==='sales')){const synced=await readRequest(signal=>c.functions.invoke('transition-access',{signal,body:{action:'sales',tenantId:state.company.id,month:month||new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7)}}),12000).catch(()=>null);if(synced&&!synced.error&&synced.data?.ok)return loadWorkspace(state.company.id,month,true)}return state}
// Cheap change check before a background re-read: {unchanged:true} costs a few bytes.
export async function checkWorkspace(tenantId:string,rev:number|null){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await readRequest(signal=>c.rpc('hodoory_sync',{p_tenant:tenantId,p_rev:rev}).abortSignal(signal));if(error)throw error;return data as{rev:number;unchanged:boolean}}
const deliver=createCommandDelivery();
export async function sendCommand(tenantId:string,body:Command,requestId?:string){
 if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('OFFLINE');
 const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data:session}=await c.auth.getSession();const userId=session.session?.user.id;if(!userId)throw Error('UNAUTHENTICATED');let storage:Storage|undefined;try{storage=sessionStorage}catch{}
 return deliver({userId,tenantId,body,requestId,storage,send:async id=>{const{data,error}=await c.rpc('attend_command',{p_tenant:tenantId,p_request:id,p_body:body}).abortSignal(AbortSignal.timeout(45000));if(error){if(!error.code||error.code.startsWith('XX'))window.dispatchEvent(new Event('hodoory-write-error'));throw error;}return data}});
}
export async function signIn(email:string,password:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{error}=await signInWithTransition(c,email,password);if(error)throw error}
export async function signUp(email:string,password:string,name:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.auth.signUp({email,password,options:{data:{display_name:name},emailRedirectTo:location.origin+'/auth/callback/'}});if(error)throw error;return data}
export async function onboard(name:string,plan:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.rpc('attend_onboard',{p_name:name,p_plan:plan});if(error)throw error;return data as string}
// Edge-function errors come back as {error:CODE} in the body; surface the code, not the HTTP wrapper.
async function functionCall<T=Record<string,unknown>>(name:string,body:Record<string,unknown>):Promise<T>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.functions.invoke(name,{body});if(error){let code='';try{const ctx=(error as{context?:Response}).context;const j=ctx&&typeof ctx.json==='function'?await ctx.clone().json():null;code=j?.error||''}catch{}throw Error(code||error.message||'PAYMOB_UNAVAILABLE')}if(data&&typeof data==='object'&&'error'in data&&data.error)throw Error(String(data.error));return data as T}
// mode: 'auto' (first activation or renewal), 'renew', 'upgrade' (Standard -> Premium). Returns 'done' when no payment page is needed.
// Short read link for a logo, attendance photo or support image (media-url checks access, then signs).
const mediaCache=new Map<string,{url:string;until:number}>();
export async function mediaUrl(bucket:'attend-branding'|'attend-attendance'|'attend-support',path:string){
 const key=bucket+'/'+path,hit=mediaCache.get(key);if(hit&&hit.until>Date.now())return hit.url;
 const data=await functionCall<{url:string}>('media-url',{bucket,path});
 const u=new URL(data.url);if(u.protocol!=='https:')throw Error('FILE_UNAVAILABLE');
 mediaCache.set(key,{url:u.href,until:Date.now()+(bucket==='attend-branding'?240000:40000)});return u.href;
}
export async function checkout(tenantId:string,plan:string,mode:'auto'|'renew'|'upgrade'='auto'){const data=await functionCall<{done?:boolean}>('billing-checkout',{tenantId,plan,mode});if(data.done)return 'done' as const;location.assign(verifiedCheckout(data));return 'redirect' as const}
export async function chargeSavedCard(tenantId:string){return functionCall<{status:'submitted'|'pending'|'failed'|'unknown';reason?:string}>('billing-checkout',{tenantId,mode:'saved'})}
export async function dataRights<T=Record<string,unknown>>(tenantId:string,action:'mine'|'create'|'list'|'decide'|'company_export',body:Record<string,unknown>={}):Promise<T>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.rpc('hodoory_data_rights',{p_tenant:tenantId,p_action:action,p_body:body});if(error)throw error;return data as T}
export async function billing<T=Record<string,unknown>>(tenantId:string,action:'status'|'payments'|'autorenew'|'forget_card'|'cancel'|'resume'|'special',body:Record<string,unknown>={}):Promise<T>{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.rpc('hodoory_billing',{p_tenant:tenantId,p_action:action,p_body:body});if(error)throw error;if(data&&typeof data==='object'&&'error'in data&&data.error)throw Error(String(data.error));return data as T}

