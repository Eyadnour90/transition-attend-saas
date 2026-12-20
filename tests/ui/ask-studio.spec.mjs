import {test,expect,fixture as f,enter,nav,client,rpc} from './helpers.mjs';
test('studio private questions, dictionary isolation and role checks',async()=>{
 const c=f.companies[12],owner=await client(c),hr=await client(c,'hr'),other=await client(f.companies[13]);
 const request=(user,op,p={})=>rpc(user,'hodoory_ask_studio',{t:c.id,op,p});
 const thread=crypto.randomUUID(),term='استعلام المتابعه';
 try{
 const saved=await request(owner,'save',{thread,items:['مين اتأخر']});expect(saved.threads[0].id).toBe(thread);
 expect((await request(hr,'list')).threads).toEqual([]);
 await request(owner,'publish',{term,target:1});
 expect((await request(hr,'list')).terms[term]).toBe(1);
 for(const [u,op] of [[hr,'publish'],[other,'list'],[await client(c,'employee'),'list']]){
 const r=await u.rpc('hodoory_ask_studio',{t:c.id,op,p:{term,target:2}});expect(r.error).toBeTruthy()
 }
 await request(hr,'sensitive',{topic:'financial'});
 expect((await request(hr,'list')).audit).toEqual([]);
 expect((await request(owner,'list')).audit.length).toBeGreaterThan(0)
 }finally{await request(owner,'remove',{term});await request(owner,'delete',{thread})}
});
test('Arabic analysis and chart, follow-up, history and question splitting',async({page})=>{
 await enter(page,f.companies[13]);await nav(page,'التقارير');await page.locator('#reports-tab-ask').click();
 const ask=async q=>{await page.locator('#hodoory-question').fill(q);await page.locator('.ask-composer button[type=submit]').click()};
 await ask('ملخص الصباح');
 await expect(page.locator('.ask-response').last()).toContainText('ملخص الصباح',{timeout:30000});
 await page.getByText('رسم ومقارنة',{exact:true}).first().click();await expect(page.getByLabel('مقياس الرسم')).toBeVisible();
 await ask('مين حضر النهارده؟ مين غاب امبارح؟');
 await expect(page.locator('.ask-response')).toHaveCount(3,{timeout:30000});
 await page.getByText('اختصر الإجابة',{exact:true}).last().click();await expect(page.getByText('اشرح بالتفصيل',{exact:true})).toBeVisible();
 await page.getByText(/المحادثات المحفوظة/).first().click();await page.getByText('حفظ أسئلة المحادثة',{exact:true}).click();await expect(page.getByText('تم حفظ الأسئلة فقط.')).toBeVisible();
});
test('mixed dialect, closed-scope analytics and multiple month payroll',async({page})=>{
 await enter(page,f.companies[11]);await nav(page,'التقارير');await page.locator('#reports-tab-ask').click();
 async function send(q,text){
 const n=await page.locator('.ask-response').count();
 await page.locator('#hodoory-question').fill(q);await page.locator('.ask-composer button[type=submit]').click();
 await expect(page.locator('.ask-response').nth(n)).toContainText(text,{timeout:35000})
 }
 await send('meen et2a5ar elnaharda','الموظفين المطابقين');
 await send('قارن المرتبات آخر ٣ شهور','تحليل الرواتب عبر الشهور');
 await send('تحليل الحضور','تحليل الحضور');
 await send('احتياجات التوظيف','تخطيط التغطية');
 await send('تقرير الموظفين المخصص','تقرير الموظفين المخصص');
});
test('owner can enable and stop private overview monitoring',async({page})=>{
 await enter(page,f.companies[14]);
 const watch=page.locator('section[aria-label="متابعة اسأل حضوري"]');
 await watch.locator('summary').click();
 await watch.getByText('تفعيل المتابعة',{exact:true}).click();
 await expect(watch.getByText(/آخر فحص/)).toBeVisible({timeout:30000});
 await watch.getByText('إيقاف المتابعة',{exact:true}).click();
 await expect(watch.getByText(/آخر فحص/)).toHaveCount(0);
});
test('server read receipts and unit aliases remain private to the owner',async()=>{
 const c=f.companies[12],owner=await client(c),hr=await client(c,'hr');
 const call=(u,op,p={})=>rpc(u,'hodoory_ask_studio',{t:c.id,op,p});
 const term='فريق العملاء';
 try{
 await call(owner,'unit',{term,unit:'الدعم'});
 expect((await call(owner,'list')).units[term]).toBe('الدعم');
 expect((await call(hr,'list')).units).toEqual({});
 expect((await owner.rpc('hodoory_ask_catalog',{t:c.id,slot_id:1,active:true})).error).toBeTruthy();
 const d=new Date().toISOString().slice(0,10);
 await rpc(owner,'hodoory_ask_read',{p_tenant:c.id,src:'reports',p_from:d,p_to:d});
 expect((await call(owner,'list')).receipts.some(x=>x.source==='reports')).toBeTruthy();
 expect((await call(hr,'list')).receipts).toEqual([]);
 }finally{await call(owner,'forget_unit',{term})}
});
