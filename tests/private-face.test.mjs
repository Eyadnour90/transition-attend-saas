import {test} from 'node:test';
import assert from 'node:assert/strict';
import {privateVerification} from '../scripts/private-face/verify.mjs';
test('synthetic model outputs only: bind one-time challenge to company, session, employee, action, pose and approved template',async()=>{
 let now=100,enabled=true,live=0.99,vector=[1,0],poses=[],approved=true;
 const map=new Map(),auth={tenant:'a',employee:'b',session:'c',action:'in'};
 const v=privateVerification({store:{put:(k,x)=>map.set(k,x),take:k=>{const x=map.get(k);map.delete(k);return x}},
 policyFor:()=>({enabled,version:'test',match:.9,live:.95}),clock:()=>now,templateFor:()=>({approved,version:'test',vector:[1,0]}),
 model:{version:'test',infer:frame=>[{live,vector,pose:poses[frame[0]]}]}});
 const frames=[0,1,2,3].map(i=>Uint8Array.of(i));
 async function issue(){const c=await v.issue(auth);poses=c.order;return c.id}
 const check=id=>v.verify(auth,id,frames);
 const id=await issue();assert.equal(await check(id),true);assert.equal(await check(id),false);
 for(const k of Object.keys(auth))assert.equal(await v.verify({...auth,[k]:k==='action'?'out':'wrong'},await issue(),frames),false);
 const stale=await issue();now+=31000;assert.equal(await check(stale),false);
 const wrong=await issue();poses.reverse();assert.equal(await check(wrong),false);
 live=.1;assert.equal(await check(await issue()),false);live=.99;
 vector=[0,1];assert.equal(await check(await issue()),false);vector=[1,0];
 approved=false;assert.equal(await check(await issue()),false);
 enabled=false;await assert.rejects(issue(),/DISABLED/)
});
