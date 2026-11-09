// Actual Paymob TEST hosted checkout only. No live keys, real cards or synthetic callbacks.
import{chromium}from'../qa-ui/node_modules/playwright-core/index.mjs';import{writeFile}from'node:fs/promises';import{join}from'node:path';import assert from'node:assert/strict';
import{cfg,origin,directory,step,finish,state,login,rpc,persist,clean}from'./runtime.mjs';
const browser=await chromium.launch({headless:true});
import{ensureTest,formInfo,fillCard}from'./paymob-page.mjs';
try{for(const co of cfg.companies){await step('actual Paymob TEST checkout '+co.plan,async()=>{
 ensureTest(co);if(co.actualPaymentProof){const p=await rpc(await login(co.short+'-owner'),'hodoory_payment_status',{p_transaction_id:co.actualPaymentProof.transactionId});assert.equal(p.status,'confirmed');return{reusedConfirmedTestReceipt:true,transactionId:p.transactionId}}
 const context=await browser.newContext({locale:'en-US'}),page=await context.newPage();let transactionId='';page.on('framenavigated',frame=>{if(frame!==page.mainFrame())return;try{const u=new URL(frame.url());if(u.origin===origin&&u.pathname==='/billing/return/')transactionId=u.searchParams.get('id')||transactionId}catch{}});
 try{
  await page.goto(origin+'/company/?id='+co.id);await page.locator('[name=email]').fill(co.owner.email);await page.locator('[name=password]').fill(cfg.password);await page.getByRole('button',{name:'الدخول للسيستم',exact:true}).click();await page.locator('.subscription-block').waitFor({timeout:30000});
  await page.goto(co.checkout.url,{waitUntil:'domcontentloaded',timeout:45000});await page.waitForTimeout(4000);
  await writeFile(join(directory,'checkout-'+co.short+'-form.json'),JSON.stringify(await formInfo(page),null,2));
  await page.screenshot({path:join(directory,'checkout-'+co.short+'-before.png'),fullPage:true});
  // Official public Paymob sandbox card: test-credentials.md (never used with live keys).
  await fillCard(page);
  const buttons=page.getByRole('button').filter({hasText:/pay|دفع|ادفع|confirm|تأكيد/i});let submit;
  for(const b of await buttons.all())if(await b.isVisible()&&await b.isEnabled()){submit=b;break}assert(submit,'NO_TEST_CHECKOUT_SUBMIT');await submit.click();
  for(let n=0;n<30&&!transactionId;n++){
   // Paymob's sandbox may display an explicit transaction simulation selector.
   for(const frame of page.frames()){
    const success=frame.getByRole('button').filter({hasText:/^(success|successful|approve|successful transaction|نجاح|معاملة ناجحة)$/i});
    if(await success.count()===1&&await success.isVisible())await success.click();
   }
   await page.waitForTimeout(2000);
  }
  if(!transactionId){await writeFile(join(directory,'checkout-'+co.short+'-after-form.json'),JSON.stringify(await formInfo(page),null,2));throw Error('NO_PROVIDER_RETURN: '+clean((await page.locator('body').innerText()).slice(0,1800)))}
  assert(/^[1-9][0-9]+$/.test(transactionId));let receipt;
  for(let i=0;i<20;i++){receipt=await rpc(await login(co.short+'-owner'),'hodoory_payment_status',{p_transaction_id:transactionId});if(receipt.status==='confirmed')break;await page.waitForTimeout(1500)}
  assert.equal(receipt.status,'confirmed','PROVIDER_CALLBACK_NOT_CONFIRMED');assert.equal(receipt.mode,'test');assert.equal(receipt.tenantId,co.id);assert.equal(receipt.amountMinor,co.plan==='premium'?99900:69900);
  const s=await state(co);assert.equal(s.company.billingStatus,'trial');co.actualPaymentProof=receipt;await persist();await page.screenshot({path:join(directory,'checkout-'+co.short+'-confirmed.png'),fullPage:true});return{transactionId,amountMinor:receipt.amountMinor,mode:'test',trialActivated:true};
 }catch(e){await page.screenshot({path:join(directory,'checkout-'+co.short+'-failure.png'),fullPage:true}).catch(()=>{});throw e}finally{await context.close()}
})}}finally{await browser.close();const result=await finish('payments');if(!result.passed)process.exitCode=1}
