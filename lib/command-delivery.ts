type StorageLike={getItem:(key:string)=>string|null;setItem:(key:string,value:string)=>void;removeItem:(key:string)=>void};
// Pending identities survive ambiguous failures; the map also covers blocked browser storage.
export function createCommandDelivery(){const pending=new Map<string,string>();const active=new Map<string,Promise<unknown>>();return async<T>({userId,tenantId,body,requestId,storage,send}:{userId:string;tenantId:string;body:unknown;requestId?:string;storage?:StorageLike;send:(id:string)=>Promise<T>})=>{
 if(!userId)throw Error('UNAUTHENTICATED');
 const identity=JSON.stringify([userId,tenantId,body,requestId]);
 const existing=active.get(identity);if(existing)return existing as Promise<T>;
 const work=(async()=>{
 const bytes=new TextEncoder().encode(JSON.stringify(body)),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join(''),key=`attend-command:${userId}:${tenantId}:${digest}`;
 let id=requestId||pending.get(key);try{id??=storage?.getItem(key)||undefined}catch{}id??=crypto.randomUUID();pending.set(key,id);try{storage?.setItem(key,id)}catch{}
 const result=await send(id);if(pending.get(key)===id)pending.delete(key);try{if(storage?.getItem(key)===id)storage.removeItem(key)}catch{}return result;
 })();active.set(identity,work);try{return await work}finally{active.delete(identity)}
}}
export async function commitAndRefresh(write:()=>Promise<unknown>,refresh:()=>Promise<unknown>,onCommitted:()=>void){await write();onCommitted();try{await refresh();return{refreshFailed:false}}catch{return{refreshFailed:true}}}
