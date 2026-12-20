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
export async function checkout(tenantId:string,plan:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.functions.invoke('billing-checkout',{body:{tenantId,plan}});if(error)throw error;location.assign(verifiedCheckout(data))}

