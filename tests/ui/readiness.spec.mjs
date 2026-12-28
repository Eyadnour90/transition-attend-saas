import {test,expect,fixture as f,person,client,rpc,state,enter,nav,openFile,fileData,pdfBytes,uploadPdf,downloadDocument,emailLink} from './helpers.mjs';

test('private PDF upload, employee download, foreign denial and actual deletion',async({page,browser,request})=>{
 const c=f.companies[12],title='QA employment contract';await enter(page,c);await openFile(page,c);await uploadPdf(page,title);
 const doc=page.locator('.employee-documents article').filter({hasText:title});await expect(doc).toBeVisible();
 let data=await fileData(c),id=data.documents.find(d=>d.title===title).id;
 const outsider=await client(f.companies[14]);const denied=await outsider.functions.invoke('employee-documents',{body:{action:'open',tenantId:c.id,employeeId:c.people.employee.employeeId,id}});expect(denied.error).not.toBeNull();
 const ctx=await browser.newContext(),employee=await ctx.newPage();
 try{await enter(employee,c,'employee');await employee.getByRole('button',{name:'ملفي',exact:true}).click();await employee.locator('.employee-file-tabs').getByRole('button',{name:'المستندات',exact:true}).click();const own=employee.locator('.employee-documents article').filter({hasText:title});await expect(own.getByRole('button',{name:'حذف',exact:true})).toHaveCount(0);await expect(employee.locator('.employee-document-upload')).toHaveCount(0);await downloadDocument(employee,own);}finally{await ctx.close()}
 await doc.getByRole('button',{name:'حذف',exact:true}).click();await doc.getByRole('button',{name:'إلغاء',exact:true}).click();await expect(doc).toBeVisible();
 await doc.getByRole('button',{name:'حذف',exact:true}).click();await doc.getByRole('button',{name:'تأكيد الحذف',exact:true}).click();await expect(doc).toHaveCount(0);
 data=await fileData(c);expect(data.documents.some(d=>d.id===id)).toBe(false);expect(data.history.some(h=>h.event==='document.added')).toBe(true);expect(data.history.some(h=>h.event==='document.removed')).toBe(true);
 const old=await(await client(c,'employee')).functions.invoke('employee-documents',{body:{action:'open',tenantId:c.id,employeeId:c.people.employee.employeeId,id}});expect(old.error).not.toBeNull();expect((await old.error.context.json()).error).toBe('DOCUMENT_NOT_FOUND');
});

test('oversized and renamed non-PDF uploads are rejected without document records',async({page})=>{
 const c=f.companies[14];await enter(page,c);await openFile(page,c);const before=(await fileData(c)).documents.length;
 for(const [name,buffer] of [['too-large.pdf',Buffer.concat([pdfBytes(),Buffer.alloc(2097153)])],['renamed.pdf',Buffer.from('This is not a PDF document')]]){
  await uploadPdf(page,'Rejected '+name,buffer,name);await expect(page.locator('.employee-file [role=alert]')).toBeVisible();expect((await fileData(c)).documents.length).toBe(before);
 }
});

test('saved profile survives refresh; cancel/discard unsaved edits behaves correctly',async({page})=>{
 const c=f.companies[18];await enter(page,c);await openFile(page,c);const input=page.locator('.employee-file').getByLabel('القسم',{exact:true});await input.fill('QA Delivery');await page.locator('.employee-file').getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(page.locator('.employee-file-success')).toContainText('تم حفظ');
 await input.fill('NEVER SAVED');page.once('dialog',d=>d.dismiss());await nav(page,'الطلبات');await expect(input).toHaveValue('NEVER SAVED');
 page.once('dialog',d=>d.accept());await nav(page,'الطلبات');await openFile(page,c);await expect(page.locator('.employee-file').getByLabel('القسم',{exact:true})).toHaveValue('QA Delivery');expect((await fileData(c)).profile.department).toBe('QA Delivery');
});

test('two stale profile editors cannot overwrite the first saved revision',async({page,browser})=>{
 const c=f.companies[10];await enter(page,c);await openFile(page,c);const ctx=await browser.newContext(),other=await ctx.newPage();try{await enter(other,c);await openFile(other,c);await other.locator('.employee-file').getByLabel('القسم',{exact:true}).fill('STALE COPY');await page.locator('.employee-file').getByLabel('القسم',{exact:true}).fill('FIRST COMMIT');await page.locator('.employee-file').getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(page.locator('.employee-file-success')).toContainText('تم حفظ');await other.locator('.employee-file').getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(other.locator('.employee-file [role=alert]')).toBeVisible();expect((await fileData(c)).profile.department).toBe('FIRST COMMIT');}finally{await ctx.close()}
});

test('offline save never claims success and retry after reconnect persists exactly once',async({page,context})=>{
 const c=f.companies[8];await enter(page,c);await openFile(page,c);await page.locator('.employee-file').getByLabel('القسم',{exact:true}).fill('Recovered after offline');await context.setOffline(true);await page.locator('.employee-file').getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(page.locator('.employee-file [role=alert]')).toBeVisible();await expect(page.locator('.employee-file-success')).toHaveCount(0);
 await context.setOffline(false);expect((await fileData(c)).profile.department).not.toBe('Recovered after offline');await page.locator('.employee-file').getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(page.locator('.employee-file-success')).toContainText('تم حفظ');expect((await fileData(c)).profile.department).toBe('Recovered after offline');
});

test('real committed write with lost HTTP response retries the same nonce without duplicate employee',async({page,context})=>{
 const c=f.companies[6],name='Lost response employee',ids=[];await enter(page,c);await nav(page,'الموظفون');await page.getByRole('button',{name:'إضافة موظف',exact:true}).click();const d=page.getByRole('dialog');
 for(const [key,value]of Object.entries({name,email:'lost-response@example.invalid',title:'QA transport',salary:'13750'}))await d.locator('[name='+key+']').fill(value);
 let drop=true,committed=false;await context.route('**/rest/v1/rpc/attend_command',async route=>{const body=route.request().postDataJSON();if(body.p_body.type!=='employee.save')return route.continue();ids.push(body.p_request);if(drop){if(!committed){const actual=await route.fetch({maxRetries:0});expect(actual.ok()).toBe(true);committed=true}return route.abort('connectionreset')}return route.continue()});
 await d.getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(d.getByRole('alert')).toBeVisible();expect((await state(c)).employees.filter(e=>e.email==='lost-response@example.invalid').length).toBe(1);
 drop=false;await d.getByRole('button',{name:'حفظ التغييرات',exact:true}).click();await expect(d).toHaveCount(0);expect(ids.length).toBeGreaterThanOrEqual(2);expect(new Set(ids).size).toBe(1);expect((await state(c)).employees.filter(e=>e.email==='lost-response@example.invalid').length).toBe(1);
});

test('invited employee activates through real confirmation email and company callback',async({page})=>{
 const c=f.companies[2],email='seat-20@example.invalid';await page.goto('/company/?id='+c.id);await page.getByRole('button',{name:'تفعيل حساب جديد',exact:true}).click();await page.locator('[name=email]').fill(email);await page.locator('[name=name]').fill('Activated through UI');await page.locator('[name=password]').fill(f.password);await page.locator('[name=confirm]').fill(f.password);await page.getByRole('button',{name:'تفعيل الحساب',exact:true}).click();await expect(page.locator('.entry-message')).toContainText('أكّد');await expect(page.locator('.sidebar')).toHaveCount(0);
 await page.goto(await emailLink(email));await expect(page.locator('.user-name')).toHaveText('Activated through UI');
});

test('employee gets no recovery e-mail; HR recovery opens in a fresh browser and returns to its exact company',async({page,browser})=>{
 const c=f.companies[16];await page.goto('/company/?id='+c.id);await page.getByRole('button',{name:'نسيت كلمة المرور؟',exact:true}).click();await page.locator('[name=email]').fill(c.people.peer.email);await page.getByRole('button',{name:'إرسال رابط الاستعادة',exact:true}).click();await expect(page.locator('.entry-message')).toContainText('اطلب رابط تغيير كلمة المرور من الموارد البشرية');
 const email=c.people.hr.email,newPassword=f.password+'-changed';await page.goto('/company/?id='+c.id);await page.getByRole('button',{name:'نسيت كلمة المرور؟',exact:true}).click();await page.locator('[name=email]').fill(email);await page.getByRole('button',{name:'إرسال رابط الاستعادة',exact:true}).click();await expect(page.locator('.entry-message')).toContainText('استعادة');const link=await emailLink(email);
 const fresh=await browser.newContext(),recovered=await fresh.newPage();try{
 await recovered.goto(link);await expect(recovered).toHaveURL(new RegExp('/company/\\?id='+c.id+'&mode=recovery'));await expect(recovered.locator('[name=confirm]')).toBeVisible();await recovered.locator('[name=password]').fill(newPassword);await recovered.locator('[name=confirm]').fill(newPassword+'mismatch');await expect(recovered.getByRole('button',{name:'حفظ والدخول',exact:true})).toBeDisabled();await expect(recovered.locator('.pw-rules li.done')).toHaveCount(5);await expect(recovered.locator('.pw-rules li').last()).not.toHaveClass(/done/);await recovered.locator('[name=confirm]').fill(newPassword);await recovered.getByRole('button',{name:'حفظ والدخول',exact:true}).click();await expect(recovered.locator('.user-name')).toHaveText(c.people.hr.name);
 const {createClient}=await import('@supabase/supabase-js');const a=createClient(f.supabaseURL,f.anonKey,{auth:{persistSession:false}});expect((await a.auth.signInWithPassword({email,password:f.password})).error).not.toBeNull();expect((await a.auth.signInWithPassword({email,password:newPassword})).error).toBeNull();
 }finally{await fresh.close()}
});

test('main subscriber sign-in and recovery reject an employee email; company sign-in still works',async({page})=>{
 const c=f.companies[2],employee=c.people.employee;await page.goto('/');await page.locator('.entry-header').getByRole('button',{name:'تسجيل الدخول',exact:true}).click();await page.locator('[name=email]').fill(employee.email);await page.locator('[name=password]').fill(f.password);await page.locator('.entry-submit').click();await expect(page.locator('.entry-form-panel [role=alert]')).toContainText('غير مسجل لدينا كمشترك');await page.getByRole('button',{name:'نسيت كلمة المرور؟',exact:true}).click();await page.locator('[name=email]').fill(employee.email);await page.locator('.entry-submit').click();await expect(page.locator('.entry-form-panel [role=alert]')).toContainText('غير مسجل لدينا كمشترك');
 await enter(page,c,'employee');await page.goto('/');await expect(page.locator('.entry-header').getByRole('button',{name:'تسجيل الدخول',exact:true})).toBeVisible();await expect(page.locator('.sidebar')).toHaveCount(0);
});

test('subscriber recovery stays on the subscriber password page',async({page,browser})=>{
 const c=f.companies[0];await page.goto('/');await page.locator('.entry-header').getByRole('button',{name:'تسجيل الدخول',exact:true}).click();await page.getByRole('button',{name:'نسيت كلمة المرور؟',exact:true}).click();await page.locator('[name=email]').fill(c.owner.email);await page.locator('.entry-submit').click();await expect(page.locator('.entry-message')).toContainText('بريدك');const link=await emailLink(c.owner.email);const fresh=await browser.newContext(),recovered=await fresh.newPage();try{await recovered.goto(link);await expect(recovered).toHaveURL(/\/account\/recovery\//);await expect(recovered.locator('[name=confirm]')).toBeVisible()}finally{await fresh.close()}
});

test('new company form persists pending company and never activates on unavailable payment provider',async({page})=>{
 await page.route('**/functions/v1/billing-checkout',r=>r.abort('connectionfailed')); // Actual transport outage at the provider entry point.
 await page.goto('/');await page.locator('.entry-header').getByRole('button',{name:'تسجيل الدخول',exact:true}).click();await page.locator('[name=email]').fill(f.newSubscriber.email);await page.locator('[name=password]').fill(f.password);await page.locator('.entry-submit').click();await expect(page.locator('.entry-form-panel [name=company]')).toBeVisible();
 for(const [key,value]of Object.entries({name:'New UI subscriber',company:'Company created through actual UI',phone:'01000000000',address:'Fictional QA street',city:'Cairo',postalCode:'11511'}))await page.locator('[name='+key+']').fill(value);
 await page.locator('[name=termsAccepted]').check();await page.locator('[name=consent]').check();await page.locator('.entry-submit').click();await expect(page.locator('.subscription-block h1')).toHaveText('أكمل تفعيل تجربتك');
 const {createClient}=await import('@supabase/supabase-js');const a=createClient(f.supabaseURL,f.anonKey,{auth:{persistSession:false}});expect((await a.auth.signInWithPassword({email:f.newSubscriber.email,password:f.password})).error).toBeNull();const s=await rpc(a,'attend_workspace',{p_tenant:null,p_month:f.month});expect(s.company).toMatchObject({name:'Company created through actual UI',billingStatus:'pending_verification'});
});

test('clear device state and reopen installable PWA preserves server data and requires login',async({page,browser,request})=>{
 const c=f.companies[4],before=(await state(c)).employees.map(e=>e.id).sort();const ctx=await browser.newContext({serviceWorkers:'allow',viewport:{width:390,height:844},isMobile:true,hasTouch:true}),mobile=await ctx.newPage();try{await enter(mobile,c,'employee');await expect.poll(()=>mobile.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()))).toBe(true);expect(await mobile.evaluate(async()=>{const keys=await caches.keys();return keys.length})).toBe(0);
 const manifest=await request.get('/hodoory-install-v2.webmanifest');expect(manifest.ok()).toBe(true);const m=await manifest.json();expect(m.display).toBe('standalone');for(const icon of m.icons)expect((await request.get(icon.src)).ok()).toBe(true);
 await mobile.getByRole('button',{name:'تسجيل خروج',exact:true}).click();await expect(mobile.locator('[name=email]')).toBeVisible();await mobile.evaluate(async()=>{localStorage.clear();sessionStorage.clear();for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const k of await caches.keys())await caches.delete(k)});await mobile.reload();await expect(mobile.locator('.user-name')).toHaveCount(0);await enter(mobile,c,'employee');expect((await state(c)).employees.map(e=>e.id).sort()).toEqual(before);await page.goto('/company/?id='+c.id);
 }finally{await ctx.close()}
});

