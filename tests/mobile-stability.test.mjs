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

test('rescue script is valid JavaScript and reloads once before showing the update screen', async () => {
  const layout = await read('app/layout.tsx');
  const script = layout.match(/const RESCUE=`([\s\S]*?)`;/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /90000/);
  assert.match(script, /setTimeout\(fail,12000\)/);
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
