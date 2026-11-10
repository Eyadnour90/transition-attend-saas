import{test,expect,fixture as f,enter,nav}from'./helpers.mjs';

test('desktop sidebar reaches its lower links independently on short and long pages in Arabic and English',async({page})=>{
 await page.setViewportSize({width:1280,height:620});const c=f.companies[17];await enter(page,c);
 const side=page.locator('.sidebar');
 for(const name of['الموظفون','الطلبات','التقارير','نظرة عامة']){
  await side.evaluate(e=>{e.scrollTop=0});await nav(page,name);await side.evaluate(e=>{e.scrollTop=0});const bodyY=await page.evaluate(()=>scrollY);await side.hover();await page.mouse.wheel(0,2000);
  await expect.poll(()=>side.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);await expect(side.getByRole('button',{name:'سجل التغييرات',exact:true})).toBeInViewport();await expect(side.getByRole('button',{name:'الإعدادات',exact:true})).toBeInViewport();expect(await page.evaluate(()=>scrollY)).toBe(bodyY);
 }
 await side.getByRole('button',{name:'الإعدادات',exact:true}).click();await expect(page.locator('.page-heading h1')).toHaveText('الإعدادات');await page.locator('.topbar .language-toggle').click();await side.evaluate(e=>{e.scrollTop=0});await nav(page,'Employees');await side.hover();await page.mouse.wheel(0,2000);await expect(side.getByRole('button',{name:'Settings',exact:true})).toBeInViewport();await expect(side.getByRole('button',{name:'Audit log',exact:true})).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
