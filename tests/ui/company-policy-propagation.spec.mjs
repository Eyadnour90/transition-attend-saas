import{test,expect,fixture as f,enter,client,state,rpc}from'./helpers.mjs';
test('Saved company policies reach an already open employee screen and read-only preview without reload',async({page,browser})=>{
 const c=f.companies[18],owner=await client(c),before=await state(c),policy=before.company.policy;
 const ctx=await browser.newContext(),preview=await ctx.newPage();
 try{
  await page.clock.install();await enter(page,c,'employee');
  await enter(preview,c);await preview.goto('/preview/?id='+c.id+'&employee='+c.people.employee.employeeId);
  await expect(preview.locator('.user-preview-banner')).toBeVisible();
  const balances=p=>p.locator('.balance-grid article strong');
  const expected=async(p,days,hours)=>{await expect(balances(p).nth(0)).toHaveText(new Intl.NumberFormat('ar-EG').format(days));await expect(balances(p).nth(1)).toHaveText(new Intl.NumberFormat('ar-EG').format(hours))};
  const save=async(days,hours)=>rpc(owner,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{type:'policy.save',policy:{...policy,leaveDays:days,permissionHours:hours,effectiveFrom:f.today}}});
  // Idle foreground employee receives the periodic refresh; an open preview
  // refreshes when brought back into focus, using its scoped read-only RPC.
  await save(15,2);await page.clock.fastForward(31000);await expected(page,15,2);
  await preview.evaluate(()=>window.dispatchEvent(new Event('focus')));await expected(preview,15,2);
  await save(12,3);await page.clock.fastForward(31000);await expected(page,12,3);
  await preview.evaluate(()=>window.dispatchEvent(new Event('focus')));await expected(preview,12,3);
 }finally{
  await rpc(owner,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{type:'policy.save',policy}});await ctx.close();
 }
});
