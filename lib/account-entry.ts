import type{SupabaseClient}from'@supabase/supabase-js';
import{getRecoveryClient}from'./client';
import{validCompanyId}from'./company-portal';
export function recoveryRedirect(origin:string,tenantId?:string){
 const url=new URL('/auth/callback/',origin);url.searchParams.set('recovery','1');
 if(tenantId){if(!validCompanyId(tenantId))throw Error('COMPANY_NOT_FOUND');url.searchParams.set('scope','company');url.searchParams.set('company',tenantId)}else url.searchParams.set('scope','subscriber');return url.href;
}
export async function requireSubscriber(client:SupabaseClient,email:string){
 const gate=await client.functions.invoke('company-portal',{body:{action:'subscriber',email:email.trim().toLowerCase()}});
 if(gate.error)throw Error('NOT_CONNECTED');if(gate.data?.allowed!==true)throw Error('SUBSCRIBER_NOT_REGISTERED');
}
export async function requestRecovery(email:string,origin:string,tenantId?:string){const client=getRecoveryClient();if(!client)throw Error('NOT_CONNECTED');const result=await client.auth.resetPasswordForEmail(email,{redirectTo:recoveryRedirect(origin,tenantId)});if(result.error)throw result.error}
export async function requireCompanyRecovery(client:SupabaseClient,tenantId:string){
 if(!validCompanyId(tenantId))throw Error('COMPANY_NOT_FOUND');const routes=await client.rpc('hodoory_employee_routes');if(routes.error)throw routes.error;if(!routes.data?.some((c:{id:string})=>c.id===tenantId))throw Error('EMPLOYEE_NOT_ALLOWED');
}
