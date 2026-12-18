import{test,expect,fixture as f,enter,nav,person}from'./helpers.mjs';
test('owner opt in and single browser transfer with two isolated browser profiles',async({page,browser})=>{
 const c=f.companies[18];await enter(page,c);
 await nav(page,'التظلمات');await expect(page.locator('.page-heading h1')).toHaveText('التظلمات');
 await nav(page,'التصديق والتفويض');await expect(page.getByText('تفعيل التصديق المتعدد',{exact:true})).toBeVisible();
 await nav(page,'أجهزة الموظفين');page.on('dialog',d=>d.accept());
 await page.getByText('تفعيل الربط',{exact:true}).click();
 await expect(page.getByText('تعطيل الربط',{exact:true})).toBeVisible();
 const a=await browser.newPage(),b=await browser.newPage();
 const login=async p=>{await p.goto(f.baseURL+'/company/?id='+c.id);await p.locator('[name=email]').fill(person(c,'employee').email);await p.locator('[name=password]').fill(f.password);await p.getByRole('button',{name:'الدخول للسيستم',exact:true}).click()};
 try{
 await login(a);await a.getByText('ربط هذا المتصفح',{exact:true}).click();await expect(a.locator('.user-name')).toBeVisible();
 await a.reload();await expect(a.locator('.user-name')).toBeVisible();
 await login(b);await b.locator('[name=reason]').fill('New personal mobile');await b.getByText('طلب تغيير الجهاز',{exact:true}).click();
 await expect(b.getByText('تحقق من الموافقة',{exact:true})).toBeVisible();
 await page.getByText('تحديث الطلبات',{exact:true}).click();await page.getByText('اعتماد الجهاز',{exact:true}).click();
 await expect(page.getByText('اعتماد الجهاز',{exact:true})).toHaveCount(0);
 await b.getByText('تحقق من الموافقة',{exact:true}).click();await expect(b.locator('.user-name')).toBeVisible();
 await a.reload();await expect(a.getByText('طلب تغيير الجهاز',{exact:true})).toBeVisible();
 }finally{await a.close();await b.close();await page.getByText('تعطيل الربط',{exact:true}).click();await expect(page.getByText('تفعيل الربط',{exact:true})).toBeVisible()}
});
