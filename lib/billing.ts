// Browser checkout only accepts a TEST unified checkout produced by the server.
// Amounts: 1 EGP activation, the plan price for a month, or the upgrade difference (server-priced).
export function verifiedCheckout(value:unknown):string{
 if(!value||typeof value!=='object')throw Error('INVALID_CHECKOUT');const v=value as Record<string,unknown>;
 if(v.mode!=='test'||!Number.isSafeInteger(v.amountMinor)||Number(v.amountMinor)<100||Number(v.amountMinor)>99900||typeof v.url!=='string')throw Error('INVALID_CHECKOUT');
 const u=new URL(v.url);if(u.origin!=='https://accept.paymob.com'||u.pathname!=='/unifiedcheckout/'||u.username||u.password||!u.searchParams.get('publicKey')?.startsWith('egy_pk_test_')||!u.searchParams.get('clientSecret'))throw Error('INVALID_CHECKOUT');return u.href;
}
