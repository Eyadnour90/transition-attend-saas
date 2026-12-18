import {test,expect,fixture as f,enter} from './helpers.mjs';
test.use({viewport:{width:393,height:851},isMobile:true,hasTouch:true});
test('Android-sized Chromium: sessions, optional TOTP, connection loss and recovery',async({page,context})=>{
 await enter(page,f.companies[0]);
 await page.getByText('أمان الحساب والجلسات',{exact:true}).click();
 await expect(page.getByText(/الجلسة الحالية/).first()).toBeVisible();
 await expect(page.getByText('ربط تطبيق المصادقة',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
 await context.setOffline(true);await expect(page.getByText(/الحضور يتطلب إنترنت/)).toBeVisible();
 await context.setOffline(false);await expect(page.getByText(/الحضور يتطلب إنترنت/)).toHaveCount(0);
});
