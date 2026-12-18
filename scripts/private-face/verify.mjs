// For a trusted, self-hosted worker. The browser supplies frames, never scores.
// No network, disk persistence, telemetry, or default model/threshold.
import {randomInt,randomUUID} from 'node:crypto';
const probability=x=>Number.isFinite(x)&&x>=0&&x<=1;
function cosine(a,b){
 if(!a||!b||a.length!==b.length||!a.length)return -1;
 let dot=0,aa=0,bb=0;
 for(let i=0;i<a.length;i++){
 if(!Number.isFinite(a[i])||!Number.isFinite(b[i]))return -1;
 dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2
 }
 const score=dot/Math.sqrt(aa*bb);return Number.isFinite(score)?score:-1;
}
export function privateVerification({store,model,policyFor,templateFor,clock=Date.now}){
 async function policy(auth){
 const p=await policyFor(auth.tenant);
 if(!p?.enabled||!auth.employee||!auth.tenant||!auth.session||!['in','out'].includes(auth.action)||!model?.version||p.version!==model.version||![p.match,p.live].every(x=>probability(x)&&x>0))throw Error('DISABLED');
 return p
 }
 function scope(a){return JSON.stringify([a.tenant,a.employee,a.session,a.action])}
 return {
 async issue(auth){
 await policy(auth);
 const id=randomUUID(),order=randomInt(2)?['center','left','right','center']:['center','right','left','center'];
 await store.put(id,{key:scope(auth),order:[...order],expires:clock()+30000});
 return {id,order}
 },
 async verify(auth,id,frames){
 const p=await policy(auth);
 // take must atomically consume exactly one outstanding challenge.
 const challenge=await store.take(id);
 if(!challenge||challenge.expires<=clock()||challenge.key!==scope(auth))return false;
 if(!Array.isArray(frames)||frames.length!==4||frames.some(x=>!(x instanceof Uint8Array)||!x.byteLength||x.byteLength>1500000))return false;
 const template=await templateFor(auth.tenant,auth.employee);
 if(!template||template.version!==p.version||!template.approved)return false;
 for(const [i,frame] of frames.entries()){
 const faces=await model.infer(frame);
 if(!Array.isArray(faces)||faces.length!==1)return false;
 const face=faces[0];
 if(!face||!probability(face.live)||face.live<p.live||face.pose!==challenge.order[i]||cosine(template.vector,face.vector)<p.match)return false;
 }
 return clock()<challenge.expires
 }
 }
}
