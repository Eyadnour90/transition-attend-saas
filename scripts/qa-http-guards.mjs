// Bounded anonymous HTTP probes against the dedicated app's public configuration.
// No real users, passwords, signed sessions, photos or payment events are created.
import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const config=JSON.parse(await readFile(new URL('../.github/production-public.json',import.meta.url),'utf8')),base=config.NEXT_PUBLIC_SUPABASE_URL,key=config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert(base?.startsWith('https://')&&new URL(base).hostname.endsWith('.supabase.co'));assert(key);if(!key.startsWith('sb_publishable_'))assert.equal(JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role,'anon');
const fake=crypto.randomUUID(),unsigned=Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:fake,role:'service_role',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.';
const probes=[
 ['anonymous workspace','/rest/v1/rpc/attend_workspace',401,{p_tenant:fake,p_month:'2026-11'}],
 ['anonymous identity','/rest/v1/rpc/hodoory_identity',401,{}],
 ['anonymous commands','/rest/v1/rpc/attend_command',401,{p_tenant:fake,p_request:crypto.randomUUID(),p_body:{type:'month.close',month:'2026-11',reason:'QA denied'}}],
 ['private worker wrapper','/rest/v1/rpc/hodoory_worker',401,{p_action:'owner.exists',p_body:{}}],
 ['private service wrapper','/rest/v1/rpc/attend_service',401,{p_action:'media.expired',p_body:{}}],
 ['anonymous media','/functions/v1/attendance-media',401,{}],
 ['unsigned JWT media','/functions/v1/attendance-media',401,{},unsigned],
 ['unsigned JWT workspace','/rest/v1/rpc/attend_workspace',401,{p_tenant:fake,p_month:'2026-11'},unsigned],
 ['unsigned JWT Auth user','/auth/v1/user',403,null,unsigned],
 ['anonymous checkout','/functions/v1/billing-checkout',401,{tenantId:fake,plan:'premium'}],
 ['unauthorized maintenance','/functions/v1/maintenance',401,{}],
 ['unauthorized push','/functions/v1/push-dispatch',401,{}],
 ['malformed billing webhook','/functions/v1/billing-webhook',400,{}],
 ['anonymous billing writer','/rest/v1/rpc/hodoory_billing_service',401,{p_action:'config',p_body:{}}],
 ['anonymous checkout preparation','/rest/v1/rpc/hodoory_checkout_prepare',401,{p_tenant:fake,p_plan:'premium',p_purpose:'auto'}],
 ['anonymous payment proof','/rest/v1/rpc/hodoory_payment_status',401,{p_transaction_id:'1234567'}],
 ['invalid webhook signature','/functions/v1/billing-webhook?hmac='+('0'.repeat(128)),401,{type:'TRANSACTION',obj:{id:1234567}}]
];
const results=[];for(const[name,path,expected,body,token]of probes){const started=performance.now(),response=await fetch(base+path,{method:body===null?'GET':'POST',headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===null?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});const responseText=await response.text();if(name==='unsigned JWT Auth user')assert.equal(JSON.parse(responseText).error_code,'bad_jwt');results.push({name,status:response.status,expected,passed:response.status===expected,elapsedMs:performance.now()-started});console.log(name+': '+response.status+(response.status===expected?' PASS':' FAIL'))}
const report={scope:'Anonymous or unsigned JWT HTTP guards only; not real authenticated sessions, token expiry, password reset delivery or capacity',passed:results.every(x=>x.passed),results};if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');assert(report.passed,'HTTP_GUARD_FAILED');
