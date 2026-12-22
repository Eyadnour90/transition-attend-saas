import type{SupabaseClient}from'@supabase/supabase-js';
import{readRequest}from'../read-request';
import type{Snapshot}from'../types';
// System Transition (the agency's own, exempt company) still has sales staff whose figures come from the
// old system. Before showing that company, pull the month's sales once through transition-access.
// Returns true when new figures arrived and the workspace should be read again.
export async function syncTransitionSales(c:SupabaseClient,state:Snapshot,month?:string){
 if(state.company.billingStatus!=='exempt'||!state.employees.some(e=>(e as typeof e&{legacyRole?:string}).legacyRole==='sales'))return false;
 const m=month||new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
 const synced=await readRequest(signal=>c.functions.invoke('transition-access',{signal,body:{action:'sales',tenantId:state.company.id,month:m}}),12000).catch(()=>null);
 return !!(synced&&!synced.error&&synced.data?.ok);
}
