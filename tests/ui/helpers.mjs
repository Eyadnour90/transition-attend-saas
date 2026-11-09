import {test as base,expect} from '../../scripts/qa-ui/node_modules/@playwright/test/index.mjs';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createClient} from '@supabase/supabase-js';
export {expect};
export const fixture=JSON.parse(await readFile(join(process.env.HODOORY_UI_WORKDIR,'fixtures.json'),'utf8'));
export const test=base.extend({evidence:[async({page,context},use,info)=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(['http:','https:'].includes(u.protocol)&&!['localhost','127.0.0.1'].includes(u.hostname)){errors.push('Unexpected external request '+u.origin);return route.abort()}return route.continue()});
 await use();
 if(info.status!==info.expectedStatus)console.log('UI failure:',(await page.locator('body').innerText().catch(()=>'' )).slice(0,10000));
 else{expect(errors).toEqual([]);await info.attach('verified-interface',{body:await page.screenshot({fullPage:true,animations:'disabled'}),contentType:'image/png'})}
 },{auto:true}]});
export function person(c,role){return role==='owner'?c.owner:c.people[role]}
export async function client(c,role='owner'){
 const a=person(c,role),sdk=createClient(fixture.supabaseURL,fixture.anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const r=await sdk.auth.signInWithPassword({email:a.email,password:fixture.password});expect(r.error).toBeNull();return sdk;
}
export async function rpc(c,name,args){const r=await c.rpc(name,args);expect(r.error,name).toBeNull();return r.data}
export async function state(c){return rpc(await client(c),'attend_workspace',{p_tenant:c.id,p_month:fixture.month})}
export async function enter(page,c,role='owner'){
 await page.goto(fixture.baseURL+'/company/?id='+c.id);
 await page.locator('[name=email]').fill(person(c,role).email);await page.locator('[name=password]').fill(fixture.password);
 await page.getByRole('button',{name:'الدخول للسيستم',exact:true}).click();await expect(page.locator('.user-name')).toHaveText(person(c,role).name);
}
export async function nav(page,name){await page.locator('.sidebar nav button').filter({has:page.getByText(name,{exact:true})}).click()}
export async function openFile(page,c,role='employee'){
 await nav(page,'الموظفون');await page.getByRole('row').filter({hasText:person(c,role).email}).getByRole('button',{name:'ملف الموظف',exact:true}).click();
 await expect(page.locator('.employee-file h1')).toHaveText(person(c,role).name);await expect(page.locator('.employee-file-tabs')).toBeVisible();
}
export async function fileData(c,role='employee'){return rpc(await client(c),'hodoory_employee_file',{p_tenant:c.id,p_employee:person(c,role).employeeId})}
export function pdfBytes(){
 const content='BT /F1 12 Tf 30 100 Td (Fictional Hodoory QA document) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`];
 let text='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(text));text+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`}
 const start=Buffer.byteLength(text);text+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;return Buffer.from(text);
}
export async function uploadPdf(page,title,buffer=pdfBytes(),name='qa-document.pdf'){
 await page.locator('.employee-file-tabs').getByRole('button',{name:'المستندات',exact:true}).click();
 await page.locator('.employee-document-upload [name=title]').fill(title);await page.locator('.employee-document-upload [name=file]').setInputFiles({name,mimeType:'application/pdf',buffer});
 await page.getByRole('button',{name:'رفع المستند',exact:true}).click();
}
export async function downloadDocument(page,article){
 const response=page.waitForResponse(r=>r.url().endsWith('/functions/v1/employee-documents')&&r.request().postData()?.includes('"action":"open"'));
 const bytes=new Promise(resolve=>{page.once('download',resolve);page.context().once('page',p=>p.once('download',resolve))});
 await article.getByRole('button',{name:'تحميل',exact:true}).click();const actual=await response;expect(actual.headers()['content-type']).toBe('application/pdf');expect(actual.headers()['cache-control']).toContain('no-store');expect(await actual.body()).toEqual(pdfBytes());
 const d=await bytes;expect(await d.failure()).toBeNull();expect(await readFile(await d.path())).toEqual(pdfBytes());return d.suggestedFilename();
}
export async function emailLink(address){
 let message;
 await expect.poll(async()=>{const r=await fetch('http://127.0.0.1:54324/api/v1/messages');const body=await r.json();message=body.messages?.find(m=>m.To?.some(t=>t.Address===address));return !!message},{timeout:30000}).toBe(true);
 const r=await fetch('http://127.0.0.1:54324/api/v1/message/'+message.ID),body=await r.json(),text=body.HTML||body.Text||'';
 const links=[...text.matchAll(/https?:\/\/[^\s"<>]+/g)].map(m=>m[0].replaceAll('&amp;','&'));
 const link=links.find(x=>x.includes('/auth/v1/verify?'));expect(link,'real local Auth email verification link').toBeTruthy();expect(new URL(link).origin).toBe(fixture.supabaseURL);return link;
}
