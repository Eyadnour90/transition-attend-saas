import type{SupabaseClient}from'@supabase/supabase-js';
import{readRequest}from'../read-request';
import type{Snapshot}from'../types';
// System Transition (the agency's own, exempt company) still has sales staff whose figures come from the
// old system. Before showing that company, pull the month's sales once through transition-access.
// Returns true only when new figures were applied and the workspace should be read again.
// Runs at most once per company and month every 5 minutes, so it never slows down saves and refreshes.
const lastRun=new Map<string,number>();
export async function syncTransitionSales(c:SupabaseClient,state:Snapshot,month?:string){
 if(state.company.billingStatus!=='exempt'||!state.employees.some(e=>(e as typeof e&{legacyRole?:string}).legacyRole==='sales'))return false;
 const m=month||new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
 const key=state.company.id+'|'+m,now=Date.now();if(now-(lastRun.get(key)||0)<300000)return false;lastRun.set(key,now);
 const synced=await readRequest(signal=>c.functions.invoke('transition-access',{signal,body:{action:'sales',tenantId:state.company.id,month:m}}),12000).catch(()=>null);
 return !!(synced&&!synced.error&&synced.data?.applied===true);
}
