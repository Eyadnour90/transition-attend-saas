import test from 'node:test';
import assert from 'node:assert/strict';
import {requirePlatformOwner} from '../lib/platform.ts';

function client({role='platform_owner',confirmed=true,userError=null,rpcError=null}={}){
  let calls=0;
  return {auth:{getUser:async()=>({data:{user:{id:'verified-operator',email_confirmed_at:confirmed?'2026-11-01':null,user_metadata:{role:'platform_owner'}}},error:userError})},rpc:async()=>{calls++;return {data:{role},error:rpcError}},calls:()=>calls};
}
test('private presentation requires a server-verified user and active owner role',async()=>{
  const c=client();assert.equal(await requirePlatformOwner(c),'verified-operator');assert.equal(c.calls(),1);
});
test('customer and support cannot open owner presentation even with owner user metadata',async()=>{
  for(const role of ['customer','support',null])await assert.rejects(requirePlatformOwner(client({role})),/FORBIDDEN/);
});
test('unconfirmed or invalid sessions fail closed before loading operator identity',async()=>{
  for(const options of [{confirmed:false},{userError:Error('INVALID_JWT')}]){const c=client(options);await assert.rejects(requirePlatformOwner(c),/UNAUTHENTICATED/);assert.equal(c.calls(),0)}
  await assert.rejects(requirePlatformOwner(null),/NOT_CONNECTED/);
});
test('identity outages and subsequent role revocation close access',async()=>{
  await assert.rejects(requirePlatformOwner(client({rpcError:Error('UNAVAILABLE')})),/UNAVAILABLE/);
  const c=client();await requirePlatformOwner(c);c.rpc=async()=>({data:{role:'customer'},error:null});await assert.rejects(requirePlatformOwner(c),/FORBIDDEN/);
});
