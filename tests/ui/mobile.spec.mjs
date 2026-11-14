import {test,expect,fixture as f,enter,nav,openFile,uploadPdf,fileData,downloadDocument} from './helpers.mjs';

test('mobile Safari engine opens menu, complete employee report and keeps layout within screen',async({page})=>{
 const c=f.companies[0];await enter(page,c);await page.locator('.mobile-menu').click();await nav(page,'التقارير');await expect(page.locator('.sidebar')).not.toBeVisible();
 await page.locator('.report-kinds').getByRole('button',{name:'تقرير موظف شامل',exact:true}).click();await page.locator('.report-filters').getByRole('combobox',{name:'الموظف',exact:true}).selectOption(c.people.employee.employeeId);await page.getByRole('button',{name:'عرض التقرير',exact:true}).click();await expect(page.locator('.report-result')).toContainText(c.people.employee.name);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.locator('.topbar .language-toggle').click();await expect(page.locator('html')).toHaveAttribute('dir','ltr');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('mobile Safari engine uploads, downloads and removes employee PDF through real buttons',async({page})=>{
 const c=f.companies[10],title='Mobile Safari QA PDF';await enter(page,c);await page.locator('.mobile-menu').click();await openFile(page,c);await uploadPdf(page,title);const row=page.locator('.employee-documents article').filter({hasText:title});await expect(row).toBeVisible();expect((await fileData(c)).documents.some(d=>d.title===title)).toBe(true);await downloadDocument(page,row);
 await row.getByRole('button',{name:'حذف',exact:true}).click();await row.getByRole('button',{name:'تأكيد الحذف',exact:true}).click();await expect(row).toHaveCount(0);expect((await fileData(c)).documents.some(d=>d.title===title)).toBe(false);
});

test('mobile sidebar scrolls to Settings and audit independently from the Employees page',async({page})=>{
 const c=f.companies[17];await page.setViewportSize({width:390,height:620});await enter(page,c);await page.locator('.mobile-menu').click();await nav(page,'الموظفون');await page.locator('.mobile-menu').click();const side=page.locator('.sidebar'),pageY=await page.evaluate(()=>scrollY);await side.getByRole('button',{name:'سجل التغييرات',exact:true}).focus();await expect.poll(()=>side.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);await expect(side.getByRole('button',{name:'الإعدادات',exact:true})).toBeInViewport();await expect(side.getByRole('button',{name:'سجل التغييرات',exact:true})).toBeInViewport();expect(await page.evaluate(()=>scrollY)).toBe(pageY);await side.getByRole('button',{name:'الإعدادات',exact:true}).tap();await expect(side).not.toBeVisible();await expect(page.locator('.page-heading h1')).toHaveText('الإعدادات');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});


test('mobile permission catalogue keeps filters and a wide ledger inside the screen',async({page})=>{const c=f.companies[18];await enter(page,c);await page.locator('.mobile-menu').click();await nav(page,'جميع الأذونات');const catalog=page.getByRole('region',{name:'سجل جميع الأذونات'});await expect(catalog).toBeVisible();await expect(catalog.getByRole('button',{name:'تحديث القائمة',exact:true})).toBeEnabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await catalog.getByRole('button',{name:/^الكل/}).click();await catalog.getByLabel('نوع الإذن أو الاستثناء',{exact:true}).selectOption('schedule');await expect(catalog.getByRole('button',{name:'تحديث القائمة',exact:true})).toBeEnabled();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);});
