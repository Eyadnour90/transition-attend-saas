// Disposable loopback-only Supabase stack; no hosted project is ever linked.
import{readFile,writeFile,mkdir,cp}from'node:fs/promises';import{resolve,join}from'node:path';import{execFileSync}from'node:child_process';
const repo=resolve(import.meta.dirname,'../..'),work=process.env.HODOORY_UI_WORKDIR;if(!work||!process.env.RUNNER_TEMP||!resolve(work).startsWith(resolve(process.env.RUNNER_TEMP)+'/'))throw Error('RUNNER_TEMP_STACK_REQUIRED');
const cli=join(import.meta.dirname,'node_modules/.bin/supabase');await mkdir(work,{recursive:true});execFileSync(cli,['init','--yes','--workdir',work],{stdio:'inherit'});
const path=join(work,'supabase/config.toml');let cfg=await readFile(path,'utf8');
function setting(section,key,value){const pattern=new RegExp('(\\['+section.replaceAll('.','\\.')+'\\][\\s\\S]*?\\n)'+key+'\\s*=.*');if(!pattern.test(cfg))throw Error('CONFIG_KEY_MISSING '+section+'.'+key);cfg=cfg.replace(pattern,'$1'+key+' = '+value)}
cfg=cfg.replace(/^project_id\s*=.*$/m,'project_id = "hodoory-ui-ci"');setting('auth','site_url','"http://127.0.0.1:4173"');setting('auth','additional_redirect_urls','["http://127.0.0.1:4173/**"]');setting('db.seed','enabled','false');setting('auth.email','enable_confirmations','true');setting('auth.rate_limit','email_sent','100');setting('auth.rate_limit','sign_in_sign_ups','1000');
// Cloudflare metadata does not exist locally. Adapt only the copied portal's
// rate-limit identity. Real Auth, memberships, SQL permissions and RPCs remain.
for(const name of['_shared','company-portal','attendance-media','employee-documents','public-config','billing-checkout','billing-enroll','billing-webhook'])await cp(join(repo,'supabase/functions',name),join(work,'supabase/functions',name),{recursive:true});
const portal=join(work,'supabase/functions/company-portal/index.ts');let src=await readFile(portal,'utf8');const anchor='const ip=managedClientIp(request,url());';if(!src.includes(anchor))throw Error('PORTAL_LOCAL_ADAPTER_ANCHOR_CHANGED');src=src.replace(anchor,"const ip='127.0.0.1'; // Disposable gateway identity; never production.");await writeFile(portal,src);
for(const name of['company-portal','attendance-media','employee-documents','public-config','billing-checkout','billing-enroll','billing-webhook'])cfg+='\n[functions.'+name+']\nverify_jwt = false\n';await writeFile(path,cfg);
console.log('Prepared isolated local stack. Production functions remain unchanged.');

// The container's internal Storage origin is unreachable by the host browser.
// Rewrite only the copied document handler's signed URL origin; keep the real
// signed path/token/expiry and all Auth/SQL/Storage checks unchanged.
const doc=join(work,'supabase/functions/employee-documents/index.ts');
await writeFile(doc,`import{admin,user,response}from'../_shared/runtime.ts';
import{employeeDocumentHandler}from'../_shared/employee-document-handler.ts';
Deno.serve(employeeDocumentHandler({admin,user,response:(r:Request,b:any,status?:number)=>{
 if(b?.url){const u=new URL(b.url);if(u.origin!=='http://127.0.0.1:54321'){
  if(!u.pathname.startsWith('/storage/v1/object/sign/attend-employee-documents/')||!['kong','supabase_kong_hodoory-ui-ci','host.docker.internal'].includes(u.hostname))throw Error('UNEXPECTED_LOCAL_SIGNED_ORIGIN');
  u.protocol='http:';u.host='127.0.0.1:54321';b={...b,url:u.href};
 }}return response(r,b,status);
}}));`);

// Substitute only the external gateway boundary in disposable copies. The real
// enrollment, Auth, price calculation, order binding and webhook code still run.
for(const name of ['billing-checkout','billing-enroll']){
 const target=join(work,'supabase/functions',name,'index.ts');
 let source=await readFile(target,'utf8');
 const endpoint="'https://accept.paymob.com/v1/intention/'";
 if(!source.includes(endpoint))throw Error('QA_GATEWAY_ANCHOR_CHANGED');
 source=source.replace(endpoint,"Deno.env.get('SUPABASE_URL')!+'/functions/v1/qa-paymob-provider'");
 await writeFile(target,source);
}
await mkdir(join(work,'supabase/functions/qa-paymob-provider'),{recursive:true});
await writeFile(join(work,'supabase/functions/qa-paymob-provider/index.ts'),`
import{admin}from'../_shared/runtime.ts';
Deno.serve(async r=>{
 if(r.headers.get('authorization')!=='Token egy_sk_test_fixture')return new Response('Forbidden',{status:403});
 const body=await r.json(),order=8000000+crypto.getRandomValues(new Uint32Array(1))[0];
 const result=await admin().rpc('qa_provider_capture',{p_body:body,p_order:order});
 if(result.error)return new Response('Capture failed',{status:500});
 return Response.json({id:'qa-'+order,intention_order_id:order,client_secret:'qa-fixture-only'});
});`);
await writeFile(path,(await readFile(path,'utf8'))+'\n[functions.qa-paymob-provider]\nverify_jwt = false\n');
