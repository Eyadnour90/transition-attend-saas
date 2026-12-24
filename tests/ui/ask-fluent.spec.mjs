import {test,expect,fixture as f,enter,nav} from './helpers.mjs';
test('conversational Arabic uses actual attendance, follow-up and safe clarification',async({page})=>{
 await enter(page,f.companies[9]);await nav(page,'اسأل حضوري');
 const input=page.locator('#hodoory-question');
 async function send(q){await input.fill(q);await page.locator('.ask-composer button[type=submit]').click()}
 await send('أنا براجع الأرقام قبل الاجتماع ومحتاج أعرف مين جه بعد معاده النهارده؟');
 await expect(page.locator('.ask-response').last()).toContainText('الموظفين المطابقين');
 await page.locator('.ask-choices').getByText('اتأخروا قد إيه؟',{exact:true}).click();
 await expect(page.locator('.ask-response').last()).toContainText('دقائق التأخير');
 // «مين مجاش» بقت بتتجاوب: مين لسه ماسجلش حضور، ومين في إجازة، والغياب المسجل
 await send('مين مجاش؟');await expect(page.locator('.ask-understood').last()).toContainText('لسه ماسجلش');await expect(page.locator('.ask-response').last()).toContainText('حضروا');
 await send('هدفع مرتبات كام الشهر ده');await expect(page.locator('.ask-response').last()).toContainText('يعني هتدفع');
 await send('قارن التأخير بين امبارح والنهارده');await expect(page.locator('.ask-response').last()).toContainText('النطاق الثاني');
 await send('عندنا كام فرع؟');await expect(page.locator('.ask-response').last()).toContainText('الفروع الظاهرة');
});
