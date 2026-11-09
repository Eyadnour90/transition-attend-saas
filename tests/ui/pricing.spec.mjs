import{test,expect,fixture as f}from'./helpers.mjs';
import{readFile}from'node:fs/promises';import{join}from'node:path';import pg from'../../scripts/qa-ui/node_modules/pg/lib/index.js';
const status=JSON.parse(await readFile(join(process.env.HODOORY_UI_WORKDIR,'status.json'),'utf8'));
const dbUrl=status.DB_URL||status.db_url;
if(new URL(dbUrl).hostname!=='127.0.0.1'||new URL(dbUrl).port!=='54322')throw Error('LOCAL_PRICE_TEST_ONLY');
for(const [plan,amount]of [['standard',69900],['premium',99900]])test('DOM and forged request cannot lower '+plan+' price or activate an underpayment',async({page,context})=>{
 await page.goto('/');const card=page.locator('.plan-card'+(plan==='premium'?'.featured':':not(.featured)'));
 await expect(card.locator('.plan-price strong')).toHaveText(String(amount/100));
 await card.locator('.plan-price strong').evaluate(el=>{el.textContent='1'});
 await expect(card.locator('.plan-price strong')).toHaveText('1');
 await card.getByRole('button',{name:'ابدأ تجربتك',exact:true}).click();
 const email='tamper-'+plan+'@example.invalid';
 for(const [key,value]of Object.entries({email,name:'Fictional pricing QA',password:f.password,confirmPassword:f.password,company:'Price tamper '+plan,phone:'01000000000',address:'Fictional street',city:'Cairo',postalCode:'11511'}))await page.locator('[name='+key+']').fill(value);
 await page.locator('[name=termsAccepted]').check();await page.locator('[name=consent]').check();
 let requestSeen=false;
 await context.route('**/functions/v1/billing-enroll',async route=>{
  const b=route.request().postDataJSON();if(b?.action!=='begin')return route.continue();
  expect(b.profile.plan).toBe(plan);requestSeen=true;
  return route.continue({postData:JSON.stringify({...b,amount:1,amountMinor:100,currency:'USD',price:1,plan:'premium',profile:{...b.profile,price:1,amountMinor:100,monthlyPriceMinor:100,currency:'USD'}})});
 });
 // Stop at a synthetic checkout page. No request reaches the actual gateway.
 await context.route('https://accept.paymob.com/unifiedcheckout/**',route=>route.fulfill({contentType:'text/html',body:'<h1>Isolated gateway boundary — no payment</h1>'}));
 const response=page.waitForResponse(r=>r.url().endsWith('/functions/v1/billing-enroll')&&r.request().method()==='POST');
 await page.locator('.entry-submit').click();const result=await(await response).json();expect(result.error).toBeUndefined();expect(result.amountMinor).toBe(amount);expect(requestSeen).toBe(true);
 await expect(page.getByRole('heading',{name:'Isolated gateway boundary — no payment'})).toBeVisible();
 const db=new pg.Client({connectionString:dbUrl});await db.connect();try{
  const row=(await db.query(`select a.*,q.body gateway,t.payload company from attend_private.billing_attempts a join auth.users u on u.id=a.user_id join attend_private.qa_gateway_requests q on q.id=a.id join attend_private.tenants t on t.id=a.tenant_id where u.email=$1`,[email])).rows[0];
  expect(row.plan).toBe(plan);expect(Number(row.amount_minor)).toBe(amount);expect(row.gateway.amount).toBe(amount);expect(row.gateway.currency).toBe('EGP');expect(row.gateway.items).toMatchObject([{amount,quantity:1}]);expect(row.company.billingStatus).toBe('pending_verification');
  const callback={mode:'test',transactionId:plan==='premium'?'9900002':'9900001',orderId:row.order_id,integrationId:'12345',amountMinor:100,currency:'EGP',state:'confirmed'};
  await db.query('begin');await db.query('set local role service_role');
  await expect(db.query("select public.hodoory_billing_service('callback',$1)",[callback])).rejects.toThrow('PAYMENT_MISMATCH');await db.query('rollback');
  expect(Number((await db.query('select count(*) n from attend_private.trial_claims where tenant_id=$1',[row.tenant_id])).rows[0].n)).toBe(0);
  expect((await db.query('select email_confirmed_at from auth.users where id=$1',[row.user_id])).rows[0].email_confirmed_at).toBeNull();
 }finally{await db.end()}
});
