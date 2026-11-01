import type{Command,Snapshot}from './types';import{getClient}from './client';
export async function loadWorkspace(tenantId?:string,month?:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const {data,error}=await c.rpc('attend_workspace',{p_tenant:tenantId||null,p_month:month||null});if(error)throw error;return data as Snapshot|null}
export async function sendCommand(tenantId:string,body:Command,requestId?:string){
 const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data:session}=await c.auth.getSession();const bytes=new TextEncoder().encode(JSON.stringify(body));const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const pendingKey=`attend-command:${session.session?.user.id}:${tenantId}:${digest}`;let id=requestId;try{id??=sessionStorage.getItem(pendingKey)||undefined}catch{}id??=crypto.randomUUID();try{sessionStorage.setItem(pendingKey,id)}catch{}
 const{data,error}=await c.rpc('attend_command',{p_tenant:tenantId,p_request:id,p_body:body});if(error)throw error;try{sessionStorage.removeItem(pendingKey)}catch{}return data;
}
export async function signIn(email:string,password:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{error}=await c.auth.signInWithPassword({email,password});if(error)throw error}
export async function signUp(email:string,password:string,name:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.auth.signUp({email,password,options:{data:{display_name:name},emailRedirectTo:location.origin+'/auth/callback/'}});if(error)throw error;return data}
export async function onboard(name:string,plan:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.rpc('attend_onboard',{p_name:name,p_plan:plan});if(error)throw error;return data as string}
export async function checkout(tenantId:string,plan:string){const c=getClient();if(!c)throw Error('NOT_CONNECTED');const{data,error}=await c.functions.invoke('billing-checkout',{body:{tenantId,plan}});if(error)throw error;if(!data?.url||!/^https:\/\//.test(data.url))throw Error('BILLING_NOT_CONFIGURED');location.assign(data.url)}
