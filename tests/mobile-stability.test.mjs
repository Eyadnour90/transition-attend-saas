import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('every browser Supabase client uses the in-tab lock, not the cross-tab navigator lock', async () => {
  const source = await read('lib/client.ts');
  const clients = source.match(/createClient\(/g) ?? [];
  const locks = source.match(/lock:processLock/g) ?? [];
  assert.ok(clients.length >= 2);
  assert.equal(locks.length, clients.length);
});

test('startup never forces a reload and releases the notice after late hydration', async () => {
  const layout = await read('app/layout.tsx');
  const script = layout.match(/const RESCUE=`([\s\S]*?)`;/)[1];
  assert.doesNotThrow(() => new Function(script));
  const source = script;
  for(const scenario of ['slow','normal','offline','script','hidden','retry']){
   let events={},tick,timeout,card,btn={},p={},calls=[],listeners={addEventListener(k,f){events[k]=f},removeEventListener(k){delete events[k]}};
   const body={appendChild(x){card=x;x.parentNode=this},removeChild(){card=null}};
   let ctx={window:{...listeners},document:{...listeners,body,createElement(){return {style:{},setAttribute(){},querySelector(s){return s==='p'?p:btn}}}},navigator:{onLine:true},location:{href:'https://app.hodoory.com/transition/?company=abc#x',replace(u){calls.push(u)}},URL,setTimeout(f,ms){timeout=f;assert.ok(ms>0)},setInterval(f){tick=f},clearTimeout(){},clearInterval(){}};
   runInNewContext('delete Promise.withResolvers;delete Array.prototype.toSorted;'+source,ctx);
   assert(runInNewContext('Promise.withResolvers().promise instanceof Promise && [2,1].toSorted()[0]===1',ctx));
   tick();assert(!card);
   if(scenario==='normal')ctx.window.__hdAlive=1;
   if(scenario==='offline'){ctx.navigator.onLine=false;events.offline();btn.onclick();assert(btn.disabled);ctx.navigator.onLine=true;events.online();assert(!card)}
   if(scenario==='script'){events.error({target:{tagName:'SCRIPT',src:'/_next/test.js'}});assert(card)}
   if(scenario==='hidden')ctx.document.hidden=true;
   timeout();tick();assert.equal(calls.length,0);
   if(scenario==='hidden'){assert(!card);ctx.document.hidden=false;events.visibilitychange()}
   if(scenario!=='normal')assert(card);
   if(scenario==='retry'){btn.onclick();assert.match(calls[0],/transition\/\?company=abc&r=\d+#x/)}
   ctx.window.__hdAlive=1;tick();assert(!card);assert.equal(Object.keys(events).length,0)
  }
  assert.match(layout, /dangerouslySetInnerHTML=\{\{__html:RESCUE\}\}/);
});

test('install guide recognises in-app browsers, iPhone, Android and desktop', async () => {
  const source = await read('components/install-guide.tsx');
  const pattern = new RegExp(source.match(/if\(\/(.+?)\/i\.test\(ua\)\)return'inapp'/)[1], 'i');
  assert.ok(pattern.test('Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile Safari/537.36 Instagram 320.0'));
  assert.ok(pattern.test('Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]'));
  assert.ok(pattern.test('Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 WhatsApp/2.24'));
  assert.ok(!pattern.test('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1'));
  assert.match(source, /7\*864e5/);
  assert.match(source, /setTimeout\(\(\)=>setShow\(true\),2500\)/);
});

test('phone Back walks the in-app trail before leaving the workspace', async () => {
  const source = await read('components/workspace.tsx');
  assert.match(source, /addEventListener\('popstate',onPop\)/);
  assert.match(source, /can:\(\)=>mobileNav\|\|!!modal\|\|tab==='employee-file'\|\|trail\.current\.length>1/);
});

test('employee link card warns against the plain app address and offers WhatsApp', async () => {
  const source = await read('components/join-card.tsx');
  assert.match(source, /wa\.me\/\?text=/);
  assert.match(source, /app\.hodoory\.com/);
});
