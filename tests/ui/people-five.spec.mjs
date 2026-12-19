import pg from '../../scripts/qa-ui/node_modules/pg/lib/index.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {test,expect,fixture as f,enter,nav,client,rpc,state} from './helpers.mjs';
// Disposable local database only. No production credentials or user provisioning.
test.beforeAll(async()=>{
 const cfg=JSON.parse(await readFile(join(process.env.HODOORY_UI_WORKDIR,'status.json'),'utf8'));
 const connectionString=cfg.DB_URL||cfg.db_url;
 const addr=new URL(connectionString);
 if(!['localhost','127.0.0.1'].includes(addr.hostname)||addr.port!=='54322'||!['postgres:','postgresql:'].includes(addr.protocol)||addr.search)throw Error('LOCAL_ONLY');
 const db=new pg.Client({connectionString});
 await db.connect();
 try{
 const check=await db.query("select to_regclass('attend_private.hr5_cases') as installed");
 if(!check.rows[0].installed)await db.query(await readFile(new URL('../../supabase/people-five.sql',import.meta.url),'utf8'));
 if(!(await db.query("select to_regclass('attend_private.manager_days') as installed")).rows[0].installed)
 await db.query(await readFile(new URL('../../supabase/manager-report.sql',import.meta.url),'utf8'));
 if(!(await db.query("select to_regclass('attend_private.finance_readers') as installed")).rows[0].installed)
 await db.query(await readFile(new URL('../../supabase/finance-access.sql',import.meta.url),'utf8'));
 }finally{await db.end()}
});
test('publish, apply anonymously and review a CV',async({page,browser})=>{
 const c=f.companies[15];await enter(page,c);await nav(page,'شؤون الموظفين');
 const panel=page.locator('.people5');
 await panel.getByText('التوظيف',{exact:true}).click();
 await panel.locator('[name=title]').fill('محلل عمليات');
 await panel.locator('[name=branch]').selectOption({index:1});
 await panel.locator('[name=body]').fill('تحليل العمليات وإعداد التقارير الشهرية');
 await panel.getByText('نشر الوظيفة').click();
 await expect(panel.locator('summary').filter({hasText:'محلل عمليات'})).toBeVisible();
 const guest=await browser.newPage();
 try{
 await guest.goto(f.baseURL+'/careers/?company='+c.id);
 await guest.getByText('التقديم للوظيفة').first().click();
 await guest.locator('[name=name]').fill('متقدم تجريبي');
 await guest.locator('[name=email]').fill('candidate5@example.com');
 await guest.locator('[name=resume]').fill('خبرة في تحليل نظم التشغيل');
 await guest.locator('[name=accept]').check();
 await guest.getByText('إرسال طلب التوظيف').click();
 await expect(guest.getByText('تم استلام طلبك')).toBeVisible();
 }finally{await guest.close()}
 await panel.getByText('تحديث',{exact:true}).click();
 await panel.getByText(/متقدم تجريبي/).first().click();
 await expect(panel.getByText('خبرة في تحليل نظم التشغيل')).toBeVisible()
});
test('owner report and separate explicit grant confirmation',async({page})=>{
 const c=f.companies[15];await enter(page,c);await nav(page,'المدير الذكي');
 await expect(page.locator('.manager-view')).toContainText('200 من 200');
 await page.locator('.manager-view input[type=search]').fill('عقود تنتظر');
 await expect(page.locator('.manager-grid details')).toHaveCount(1);
 await nav(page,'الموظفون');await page.getByRole('button',{name:'إضافة موظف',exact:true}).click();
 await page.locator('select[name=role]').selectOption('hr');
 const check=page.getByRole('checkbox',{name:/السماح للـHR/});
 await page.getByText('تحديد الكل',{exact:true}).first().click();
 await expect(check).not.toBeChecked();
 const finance=page.locator('.finance-grant input[type=checkbox]');
 await expect(finance).not.toBeChecked();await finance.click();
 await expect(page.locator('#finance-grant-title')).toBeVisible();
 await page.locator('.finance-grant dialog button').first().click();await expect(finance).not.toBeChecked();
 await finance.click();await page.locator('.finance-grant .warn-confirm').click();
 await expect(page.locator('[name=financeAccess]')).toHaveValue('confirm_financial_read_only');
 await expect(check).not.toBeChecked();await finance.click();
 await expect(page.locator('[name=financeAccess]')).toHaveCount(0);
 await check.click();await expect(page.locator('#manager-grant-title')).toBeVisible();
 await page.getByText('لا، خليه خاص بيا').click();await expect(check).not.toBeChecked();
 await check.click();await page.getByText('أوافق على القراءة فقط').click();await expect(check).toBeChecked();
 await expect(page.locator('[name=managerAccess]')).toHaveValue('confirm_read_only');
});
test('delegated HR reads finance independently and loses access on revocation',async({page})=>{
 const c=f.companies[15],owner=await client(c);
 const update=async financeAccess=>{
 const before=(await state(c)).employees.find(x=>x.id===c.people.readonlyhr.employeeId);
 expect(before).toBeTruthy();
 await rpc(owner,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{...before,type:'employee.save',expectedEmployee:before,financeAccess}})
 };
 await update('confirm_financial_read_only');
 try{
 await enter(page,c,'readonlyhr');await nav(page,'المراجعة والتوقعات المالية');
 await expect(page.locator('.finance').getByText('كل النتائج',{exact:true})).toBeVisible();
 await expect(page.locator('.sidebar').getByText('المدير الذكي',{exact:true})).toHaveCount(0);
 }finally{await update('revoke')}
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(page.locator('.finance')).toHaveCount(0);
 await expect(page.locator('.sidebar').getByText('المراجعة والتوقعات المالية')).toHaveCount(0)
});
