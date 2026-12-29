type Worker=(action:string,body:Record<string,unknown>)=>Promise<unknown>;
// Approximate lookup is authorized by the platform owner. No browser geolocation.
export async function recordTourVisit(worker:Worker,ip:string,outcome:string,country='',fetcher:typeof fetch=fetch,vid=''){
 const fallback=/^[A-Z]{2}$/.test(country)&&!['XX','T1'].includes(country)?country:'';
 try{const visit=await worker('tour.visit',{ip,outcome,country:fallback,...(vid?{vid}:{})})as{id?:string;lookup?:boolean};if(!visit.id||!visit.lookup)return;
 let geo:Record<string,unknown>={id:visit.id,ip,country:fallback,source:'unavailable',region:'',city:''};
 try{const r=await fetcher('https://ipwho.is/'+encodeURIComponent(ip)+'?fields=success,country_code,region,city',{signal:AbortSignal.timeout(2500),redirect:'error'});if(r.ok){const data=await r.json();if(data.success===true){geo={...geo,source:'ipwho.is',country:typeof data.country_code==='string'&&/^[A-Z]{2}$/.test(data.country_code)?data.country_code:fallback,region:typeof data.region==='string'?data.region.slice(0,100):'',city:typeof data.city==='string'?data.city.slice(0,100):''};}}}catch{}
 await worker('tour.geo',geo);
 }catch{}
}
