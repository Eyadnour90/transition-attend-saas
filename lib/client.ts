import {createClient,processLock,type SupabaseClient}from '@supabase/supabase-js';
// The default cross-tab navigator lock can be held by an old tab or the installed
// app and freeze every request after sign-in (seen in Dwaami, 2026-12-13).
// processLock keeps token refreshes serialized inside this tab only.
let client:SupabaseClient|null=null;
export function getClient(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;if(!url||!key)return null;if(!client)client=createClient(url,key,{auth:{lock:processLock,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:typeof window!=='undefined'&&location.pathname.replace(/\/$/,'')==='/auth/callback'&&new URLSearchParams(location.search).get('recovery')==='1'&&new URLSearchParams(location.hash.slice(1)).get('type')==='recovery'?'implicit':'pkce'}});if(!preview)return client;const actual=client;return new Proxy(actual,{get(target,key){if(key==='rpc')return(name:string,args:Record<string,unknown>={})=>actual.rpc('hodoory_preview',{p_tenant:preview!.tenant,p_employee:preview!.employee,p_rpc:name,p_args:args});if(key==='functions')return{invoke:async()=>({data:null,error:Error('PREVIEW_READ_ONLY')})};if(key==='storage')return new Proxy(target.storage,{get(storage,k){if(k==='from')return(bucket:string)=>{const api=storage.from(bucket);return new Proxy(api,{get(a,m){if(['upload','update','remove','move','copy','createSignedUploadUrl','uploadToSignedUrl'].includes(String(m)))return async()=>({data:null,error:Error('PREVIEW_READ_ONLY')});const v=Reflect.get(a,m);return typeof v==='function'?v.bind(a):v}})};return Reflect.get(storage,k)}});const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value}})}
export function isConfigured(){return !!process.env.NEXT_PUBLIC_SUPABASE_URL&&!!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}


// A recovery email opens on any device; no browser-local PKCE verifier is needed.
export function getRecoveryClient(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;return url&&key?createClient(url,key,{auth:{lock:processLock,storageKey:'hodoory-recovery-request',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:'implicit'}}):null}

// Dedicated preview page only. The server authorizes the real caller on every
// read; the actual Auth session stays unchanged. No write RPC or Edge action is
// sent while this page is open.
let preview:{tenant:string;employee:string}|null=null;
export const previewContext=()=>preview;
export function setPreviewContext(value:typeof preview){preview=value}
