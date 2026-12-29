import {test,expect,fixture as f,enter,nav,state} from './helpers.mjs';
import ExcelJS from 'exceljs';
test('setup guide, Excel validation and atomic import, payroll review',async({page})=>{
 const c=f.companies[7];await enter(page,c);
 const guide=page.locator('details.guide').filter({hasText:'دليل إعداد الشركة'});
 // The guide only shows while company setup is not finished, and then it is already open.
 if(await guide.count()){if(await guide.getAttribute('open')===null)await guide.locator('summary').click();
  await guide.getByText('فتح الخطوة',{exact:true}).click();
  await expect(page.locator('.section-tabs')).toBeVisible();}
 await nav(page,'الموظفون');
 const box=page.locator('details.guide').filter({hasText:'استيراد الموظفين'});
 await box.locator('summary').click();
 const [download]=await Promise.all([page.waitForEvent('download'),box.getByText('تحميل النموذج').click()]);
 const wb=new ExcelJS.Workbook();await wb.xlsx.readFile(await download.path());
 const sh=wb.worksheets[0],branch=wb.worksheets[1].getCell('A1').value,email='qa-import-7@example.invalid';
 sh.getRow(2).values=['QA Import',email,'Test',branch,12500];
 sh.getRow(3).values=['QA Import 2',email,'Test',branch,12500];
 async function choose(){await box.locator('input').setInputFiles({name:'test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await wb.xlsx.writeBuffer())})}
 await choose();await expect(box).toContainText('بريد مكرر');
 const ok=box.getByText('تأكيد إضافة الدفعة');await expect(ok).toBeDisabled();
 sh.getRow(3).values=[];await choose();await expect(ok).toBeEnabled();await ok.click();
 await expect.poll(async()=>(await state(c)).employees.filter(e=>e.email===email).length).toEqual(1);
 await nav(page,'الرواتب');await expect(page.getByText(/مراجعة قبل إقفال الشهر/)).toBeVisible();
});
test('device diagnostics do not create an attendance event',async({page,context})=>{
 const c=f.companies[13];await context.grantPermissions(['geolocation','camera']);await context.setGeolocation({latitude:30.0444,longitude:31.2357,accuracy:5});
 await enter(page,c);await nav(page,'الحضور والانصراف');
 const before=(await state(c)).records.length;
 const box=page.locator('details.guide').filter({hasText:'فحص الكاميرا والموقع'});
 await box.locator('summary').click();await box.getByText('بدء الفحص').click();
 await expect(box).toContainText('الكاميرا جاهزة');await expect(box).toContainText('دقة الموقع');
 await box.getByText('إيقاف الفحص').click();await expect(box.locator('video')).toBeHidden();
 expect((await state(c)).records.length).toBe(before);
});
