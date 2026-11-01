import{worker,cors,response}from'../_shared/runtime.ts';
Deno.serve(async request=>{if(request.method==='OPTIONS')return new Response(null,{headers:cors(request)});try{return response(request,await worker('config.public'))}catch{return response(request,{error:'CONFIG_NOT_READY'},503)}});
