// Installed app reopens the company link the person signed in from (not the public front page).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {companyHomePath} from '../lib/company-portal.ts';
test('company home path from the company link',()=>{
 assert.equal(companyHomePath('/transition',''),'/transition');
 assert.equal(companyHomePath('/transition/',''),'/transition');
 assert.equal(companyHomePath('/company/','?id=838090e4-7ece-4842-a112-607e9bd166d3'),'/company/?id=838090e4-7ece-4842-a112-607e9bd166d3');
 assert.equal(companyHomePath('/company/','?id=nope'),'');
 assert.equal(companyHomePath('/','') ,'');
});
test('front-page redirect only in the installed app and only to a safe local path',()=>{
 const src=readFileSync(new URL('../app/layout.tsx',import.meta.url),'utf8');const code=src.match(/const HOME=`([\s\S]*?)`;/)[1];
 const run=(path,standalone,home)=>{let to='';const store={'hodoory-company-home':home};const w={location:{pathname:path,search:'',hash:'',replace:u=>{to=u}},matchMedia:()=>({matches:standalone}),navigator:{},localStorage:{getItem:k=>store[k]??null}};
  new Function('window','location','matchMedia','navigator','localStorage',code)(w,w.location,w.matchMedia,w.navigator,w.localStorage);return to};
 assert.equal(run('/',true,'/transition'),'/transition');
 assert.equal(run('/',false,'/transition'),'','a normal browser tab stays on the front page');
 assert.equal(run('/desk/',true,'/transition'),'');
 assert.equal(run('/',true,'https://evil.example'),'');
 assert.equal(run('/',true,'//evil.example'),'');
 assert.equal(run('/',true,'//evilhost'),'');
});
