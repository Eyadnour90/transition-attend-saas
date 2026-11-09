import assert from'node:assert/strict';
export function ensureTest(co){assert.equal(co.checkout?.mode,'test');assert.equal(co.checkout.amountMinor,co.plan==='premium'?99900:69900);const u=new URL(co.checkout.url);assert.equal(u.origin,'https://accept.paymob.com');assert.equal(u.pathname,'/unifiedcheckout/');assert(u.searchParams.get('publicKey')?.startsWith('egy_pk_test_'));}
export async function formInfo(page){const result=[];for(const frame of page.frames()){try{result.push({origin:new URL(frame.url()).origin,inputs:await frame.locator('input').evaluateAll(nodes=>nodes.map(n=>({type:n.type,name:n.name,id:n.id,placeholder:n.placeholder,autocomplete:n.autocomplete}))),buttons:await frame.getByRole('button').allTextContents()})}catch{}}return result}
export async function fillCard(page){
 let filled=new Set();
 for(const frame of page.frames()){
  const inputs=frame.locator('input');for(let i=0;i<await inputs.count();i++){
   const input=inputs.nth(i);if(!await input.isVisible()||!await input.isEnabled())continue;
   const a=await input.evaluate(n=>({type:n.type,name:n.name,id:n.id,placeholder:n.placeholder,autocomplete:n.autocomplete})),text=Object.values(a).join(' ');let value,kind;
   if(/cc-number|card.?number|cardnumber|\bpan\b|رقم.*(?:بطاقة|كارت)/i.test(text)){value='5123456789012346';kind='number'}
   else if(/cc-csc|cvv|cvc|security.?code/i.test(text)){value='123';kind='cvv'}
   else if(/cc-exp-month|exp.*month|\bmm\b|\bmonth\b/i.test(text)&&!/(year|yy)/i.test(text)){value='01';kind='month'}
   else if(/cc-exp-year|exp.*year|\byy\b|\byyyy\b|\byear\b/i.test(text)&&!/(month|mm)/i.test(text)){value='2039';kind='year'}
   else if(/cc-exp|expiry|expiration|expdate|mm.*yy/i.test(text)){value='01/39';kind='expiry'}
   else if(/cc-name|card.?holder|holder.?name|name.?on.?card/i.test(text)){value='Test Account';kind='name'}
   if(value){await input.fill(value);filled.add(kind)}
  }
 }
 assert(filled.has('number')&&filled.has('cvv')&&(filled.has('expiry')||filled.has('month')&&filled.has('year')),'TEST_CARD_FIELDS_NOT_IDENTIFIED');
}
