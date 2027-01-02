// hodoory.com: a server that never answers must end in a clear error, not a contact form stuck on "sending".
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {content} from '../website/content.mjs';

const src = readFileSync(new URL('../website/assets/site.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('  async function rpc('), src.indexOf('  const codeOf = err'));
const make = fetch => {
  const t = {cleared: 0};
  const rpc = new Function('cfg', 'fetch', 'setTimeout', 'clearTimeout', code + '\nreturn rpc;')({supa: 'https://x.test', key: 'k'}, fetch, (fn, ms) => { t.fire = fn; t.ms = ms; return 1; }, () => { t.cleared++; });
  return {rpc, t};
};
const untilAbort = signal => new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));

test('no answer, or a body that never finishes, ends as TIMEOUT', async () => {
  for (const fetch of [(_, o) => untilAbort(o.signal), async (_, o) => ({ok: true, text: () => untilAbort(o.signal)})]) {
    const {rpc, t} = make(fetch), p = rpc('hodoory_chat_start', {});
    await new Promise(r => setImmediate(r));
    assert.ok(t.ms > 0 && t.ms <= 30000);
    t.fire();
    await assert.rejects(p, /^Error: TIMEOUT$/);
    assert.equal(t.cleared, 1);
  }
});

test('answers, server errors and network errors stay as they were', async () => {
  const ok = make(async () => ({ok: true, text: async () => '{"id":"1"}'}));
  assert.deepEqual(await ok.rpc('x', {}), {id: '1'});
  assert.equal(ok.t.cleared, 1);
  await assert.rejects(make(async () => ({ok: false, status: 400, text: async () => '{"message":"RATE_LIMITED"}'})).rpc('x', {}), /RATE_LIMITED/);
  await assert.rejects(make(async () => { throw new TypeError('Failed to fetch'); }).rpc('x', {}), /Failed to fetch/);
});

test('the timeout has its own words in both languages', () => {
  for (const c of Object.values(content)) assert.ok(JSON.stringify(c).includes('"TIMEOUT":'));
});
