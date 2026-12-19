import pg from '../../scripts/qa-ui/node_modules/pg/lib/index.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {test,expect,fixture as f,enter,nav} from './helpers.mjs';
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
