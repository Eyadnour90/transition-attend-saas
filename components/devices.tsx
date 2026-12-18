import {useState,useEffect} from 'react';
import {getClient} from '../lib/client';
type Entry={device:string;key:CryptoKey};
type Result={state:string;nonce:string;code?:string;enabled:boolean;items:{id:string;name:string;reason:string;code:string;created:string}[]};
async function rpc(co:string,act:string,p:Record<string,unknown>={}):Promise<Result>{
 const r=await getClient()!.rpc('hodoory_devices',{co,act,p}).abortSignal(AbortSignal.timeout(18000));
 if(r.error)throw r.error;return r.data;
}
async function stored(id:string,key?:Entry){
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
 const q=indexedDB.open('hodoory-device',1);
 q.onupgradeneeded=()=>q.result.createObjectStore('keys');
 q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
 try{return await new Promise<Entry|undefined>((resolve,reject)=>{
 const tx=db.transaction('keys',key?'readwrite':'readonly'),store=tx.objectStore('keys');
 const req=key?store.put(key,id):store.get(id);
 tx.oncomplete=()=>resolve(key||req.result);tx.onabort=()=>reject(tx.error);
 })}finally{db.close()}
}
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
export async function verify(t:string,user:string,action?:string,reason?:string){
 const id=t+':'+user;
 if(action){
 const raw=crypto.getRandomValues(new Uint8Array(32)),device=crypto.randomUUID();
 const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 await stored(id,{device,key});
 try{return {...await rpc(t,action,{device,secret:hex(raw),reason}),code:device.slice(0,8)}}finally{raw.fill(0)}
 }
 const entry=await stored(id).catch(()=>undefined);
 const result=await rpc(t,'status',{device:entry?.device});
 if(entry&&result.state==='proof'){
 const sig=await crypto.subtle.sign('HMAC',entry.key,new TextEncoder().encode(result.nonce));
 return rpc(t,'verify',{signature:hex(new Uint8Array(sig))});
 }
 return {...result,code:entry?.device.slice(0,8)};
}
export function Gate({t,user,ar,initial,open}:{t:string;user:string;ar:boolean;initial:Result;open:()=>void}){
 const [res,set]=useState(initial),[err,fail]=useState(false),[busy,lock]=useState(false);
 const say=(a:string,b:string)=>ar?a:b,first=res.state==='first',waiting=res.state==='pending';
 return <main className="auth-page" dir={ar?'rtl':'ltr'}><form className="auth-box" onSubmit={async e=>{
 e.preventDefault();const reason=String(new FormData(e.currentTarget).get('reason')||'');lock(true);fail(false);
 try{const next=await verify(t,user,first?'register':waiting?undefined:'request',reason);if(next.state==='open')open();else set(next)}
 catch{fail(true)}finally{lock(false)}
 }}><h2>{say('الدخول من جهاز واحد','Single-device access')}</h2>
 <p>{first?say('اربط متصفح موبايلك الشخصي فقط. أي متصفح آخر هيحتاج موافقة الإدارة.','Bind your personal phone browser only. Other browsers require approval.'):waiting?say('الطلب عند الإدارة لمدة ٢٤ ساعة. طابق الرمز معهم ثم تحقق بعد الموافقة.','Pending for 24 hours. Match the code and check after approval.')+' '+res.code:res.state==='rejected'?say('تم رفض طلبك. تواصل مع الإدارة.','Request declined. Contact management.'):say('الحساب مرتبط بمتصفح تاني. اطلب نقل الربط بموافقة الإدارة.','A different browser is linked. Request a transfer.')}</p>
 {!first&&!waiting&&<textarea name="reason" minLength={3} maxLength={300} required placeholder={say('سبب تغيير الجهاز','Reason for change')}/>}
 {err&&<p role="alert">{say('تأكد من السماح بتخزين المتصفح وعدم وجود طلب معلق ثم حدّث الصفحة.','Check browser storage and pending requests, then reload.')}</p>}
 <button className="button primary" disabled={busy}>{first?say('ربط هذا المتصفح','Bind browser'):waiting?say('تحقق من الموافقة','Check approval'):say('طلب تغيير الجهاز','Request device change')}</button>
 <button className="button" type="button" onClick={()=>getClient()?.auth.signOut({scope:'local'})}>{say('تسجيل الخروج','Sign out')}</button></form></main>
}
export default function Devices({tenant,owner,ar}:{tenant:string;owner:boolean;ar:boolean}){
 const [data,set]=useState<Result>(),[error,fail]=useState(false),[busy,lock]=useState(false);
 const t=(a:string,b:string)=>ar?a:b;
 async function run(action:string,body:Record<string,unknown>={}){
 lock(true);fail(false);try{set(await rpc(tenant,action,body))}catch{fail(true)}finally{lock(false)}
 }
 useEffect(()=>{void run('list')},[tenant]);
 return <section className="guide"><h3>{t('موصى به · ربط حساب الموظف بجهاز واحد','Recommended · Single-device access')} {data&&(data.enabled?'✓':t(' · غير مفعّل',' · Off'))}</h3>
 <p>{t('يفعّلها المالك. الموظفون ومديرو الفروع والموارد البشرية يربطون أول متصفح بعد الدخول. تغيير الجهاز أو المتصفح أو مسح بياناته يستلزم موافقة. حساب المالك مستثنى للاسترداد.','The owner enables this. Staff, managers and HR bind their first browser. Changes require approval. Owner access remains available.')}</p>
 {owner&&data&&<button disabled={busy} className="button" onClick={()=>{if(confirm(t('تغيير سياسة الدخول للشركة؟ عند التفعيل يحتاج الموظفون لإعادة فتح رابط الشركة وربط متصفحهم.','Change access? Staff must reopen the company link and bind a browser.')))void run('policy',{enabled:!data.enabled})}}>{data.enabled?t('تعطيل الربط','Disable binding'):t('تفعيل الربط','Enable binding')}</button>}
 <button className="button" disabled={busy} onClick={()=>run('list')}>{t('تحديث الطلبات','Refresh requests')}</button>
 {error&&<p role="alert">{t('تعذّر تنفيذ الإجراء. حدّث الطلبات.','Could not apply. Refresh requests.')}</p>}
 {data?.enabled&&<p>{t('طلبات تغيير الجهاز · تأكد من هوية الموظف وطابق الرمز معه. المالك وحده يراجع طلبات HR.','Verify identity and match codes. Only owners review HR changes.')}</p>}
 {data?.items?.map(x=><article className="guide" key={x.id}><b>{x.name} · {x.code}</b><p>{x.reason} · {new Date(x.created).toLocaleString()}</p>
 {(['approve','reject'] as const).map(a=><button className="button" disabled={busy} key={a} onClick={()=>{if(a==='reject'||confirm(t('سيتم إلغاء صلاحية الجهاز السابق، هل تحققت من الموظف؟','Revoke old device? Verify the employee first.')))void run(a,{id:x.id})}}>{a==='approve'?t('اعتماد الجهاز','Approve device'):t('رفض','Reject')}</button>)}</article>)}
 </section>
}
