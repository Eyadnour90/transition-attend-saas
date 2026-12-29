import{test,expect,fixture as f,client}from'./helpers.mjs';
import{readFile}from'node:fs/promises';import{join}from'node:path';import pg from'../../scripts/qa-ui/node_modules/pg/lib/index.js';
const status=JSON.parse(await readFile(join(process.env.HODOORY_UI_WORKDIR,'status.json'),'utf8'));
const dbUrl=status.DB_URL||status.db_url;
if(new URL(dbUrl).hostname!=='127.0.0.1'||new URL(dbUrl).port!=='54322')throw Error('LOCAL_PRICE_TEST_ONLY');
// Signup charges only the server's 10 EGP activation (whatever the page or request says) and creates
// nothing before payment; renewals charge the server plan price.
for(const [plan,amount]of [['standard',69900],['premium',99900]])test('DOM and forged request cannot change '+plan+' prices or activate an underpayment',async({page,context})=>{
 await page.goto('/');const card=page.locator('.plan-card'+(plan==='premium'?'.featured':':not(.featured)'));
 await expect(card.locator('.plan-price strong')).toHaveText(String(amount/100));
 await card.locator('.plan-price strong').evaluate(el=>{el.textContent='1'});
 await expect(card.locator('.plan-price strong')).toHaveText('1');
 await card.getByRole('button',{name:'ابدأ تجربتك',exact:true}).click();
 const email='tamper-'+plan+'@example.invalid';
 for(const [key,value]of Object.entries({email,name:'Fictional pricing QA',password:f.password,confirmPassword:f.password,company:'Price tamper '+plan,phone:'01000000000',address:'Fictional street',city:'Cairo',postalCode:'11511'}))await page.locator('[name='+key+']').fill(value);
 await page.locator('[name=termsAccepted]').check();await page.locator('[name=consent]').check();
 let requestSeen=false,result;
 await context.route('**/functions/v1/billing-enroll',async route=>{
  const b=route.request().postDataJSON();if(b?.action!=='begin')return route.continue();
  expect(b.profile.plan).toBe(plan);requestSeen=true;
  const real=await route.fetch({postData:JSON.stringify({...b,amount:1,amountMinor:1,currency:'USD',price:1,plan:'premium',profile:{...b.profile,price:1,amountMinor:1,monthlyPriceMinor:1,currency:'USD'}})});
  result=await real.json();return route.fulfill({response:real});
 });
 // Stop at a synthetic checkout page. No request reaches the actual gateway.
 await context.route('https://accept.paymob.com/unifiedcheckout/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<h1>Isolated gateway boundary - no payment</h1>'}));
 await page.locator('.entry-submit').click();
 await expect.poll(()=>!!result).toBe(true);expect(result.error).toBeUndefined();expect(result.amountMinor).toBe(1000);expect(requestSeen).toBe(true);
 await expect(page.getByRole('heading',{name:'Isolated gateway boundary - no payment'})).toBeVisible();
 const db=new pg.Client({connectionString:dbUrl});await db.connect();try{
  const row=(await db.query(`select a.*,q.body gateway,s.profile signup from attend_private.billing_attempts a join attend_private.signups s on s.id=a.signup_id join attend_private.qa_gateway_requests q on q.id=a.id where s.email=$1`,[email])).rows[0];
  expect(row.plan).toBe(plan);expect(row.signup.plan).toBe(plan);expect(Number(row.amount_minor)).toBe(1000);expect(row.gateway.amount).toBe(1000);expect(row.gateway.currency).toBe('EGP');expect(row.gateway.items).toMatchObject([{amount:1000,quantity:1}]);expect(row.tenant_id).toBeNull();
  expect(Number((await db.query('select count(*) n from auth.users where email=$1',[email])).rows[0].n)).toBe(0);
  const callback={mode:'test',transactionId:plan==='premium'?'9900002':'9900001',orderId:row.order_id,integrationId:'12345',amountMinor:amount,currency:'EGP',state:'confirmed'};
  await db.query('begin');await db.query('set local role service_role');
  await expect(db.query("select public.hodoory_billing_service('callback',$1)",[callback])).rejects.toThrow('PAYMENT_MISMATCH');await db.query('rollback');
  expect((await db.query('select paid_at from attend_private.signups where id=$1',[row.signup_id])).rows[0].paid_at).toBeNull();
  expect(Number((await db.query('select count(*) n from auth.users where email=$1',[email])).rows[0].n)).toBe(0);
  // Existing-owner renewal uses the same canonical authority as new enrollment.
  const company=f.companies[plan==='standard'?0:1],owner=await client(company);
  const renewal=await owner.functions.invoke('billing-checkout',{body:{tenantId:company.id,plan,mode:'renew',paymentMethod:'card',amount:1,amountMinor:100,currency:'USD',price:1}});
  expect(renewal.error).toBeNull();expect(renewal.data.amountMinor).toBe(amount);
  const stored=(await db.query('select a.amount_minor,a.plan,q.body from attend_private.billing_attempts a join attend_private.qa_gateway_requests q on q.id=a.id where a.tenant_id=$1 order by a.created_at desc limit 1',[company.id])).rows[0];
  expect(stored.plan).toBe(plan);expect(Number(stored.amount_minor)).toBe(amount);expect(stored.body.amount).toBe(amount);expect(stored.body.currency).toBe('EGP');

 }finally{await db.end()}
});
