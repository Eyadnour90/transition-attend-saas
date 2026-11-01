import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managedClientIp, tourHandler} from '../supabase/functions/_shared/tour-handler.ts';
import {tourResult, tourErrorText, TourError} from '../lib/tour-session.ts';

const project='https://pemnpcomfhlbflxkaiur.supabase.co';
const makeRequest=(body,headers={})=>new Request(project+'/functions/v1/tour-session',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
const reply=(_request,body,status=200)=>Response.json(body,{status});
test('managed tour IP ignores JSON and forwarded chains and rejects malformed CF headers',()=>{
  assert.equal(managedClientIp(makeRequest({ip:'192.0.2.1'},{'x-forwarded-for':'192.0.2.1'}),project),null);
  assert.equal(managedClientIp(makeRequest({},{'cf-connecting-ip':'203.0.113.8','x-forwarded-for':'192.0.2.1'}),project),'203.0.113.8');
  for(const ip of ['999.1.1.1','203.0.113.8,192.0.2.1','1.2.3','::invalid','fe80::1%eth0'])assert.equal(managedClientIp(makeRequest({},{'cf-connecting-ip':ip}),project),null);
  assert.equal(managedClientIp(makeRequest({},{'cf-connecting-ip':'2001:db8::1'}),project),'2001:db8::1');
  assert.equal(managedClientIp(makeRequest({},{'cf-connecting-ip':'203.0.113.8'}),'https://other.example'),null);
});
test('tour service failures never pretend a network has used its tour',async()=>{
  let calls=0;
  const handler=tourHandler({worker:async()=>{calls++;throw {message:'database unavailable'}},ip:()=>null,response:reply,cors:()=>({})});
  assert.equal((await handler(makeRequest({action:'start'}))).status,503);assert.equal(calls,0);
  for(const [message,status,code] of [['database unavailable',503,'TOUR_UNAVAILABLE'],['TOUR_NOT_CONFIGURED',503,'TOUR_UNAVAILABLE'],['TOUR_ALREADY_USED',409,'TOUR_ALREADY_USED'],['TOUR_EXPIRED',410,'TOUR_EXPIRED']]){
    const h=tourHandler({worker:async()=>{throw {message}},ip:()=> '203.0.113.8',response:reply,cors:()=>({})});
    const r=await h(makeRequest({action:'start'}));assert.equal(r.status,status);assert.deepEqual(await r.json(),{error:code});
  }
});
test('tour start passes only server IP to the worker and returns its original duration',async()=>{
  const token='a'.repeat(64);let sent;
  const h=tourHandler({worker:async(action,body)=>{sent={action,body};return{token,remainingSeconds:600}},ip:()=> '203.0.113.8',response:reply,cors:()=>({})});
  const r=await h(makeRequest({action:'start',ip:'192.0.2.1',duration:99999}));
  assert.equal(r.status,200);assert.equal((await r.json()).remainingSeconds,600);assert.equal(sent.body.ip,'203.0.113.8');assert.equal(sent.body.duration,undefined);
});
test('frontend reads structured tour errors instead of assigning all failures to repeat IP',async()=>{
  for(const code of ['TOUR_ALREADY_USED','TOUR_UNAVAILABLE','IP_UNAVAILABLE']){
    await assert.rejects(tourResult({data:null,error:{context:Response.json({error:code},{status:503})}}),error=>error instanceof TourError&&error.code===code);
  }
  assert.match(tourErrorText(new TourError('TOUR_UNAVAILABLE'),false),/retry/);
  assert.doesNotMatch(tourErrorText(new TourError('TOUR_UNAVAILABLE'),true),/سبق استخدام/);
  assert.match(tourErrorText(new TourError('TOUR_ALREADY_USED'),true),/سبق استخدام/);
});
