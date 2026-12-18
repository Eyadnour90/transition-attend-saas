'use client';
import {useEffect,useRef,useState} from 'react';
import {getClient} from '../lib/client';
import {captureImage} from '../lib/capture-image';
import {openLiveCamera} from '../lib/live-camera';
const endpoint=process.env.NEXT_PUBLIC_PRIVATE_FACE_URL;
export const faceAvailable=!!endpoint?.startsWith('https://');
export type Proof={frames:Blob[];nonce:string};
export async function faceRequest(op:string,t:string,e:string,proof?:Proof,m?:string){
 if(!faceAvailable)throw Error('FACE_DISABLED');
 const session=(await getClient()!.auth.getSession()).data.session;
 if(!session)throw Error('SESSION_REVOKED');
 const body=new FormData();body.append('t',t);body.append('e',e);
 if(m)body.append('m',m);
 if(proof){body.append('nonce',proof.nonce);for(const frame of proof.frames)body.append('frames',frame,'frame.jpg')}
 const res=await fetch(endpoint+'/face/'+op,{method:'POST',body,headers:{Authorization:'Bearer '+session.access_token},signal:AbortSignal.timeout(25000),redirect:'error',cache:'no-store',credentials:'omit'});
 if(!res.ok)throw Error('تعذّر التحقق. أعد المحاولة بإضاءة جيدة · Verification failed');
 return res.json()
}
export function useFace(t:string,e:string,skip:boolean,ar:boolean){
 const [steps,set]=useState<number[]>([]),[error,fail]=useState(false),[pending,wait]=useState(!skip&&faceAvailable);
 const proof=useRef<Proof|undefined>(undefined);
 useEffect(()=>{
 if(skip||!faceAvailable)return;
 let active=true;
 void (async()=>{
 const res=await getClient()!.rpc('face_context',{t,e,manage:false});
 if(res.error)throw res.error;
 if(res.data.enabled){
 const x=await faceRequest('issue',t,e);
 if(active){set(x.order);proof.current={frames:[],nonce:x.nonce}}
 }
 })().catch(()=>{if(active)fail(true)}).finally(()=>{if(active)wait(false)});
 return()=>{active=false;proof.current=undefined}
 },[t,e,skip]);
 const hint=error?'أغلق الكاميرا وأعد المحاولة · Reopen camera':steps.length?(ar?['لف وشك يمينك','بص للكاميرا','لف وشك شمالك']:['Turn to your right','Look straight','Turn to your left'])[steps[0]+1]:'';
 return {hint,blocked:pending||error,proof:proof.current,advance(blob:Blob){
 if(steps.length<=1)return false;
 proof.current!.frames.push(blob);set(steps.slice(1));return true
 },invalidate(){if(proof.current)fail(true)}}
}
export function FaceEnrollment({t,e,name}:{t:string;e:string;name:string}){
 const [open,show]=useState(false),[ready,set]=useState(false),[msg,tell]=useState(''),[busy,lock]=useState(false);
 const ref=useRef<HTMLVideoElement>(null);
 useEffect(()=>{
 if(!open||!ref.current)return;
 const session=openLiveCamera(ref.current,x=>{set(x.phase==='ready');if(x.phase==='error')tell(x.message)});
 return()=>session.stop()
 },[open]);
 async function change(remove:boolean){
 if(!confirm(name+' · '+(remove?'حذف بصمة الوجه وإلغاء التحقق؟':'تفعيل التحقق لهذا الموظف بموافقته؟')))return;
 lock(true);try{
 await faceRequest(remove?'remove':'enroll',t,e,remove?undefined:{nonce:'',frames:[await captureImage(ref.current!)]});
 tell('تم الحفظ · Saved');show(false)
 }catch{tell('تعذر الحفظ · Try again')}finally{lock(false)}
 }
 return <details onToggle={x=>{if(!x.currentTarget.open)show(false)}}><summary>تحقق الوجه الاختياري · {name}</summary>
 <p>بعد موافقة الموظف، سجّل وجهه بنفسك في إضاءة جيدة. التفعيل يستبدل القالب السابق ويطلب التحقق عند الحضور والانصراف.</p>
 {open&&<video ref={ref} muted autoPlay playsInline style={{width:280,maxWidth:'100%'}}/>}
 <button className="button" disabled={busy} onClick={()=>{set(false);show(!open)}}>{open?'إغلاق':'فتح الكاميرا'}</button>
 {open&&<button className="button" disabled={busy||!ready} onClick={()=>void change(false)}>تسجيل وتفعيل</button>}
 <button className="button" disabled={busy} onClick={()=>void change(true)}>حذف وإيقاف</button><p>{msg}</p></details>
}
