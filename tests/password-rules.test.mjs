// New-password rules: browser (lib/password-rules.ts) and server (billing-enroll) must agree.
import test from 'node:test';import assert from 'node:assert/strict';
import{passwordProblem,strongPassword,PASSWORD_RULES}from'../lib/password-rules.ts';
import{weakPassword}from'../supabase/functions/_shared/password.ts';
const cases={'Aa1!aaaaaa':null,'QA-1234-aA9!':null,'كلمة-Aa1!xyz':null,'aa1!aaaaaa':'upper','AA1!AAAAAA':'lower','Aa!aaaaaaa':'digit','Aa1aaaaaaa':'symbol','Aa1!aaaa':'length','Aa1 aaaaaa':'symbol','':'length',['Aa1!'+'a'.repeat(70)]:'tooLong',['Aa1!'+'ب'.repeat(40)]:'tooLong'};
test('each rule is reported in order and the server agrees with the browser',()=>{
 assert.deepEqual(PASSWORD_RULES.map(r=>r.id),['length','upper','lower','digit','symbol']);
 for(const[p,expected]of Object.entries(cases)){assert.equal(passwordProblem(p),expected,p);assert.equal(weakPassword(p),expected!==null,p);assert.equal(strongPassword(p),expected===null,p)}
 assert.equal(weakPassword(undefined),true);assert.equal(weakPassword(1234567890),true);
});
test('every screen that sets a password uses the checklist and blocks weak passwords',async()=>{
 const{readFile}=await import('node:fs/promises');const read=f=>readFile(new URL('../'+f,import.meta.url),'utf8');
 for(const f of['components/entry.tsx','components/company-portal.tsx','app/account/recovery/page.tsx','components/temp-password.tsx']){const s=await read(f);assert.match(s,/<NewPassword/,f);assert.match(s,/strongPassword\(/,f)}
 assert.match(await read('supabase/functions/billing-enroll/index.ts'),/weakPassword\(password\)/);
 assert.match(await read('app/readability.css'),/max-width:760px\)\{\s*input:not\(\[type=checkbox\]\)[^}]*font-size:16px/);
});
