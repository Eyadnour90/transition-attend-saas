// Saved-card TOKEN callback signature, card label on transactions, and the MOTO integration.
import test from 'node:test';import assert from 'node:assert/strict';import{createHmac}from'node:crypto';
import{verifyPaymobToken,tokenCanonical,normalizeToken,normalizePaymob}from'../supabase/functions/_shared/paymob.ts';
import{verifiedCheckout}from'../lib/billing.ts';
const secret='fictional-HMAC-test-fixture-only';
const token={card_subtype:'MasterCard',created_at:'2026-12-20T10:00:00.000000',email:'qa@example.invalid',id:991,masked_pan:'xxxx-xxxx-xxxx-2346',merchant_id:3456,order_id:1234567,token:'fictional_token_value_123'};
test('TOKEN callback uses the 8 documented fields in order and rejects tampering',async()=>{
 assert.equal(tokenCanonical(token),'MasterCard2026-12-20T10:00:00.000000qa@example.invalid991xxxx-xxxx-xxxx-234634561234567fictional_token_value_123');
 const sig=createHmac('sha512',secret).update(tokenCanonical(token)).digest('hex');
 assert(await verifyPaymobToken(token,sig,secret));
 assert(!await verifyPaymobToken({...token,token:'other_token_value_99'},sig,secret));
 assert(!await verifyPaymobToken(token,sig,'other'));
 const broken={...token};delete broken.email;assert(!await verifyPaymobToken(broken,sig,secret));
 assert.deepEqual(normalizeToken(token),{orderId:'1234567',token:'fictional_token_value_123',masked:'xxxx-xxxx-xxxx-2346',subtype:'MasterCard'});
 assert.throws(()=>normalizeToken({...token,token:'x'}));
});
const event=(o={})=>({amount_cents:99900,created_at:'x',currency:'EGP',error_occured:false,has_parent_transaction:false,id:7654321,integration_id:12345,is_3d_secure:true,is_auth:false,is_capture:false,is_refunded:false,is_standalone_payment:true,is_voided:false,order:{id:1234567},owner:3456,pending:false,source_data:{pan:'2346',sub_type:'MasterCard',type:'card'},success:true,...o});
test('transactions accept the card or MOTO integration only, and carry a card label',()=>{
 assert.equal(normalizePaymob(event(),[12345,54321]).card,'MasterCard 2346');
 assert.equal(normalizePaymob(event({integration_id:54321}),[12345,54321]).state,'confirmed');
 assert.throws(()=>normalizePaymob(event({integration_id:999}),[12345,54321]));
 assert.throws(()=>normalizePaymob(event({integration_id:54321}),[12345,0]));
});
test('browser accepts server-priced TEST amounts from 1 EGP to the Premium month',()=>{
 const url='https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_x&clientSecret=y';
 for(const amountMinor of[100,10000,69900,99900])assert.equal(verifiedCheckout({url,mode:'test',amountMinor}),url);
 for(const amountMinor of[99,1,100000,150.5])assert.throws(()=>verifiedCheckout({url,mode:'test',amountMinor}));
});
