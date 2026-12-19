import {test,expect,fixture as f,enter,nav} from './helpers.mjs';
test('financial audit, what-if simulation and local export for owner only',async({page})=>{
 const c=f.companies[15];await enter(page,c);await nav(page,'المراجعة والتوقعات المالية');
 const panel=page.locator('.finance');await expect(panel.getByText('كل النتائج',{exact:true})).toBeVisible();
 await panel.getByText('التوقعات المالية',{exact:true}).click();
 await panel.locator('[name=sim_raise]').fill('15');await panel.locator('[name=sim_hires]').fill('5');await panel.locator('[name=sim_salary]').fill('12000');
 await panel.locator('[name=sim_budget]').fill('10000');
 await expect(panel.getByText(/أول تجاوز في/)).toBeVisible();
 await panel.getByText('احتفظ للمقارنة مؤقتًا').click();await expect(panel.getByText('التجربة المحفوظة')).toBeVisible();
 const [file]=await Promise.all([page.waitForEvent('download'),panel.getByText('تنزيل التوقعات CSV').click()]);
 expect(file.suggestedFilename()).toContain('forecast-');
 await panel.getByText('إعادة ضبط',{exact:true}).click();await expect(panel.locator('[name=sim_hires]')).toHaveValue('')
});
test('HR cannot navigate to owner financial simulation',async({page})=>{
 await enter(page,f.companies[15],'readonlyhr');await expect(page.locator('.sidebar').getByText('المراجعة والتوقعات المالية')).toHaveCount(0)
});
