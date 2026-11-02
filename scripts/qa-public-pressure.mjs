// Bounded anonymous error-path pressure. No signup, email, customer fixtures or business writes.
import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const reportPath=process.argv[2];if(!reportPath)throw Error('Pass a report path');
const config=JSON.parse(await readFile(new URL('../.github/production-public.json',import.meta.url),'utf8'));
assert.equal(config.NEXT_PUBLIC_SUPABASE_URL,'https://pemnpcomfhlbflxkaiur.supabase.co');
const reports=[];
for(const concurrency of[5,10,20]){
 let next=0;const results=[],started=performance.now();
 async function runner(){while(next<40){const index=next++,tick=performance.now();try{
  const malformed=index%2===0;const response=await fetch(config.NEXT_PUBLIC_SUPABASE_URL+'/functions/v1/company-portal',{method:'POST',headers:{apikey:config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,Origin:'https://app.hodoory.com','Content-Type':'application/json'},body:JSON.stringify({action:'branding',tenantId:malformed?'invalid':crypto.randomUUID()}),signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,malformed?400:404);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'),'https://app.hodoory.com');
  await response.json();results.push({ok:true,ms:performance.now()-tick});
 }catch(e){results.push({ok:false,ms:performance.now()-tick,error:e.message})}}}
 await Promise.all(Array.from({length:concurrency},runner));
 const times=results.map(x=>x.ms).sort((a,b)=>a-b);const percentile=q=>Math.round(times[Math.ceil(times.length*q)-1]);
 const report={concurrency,requests:results.length,passed:results.filter(x=>x.ok).length,failed:results.filter(x=>!x.ok),p50Ms:percentile(.5),p95Ms:percentile(.95),elapsedMs:Math.round(performance.now()-started)};
 reports.push(report);await writeFile(reportPath,JSON.stringify({scope:'Anonymous malformed/missing-company HTTP only; not real companies, authenticated business load, payments or device QA',stages:reports},null,2)+'\n');console.log(JSON.stringify(report));
 if(report.failed.length){process.exitCode=1;break;}
}
