import{cfg,login,persist}from'./runtime.mjs';
for(const co of cfg.companies){const c=await login(co.short+'-owner');const r=await c.functions.invoke('billing-checkout',{body:{tenantId:co.id,plan:co.plan,mode:'setup',paymentMethod:'card'}});let body=r.data;if(r.error){try{body=await r.error.context.json()}catch{}}console.log(JSON.stringify({short:co.short,status:r.error?.context?.status,error:body?.error,mode:body?.mode,amountMinor:body?.amountMinor,checkoutOrigin:body?.url?new URL(body.url).origin:null}));if(body?.url){co.checkout=body;await persist();}}
process.exit(0);
