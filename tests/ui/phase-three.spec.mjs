import {test,expect,fixture as f,enter} from './helpers.mjs';
test('Owner can display private branch QR and review CSV without posting',async({page})=>{
 const co=f.companies[1];await enter(page,co);
 await page.getByText('الشيفتات وساعات العمل ومسح رمز الفرع',{exact:true}).click();
 await page.getByLabel('Branch QR').selectOption({index:1});
 await expect(page.getByAltText('Branch QR')).toBeVisible();
 await page.getByText('استيراد بصمة من CSV',{exact:true}).click();
 await page.locator('input[accept=".csv"]').setInputFiles({name:'qa.csv',mimeType:'text/csv',buffer:Buffer.from('email,date,in,out\n'+co.people.employee.email+',2026-10-01,09:00,17:00')});
 await expect(page.getByRole('button',{name:'اعتماد السجلات الجديدة'})).toBeVisible();
});
test('Employee sees net hours without administrative controls',async({page})=>{
 await enter(page,f.companies[1],'employee');
 await page.getByText('الشيفتات وساعات العمل ومسح رمز الفرع',{exact:true}).click();
 await expect(page.getByText(/صافي الساعات المكتملة/)).toBeVisible();
 await expect(page.getByLabel('Branch QR')).toHaveCount(0);
 await expect(page.locator('input[accept=".csv"]')).toHaveCount(0)
});
test('split schedule editor and monthly hourly-pay controls are owner-only for this fixture',async({page})=>{
 const co=f.companies[1];await enter(page,co);
 await page.getByText('الشيفتات وساعات العمل ومسح رمز الفرع',{exact:true}).click();
 await page.getByText('جدولة فترتين في اليوم',{exact:true}).click();
 await expect(page.locator('input[name="firstEnd"]')).toHaveValue('12:00');
 await expect(page.locator('input[name="secondStart"]')).toHaveValue('14:00');
 await page.getByText('نظام الأجر لهذا الشهر',{exact:true}).click();
 await page.getByLabel('سعر الساعة',{exact:true}).fill('60');
 await expect(page.getByText('اعتماد الأجر بالساعة',{exact:true})).toBeVisible()
});
