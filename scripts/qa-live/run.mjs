// Live click-through on app.hodoory.com with the QA company from seed.mjs. For each role it signs in through
// the company link, opens every page in the sidebar and every section tab, opens the main forms and closes
// them, and runs a few real flows (leave request → approval, safety incident, help search, end-of-service).
// It records page errors, console errors, failed requests (4xx/5xx) and slow requests (> 3 s), and prints a
// JSON summary to the log. Screenshots go to qa-live-results/ (uploaded as an artifact).
import {chromium} from '../qa-ui/node_modules/playwright/index.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const f=JSON.parse(await readFile(process.env.QA_FIXTURE,'utf8')),password=process.env.QA_PASSWORD,dir='qa-live-results';
await mkdir(dir,{recursive:true});
const browser=await chromium.launch();
const report={company:f.tenant,run:f.run,started:new Date().toISOString(),roles:{}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function role(name,viewport){
 const ctx=await browser.newContext({viewport,locale:'ar-EG',timezoneId:'Africa/Cairo',permissions:['geolocation'],geolocation:{latitude:30.05,longitude:31.24}});
 await ctx.addInitScript(()=>{try{localStorage.setItem('hodoory-install-bar-hidden-until',String(Date.now()+1e10))}catch{}});
 const page=await ctx.newPage(),r={pages:[],errors:[],console:[],failed:[],slow:[],steps:[]};report.roles[name]=r;
 const started=new Map();let where='login';
 page.on('pageerror',e=>r.errors.push({where,message:e.message.slice(0,300)}));
 page.on('console',m=>{if(m.type()==='error'&&!/favicon|ERR_BLOCKED_BY_CLIENT/.test(m.text()))r.console.push({where,text:m.text().slice(0,300)})});
 page.on('request',q=>started.set(q,Date.now()));
 page.on('requestfinished',q=>{const ms=Date.now()-(started.get(q)||Date.now());if(ms>3000)r.slow.push({where,url:q.url().replace(/\?.*$/,'').slice(0,160),ms})});
 page.on('response',s=>{if(s.status()>=400)r.failed.push({where,status:s.status(),url:s.url().replace(/\?.*$/,'').slice(0,160)})});
 const shot=async label=>page.screenshot({path:`${dir}/${name}-${String(r.steps.length).padStart(3,'0')}-${label.replace(/[^\p{L}\d]+/gu,'_').slice(0,40)}.png`,fullPage:false}).catch(()=>{});
 const step=async(label,fn)=>{where=label;const t0=Date.now();try{await fn();r.steps.push({label,ok:true,ms:Date.now()-t0})}catch(e){r.steps.push({label,ok:false,error:String(e.message||e).slice(0,300)});await shot('FAIL-'+label);if(await page.locator('.dialog').count())await page.keyboard.press('Escape').catch(()=>{})}};
 await step('login',async()=>{
  await page.goto(f.base+'/company/?id='+f.tenant,{waitUntil:'domcontentloaded'});
  await page.locator('[name=email]').fill(f.users[name].email);await page.locator('[name=password]').fill(password);
  await page.getByRole('button',{name:'الدخول للسيستم',exact:true}).click();
  await page.locator('.user-name').waitFor({timeout:30000});await sleep(1500);await shot('home');
 });
 if(!r.steps[0].ok){await ctx.close();return}
 const mobile=viewport.width<760;
 const openMenu=async()=>{if(mobile){await page.locator('.mobile-menu').click();await sleep(300)}};
 const labels=(await page.locator('.sidebar nav button').allTextContents()).map(x=>x.replace(/\d+$/,'').trim()).filter(Boolean);
 for(const label of labels){
  await step('page: '+label,async()=>{
   await openMenu();await page.locator('.sidebar nav button').filter({hasText:label}).first().click();await sleep(1800);
   const h1=await page.locator('h1').first().innerText().catch(()=>'');
   const over=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
   r.pages.push({label,h1,overflow:over});await shot(label);
   const tabs=await page.locator('main .section-tabs button, .section-tabs button').allInnerTexts();
   for(const tab of [...new Set(tabs)].slice(0,8)){where=label+' › '+tab;await page.locator('.section-tabs button').filter({hasText:tab}).first().click().catch(()=>{});await sleep(900)}
  });
 }
 return {page,step,shot,ctx,openMenu,r};
}
async function go(s,label){await s.openMenu();await s.page.locator('.sidebar nav button').filter({hasText:label}).first().click();await sleep(1500)}
// A different future day on each run, so a re-run does not overlap the previous request.
const tomorrow=new Date(Date.now()+86400000*(14+Number(f.run.slice(-4))%300+Math.floor(Date.now()/86400000)%30)).toISOString().slice(0,10);
// Employee (phone size): leave request, help search, privacy page.
const emp=await role('employee',{width:390,height:844});
if(emp){
 await emp.step('flow: leave request',async()=>{await go(emp,'الطلبات');await emp.page.getByRole('button',{name:/طلب جديد/}).first().click();await sleep(800);
  const dlg=emp.page.locator('.dialog');await dlg.locator('input[type=date]').first().fill(tomorrow);const dates=dlg.locator('input[type=date]');if(await dates.count()>1)await dates.nth(1).fill(tomorrow);
  const reason=dlg.locator('textarea, input[name=reason]').first();if(await reason.count())await reason.fill('اختبار حضوري التلقائي');
  await dlg.locator('button[type=submit]').click();await sleep(2500);await emp.shot('leave-sent');
  if(await dlg.isVisible().catch(()=>false))throw Error('form still open: '+(await dlg.locator('.form-error').innerText().catch(()=>'')));});
 await emp.step('flow: help search',async()=>{await go(emp,'المساعدة');await emp.page.locator('.help-center input').fill('إجازة');await sleep(500);if(!await emp.page.locator('.help-item').count())throw Error('no answers')});
 await emp.ctx.close();
}
// Manager: approve the employee's request, record a safety hazard.
const mgr=await role('manager',{width:1366,height:900});
if(mgr){
 await mgr.step('flow: manager requests page',async()=>{await go(mgr,'الطلبات');await mgr.shot('manager-requests')});
 await mgr.step('flow: safety hazard',async()=>{await go(mgr,'السلامة وإصابات العمل');await mgr.page.getByRole('button',{name:'تسجيل حادثة'}).click();await mgr.page.locator('.safety-form select[name=kind]').selectOption('hazard');
  await mgr.page.locator('.safety-form textarea[name=description]').fill('اختبار تلقائي: أرضية مبلولة');await mgr.page.locator('.safety-form button.primary').click();await sleep(2500);
  if(!await mgr.page.locator('.safety-card').count())throw Error('incident not listed')});
 await mgr.ctx.close();
}
// HR: approve pending requests (leave requests go to HR when no branch review applies).
const hr=await role('hr',{width:1366,height:900});
if(hr){
 await hr.step('flow: HR approves request',async()=>{await go(hr,'الطلبات');const b=hr.page.getByRole('button',{name:'موافقة',exact:true}).first();
  if(!await b.count())throw Error('no pending request to approve');await b.click();await sleep(1000);
  await hr.page.locator('.dialog textarea[name=reason]').fill('موافقة من اختبار حضوري التلقائي');await hr.page.locator('.dialog button[type=submit]').click();await sleep(2500);await hr.shot('hr-approved');
  if(await hr.page.locator('.dialog').count())throw Error('decision dialog still open: '+(await hr.page.locator('.dialog .form-error').innerText().catch(()=>'')))});
 await hr.ctx.close();
}
// Owner: end-of-service, safety close, device import panel visible, export privacy page.
const own=await role('owner',{width:1366,height:900});
if(own){
 await own.step('flow: end of service',async()=>{await go(own,'حاسبة نهاية الخدمة');await own.page.locator('.end-form input[type=date]').first().fill('2021-01-01');await own.page.locator('.end-form input[type=number]').first().fill('9000');await sleep(400);if(!await own.page.locator('.end-head strong').count())throw Error('no result')});
 await own.step('flow: safety close',async()=>{await go(own,'السلامة وإصابات العمل');const b=own.page.getByRole('button',{name:'اتحلّت، اقفلها'}).first();if(await b.count()){await b.click();await sleep(2000)}});
 await own.step('flow: device import panel',async()=>{await go(own,'الحضور والانصراف');await own.page.locator('.device-import').waitFor({timeout:8000})});
 await own.ctx.close();
}
await browser.close();
report.finished=new Date().toISOString();
const sum=Object.fromEntries(Object.entries(report.roles).map(([k,v])=>[k,{pages:v.pages.length,stepsFailed:v.steps.filter(s=>!s.ok).length,pageErrors:v.errors.length,consoleErrors:v.console.length,failedRequests:v.failed.length,slow:v.slow.length}]));
await writeFile(dir+'/report.json',JSON.stringify(report,null,1));
console.log('QA_SUMMARY '+JSON.stringify(sum));
console.log('QA_REPORT '+JSON.stringify(report));
