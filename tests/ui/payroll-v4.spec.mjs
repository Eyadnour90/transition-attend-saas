import {test,expect,fixture as f,enter,nav} from './helpers.mjs';
test('payroll components survive reload, monthly statement PDF downloads',async({page})=>{
 const c=f.companies[15];await enter(page,c);await nav(page,'الرواتب');
 const panel=page.locator('.payroll-four');await panel.locator(':scope > summary').click();
 await panel.getByRole('button',{name:c.people.peer.name,exact:true}).click();
 await panel.getByText('البدلات والحوافز',{exact:true}).click();
 await panel.locator('[name=transport]').fill('175');
 await panel.getByText('حفظ مكونات الشهر',{exact:true}).click();
 await expect(panel.getByText('تم حفظ مكونات الشهر وإعادة حساب الصافي')).toBeVisible();
 await panel.getByText('تحديث المسير',{exact:true}).click();
 await expect(panel.locator('[name=transport]')).toHaveValue('175');
 const [download]=await Promise.all([page.waitForEvent('download'),panel.getByText('مفردات المرتب PDF').click()]);
 expect(download.suggestedFilename()).toMatch(/\.pdf$/)
});
