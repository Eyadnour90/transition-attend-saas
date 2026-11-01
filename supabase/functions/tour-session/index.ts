import{worker,cors,response}from'../_shared/runtime.ts';
Deno.serve(async request=>{if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});if(request.method!=='POST')return response(request,{error:'METHOD_NOT_ALLOWED'},405);
// Configure only a header which the deployment proxy overwrites. Never accept an IP in JSON.
const header=Deno.env.get('TOUR_TRUSTED_IP_HEADER');if(!header)return response(request,{error:'TOUR_IP_SOURCE_NOT_CONFIGURED'},503);
const raw=request.headers.get(header)||'',hops=Number(Deno.env.get('TOUR_TRUSTED_PROXY_HOPS')||'1');const chain=raw.split(',').map(x=>x.trim());const ip=chain.at(-hops);if(!ip||!Number.isInteger(hops)||hops<1||hops>8||!/^[\da-fA-F:.]+$/.test(ip))return response(request,{error:'IP_UNAVAILABLE'},400);
try{const body=await request.json();if(!['start','check'].includes(body.action))return response(request,{error:'INVALID_ACTION'},400);const data=await worker(body.action==='start'?'tour.start':'tour.check',{ip,token:body.token});return response(request,data)}catch{return response(request,{error:'TOUR_UNAVAILABLE_OR_EXPIRED'},403)}});
