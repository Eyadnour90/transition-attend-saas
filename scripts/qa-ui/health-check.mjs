import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
export async function verify({companies,login,rpc}){
 const co=companies.at(-1),c=await login(co.owner.email),other=await login(co.owner.email);
 const health=(client,id=co.id,event=null)=>client.rpc('hodoory_health',{p_tenant:id,p_event:event});
 assert.ok((await health(c,companies[0].id)).error);
 assert.ok((await health(c)).data?.sessions.length>=2);
 for(let i=0;i<3;i++)assert.equal((await health(c,co.id,'runtime')).error,null);
 assert.equal((await health(c)).data.errors,3);
 assert.equal((await c.auth.signOut({scope:'others'})).error,null);
 assert.ok((await health(other)).error);
 const {data,error}=await c.auth.mfa.enroll({factorType:'totp'});if(error)throw error;
 const bits=[...data.totp.secret.replace(/=/g,'')].map(x=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(x).toString(2).padStart(5,'0')).join('');
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const hash=createHmac('sha1',Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)))).update(counter).digest();
 const code=String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
 const ok=await c.auth.mfa.challengeAndVerify({factorId:data.id,code});if(ok.error)throw ok.error;
 assert.equal((await health(c)).error,null);
 const weak=await login(co.owner.email);assert.ok((await health(weak)).error);
 assert.equal((await c.auth.mfa.unenroll({factorId:data.id})).error,null);
 assert.equal((await health(weak)).error,null);
 console.log('QA_HEALTH_verified TOTP session invalidation alerts and isolation');
}
