// Disposable loopback-only Supabase stack; no hosted project is ever linked.
import{readFile,writeFile,mkdir,cp}from'node:fs/promises';import{resolve,join}from'node:path';import{execFileSync}from'node:child_process';
const repo=resolve(import.meta.dirname,'../..'),work=process.env.HODOORY_UI_WORKDIR;if(!work||!process.env.RUNNER_TEMP||!resolve(work).startsWith(resolve(process.env.RUNNER_TEMP)+'/'))throw Error('RUNNER_TEMP_STACK_REQUIRED');
const cli=join(import.meta.dirname,'node_modules/.bin/supabase');await mkdir(work,{recursive:true});execFileSync(cli,['init','--yes','--workdir',work],{stdio:'inherit'});
const path=join(work,'supabase/config.toml');let cfg=await readFile(path,'utf8');
function setting(section,key,value){const pattern=new RegExp('(\\['+section.replaceAll('.','\\.')+'\\][\\s\\S]*?\\n)'+key+'\\s*=.*');if(!pattern.test(cfg))throw Error('CONFIG_KEY_MISSING '+section+'.'+key);cfg=cfg.replace(pattern,'$1'+key+' = '+value)}
cfg=cfg.replace(/^project_id\s*=.*$/m,'project_id = "hodoory-ui-ci"');setting('auth','site_url','"http://127.0.0.1:4173"');setting('auth','additional_redirect_urls','["http://127.0.0.1:4173/**"]');setting('db.seed','enabled','false');
// Cloudflare metadata does not exist locally. Adapt only the copied portal's
// rate-limit identity. Real Auth, memberships, SQL permissions and RPCs remain.
for(const name of['_shared','company-portal','attendance-media','employee-documents','public-config'])await cp(join(repo,'supabase/functions',name),join(work,'supabase/functions',name),{recursive:true});
const portal=join(work,'supabase/functions/company-portal/index.ts');let src=await readFile(portal,'utf8');const anchor='const ip=managedClientIp(request,url());';if(!src.includes(anchor))throw Error('PORTAL_LOCAL_ADAPTER_ANCHOR_CHANGED');src=src.replace(anchor,"const ip='127.0.0.1'; // Disposable gateway identity; never production.");await writeFile(portal,src);
for(const name of['company-portal','attendance-media','employee-documents','public-config'])cfg+='\n[functions.'+name+']\nverify_jwt = false\n';await writeFile(path,cfg);
console.log('Prepared isolated local stack. Production functions remain unchanged.');
