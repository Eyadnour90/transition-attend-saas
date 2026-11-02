// Bounded anonymous HTTP gateway QA. Does not authenticate, send emails or mutate business data.
import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const[fixturePath,reportPath]=process.argv.slice(2);if(!fixturePath||!reportPath)throw Error('Pass fixture and report paths');
const fixtures=JSON.parse(await readFile(fixturePath,'utf8'));assert.equal(fixtures.length,20);
const config=JSON.parse(await readFile(new URL('../.github/production-public.json',import.meta.url),'utf8'));
assert.equal(config.NEXT_PUBLIC_SUPABASE_URL,'https://pemnpcomfhlbflxkaiur.supabase.co');
const cases=[];for(const company of fixtures){
 cases.push({name:'branding',body:{action:'branding',tenantId:company.id},status:200,check:data=>{assert.equal(data.id,company.id);assert.equal(data.name,company.name);assert.deepEqual(Object.keys(data).sort(),['id','logo','name','theme'])}});
 cases.push({name:'listed-email',body:{action:'eligibility',tenantId:company.id,email:company.email},status:200,check:data=>assert.deepEqual(data,{allowed:true})});
 cases.push({name:'foreign-email',body:{action:'eligibility',tenantId:company.id,email:'stranger@example.invalid'},status:200,check:data=>assert.deepEqual(data,{allowed:false})});
 cases.push({name:'invalid-link',body:{action:'branding',tenantId:'not-a-company'},status:400});
 cases.push({name:'missing-company',body:{action:'branding',tenantId:crypto.randomUUID()},status:404});
}
const results=[];let next=0;const start=performance.now();
async function runner(){while(next<cases.length){const item=cases[next++],tick=performance.now();try{
 const response=await fetch(config.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/company-portal',{method:'POST',headers:{apikey:config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,Origin:'https://app.hodoory.com','Content-Type':'application/json'},body:JSON.stringify(item.body),signal:AbortSignal.timeout(15000)});
 const data=await response.json();assert.equal(response.status,item.status,JSON.stringify(data));assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('access-control-allow-origin'),'https://app.hodoory.com');item.check?.(data);results.push({name:item.name,ok:true,status:response.status,ms:performance.now()-tick});
 }catch(error){results.push({name:item.name,ok:false,error:error.message.slice(0,300),ms:performance.now()-tick})}}}
await Promise.all(Array.from({length:10},runner));
const times=results.map(x=>x.ms).sort((a,b)=>a-b),percentile=q=>Math.round(times[Math.min(times.length-1,Math.ceil(times.length*q)-1)]*100)/100;
const report={companies:fixtures.length,requests:cases.length,concurrency:10,passed:results.filter(x=>x.ok).length,failed:results.filter(x=>!x.ok),p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),elapsedMs:Math.round(performance.now()-start),scope:'Anonymous branding/eligibility HTTP only; not authenticated business load, SMTP or device QA'};
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(report.failed.length)process.exitCode=1;
