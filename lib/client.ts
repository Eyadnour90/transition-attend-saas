import {createClient,type SupabaseClient}from '@supabase/supabase-js';
let client:SupabaseClient|null=null;
export function getClient(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;if(!url||!key)return null;if(!client)client=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:typeof window!=='undefined'&&location.pathname.replace(/\/$/,'')==='/auth/callback'&&new URLSearchParams(location.search).get('recovery')==='1'&&new URLSearchParams(location.hash.slice(1)).get('type')==='recovery'?'implicit':'pkce'}});return client}
export function isConfigured(){return !!process.env.NEXT_PUBLIC_SUPABASE_URL&&!!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}


// A recovery email opens on any device; no browser-local PKCE verifier is needed.
export function getRecoveryClient(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;return url&&key?createClient(url,key,{auth:{storageKey:'hodoory-recovery-request',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:'implicit'}}):null}
