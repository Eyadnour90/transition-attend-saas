import{readFile}from'node:fs/promises';
const env=Object.fromEntries((await readFile(new URL('../.env.local',import.meta.url),'utf8')).split('\n').filter(s=>s.includes('=')).map(s=>{const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)]}));
const url=env.NEXT_PUBLIC_SUPABASE_URL,key=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const probes=[['anonymous workspace','/rest/v1/rpc/attend_workspace',401,{p_tenant:null,p_month:null}],['anonymous media','/functions/v1/attendance-media',401,{}],['unauthorized maintenance','/functions/v1/maintenance',401,{}],['unauthorized push','/functions/v1/push-dispatch',401,{}],['unsigned billing webhook','/functions/v1/billing-webhook',503,{}]];
for(const[name,path,expected,body]of probes){const r=await fetch(url+path,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(body)});if(r.status!==expected)throw Error(name+': expected '+expected+', got '+r.status+' '+await r.text());console.log(name+': '+r.status+' PASS')}
