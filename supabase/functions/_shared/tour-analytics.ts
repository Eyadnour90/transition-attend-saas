type Worker=(action:string,body:Record<string,unknown>)=>Promise<unknown>;
// No external IP lookup. CF-IPCountry is provided by the existing managed proxy.
export async function recordTourVisit(worker:Worker,ip:string,outcome:string,country=''){
 try{await worker('tour.visit',{ip,outcome,country:/^[A-Z]{2}$/.test(country)&&!['XX','T1'].includes(country)?country:''})}catch{}
}
