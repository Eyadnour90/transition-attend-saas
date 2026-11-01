// Fail closed until a payment gateway, signed-event format, prices and currencies are approved.
// Never accept a browser success redirect or an unsigned tenant/plan/amount as payment evidence.
import{response}from'../_shared/runtime.ts';
Deno.serve(request=>response(request,{error:'PAYMENT_PROVIDER_NOT_CONFIGURED'},503));
