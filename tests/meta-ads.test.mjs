// Meta ads measurement: server events only from confirmed live payments, hashed identity, service-role only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rebuild} from '../scripts/db-rebuild.mjs';
const sha = v => createHash('sha256').update(v).digest('hex');

test('confirmed payments become hashed Meta events', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, a = []) => (await db.query(sql, a)).rows[0];
  const as = async (role, action, body = {}) => { await db.query(`select set_config('request.jwt.claims',$1,false)`, [JSON.stringify({role})]); try { return (await one('select public.hodoory_meta_service($1,$2) r', [action, body])).r; } finally { await db.query(`select set_config('request.jwt.claims','',false)`); } };
  try {
    for (const r of ['anon', 'authenticated']) assert.equal((await one(`select has_function_privilege($1,'public.hodoory_meta_service(text,jsonb)','execute') ok`, [r])).ok, false);
    await assert.rejects(as('authenticated', 'config'), /FORBIDDEN/);
    assert.equal((await one(`select attend_private.meta_phone('0100 123 4567') p`)).p, '201001234567');
    assert.equal((await one(`select attend_private.meta_phone('+201001234567') p`)).p, '201001234567');
    assert.equal((await one(`select attend_private.meta_phone('123') p`)).p, null);
    const signup = async email => { const id = randomUUID(), token = sha(id); await db.query(`insert into attend_private.signups(id,email,profile,token_hash,pw_hash,ip_hash,terms_language,expires_at) values($1,$2,$3,$4,'x','x','ar',now()+interval '1 day')`, [id, email, {name: 'A', company: 'B', phone: '01001234567', plan: 'premium', city: 'Cairo'}, token]); return {id, eh: token.slice(0, 16)}; };
    const pay = async (s, purpose = 'setup', amount = 1000) => { const id = randomUUID(); await db.query(`insert into attend_private.billing_attempts(id,signup_id,plan,purpose,amount_minor,state,expires_at,integration_id) values($1,$2,'premium',$3,$4,'pending',now()+interval '1 day',1)`, [id, s.id, purpose, amount]); await db.query(`update attend_private.billing_attempts set state='confirmed' where id=$1`, [id]); return id; };
    const a = await signup('owner@example.com');
    await pay(a);
    assert.equal((await one('select count(*)::int n from attend_private.meta_queue')).n, 0, 'test-mode payments never reach Meta');
    await db.query(`insert into vault.decrypted_secrets(name,decrypted_secret) values('hodoory_paymob_live_v1','{}')`);
    assert.equal((await as('service_role', 'web', {ip: '1.1.1.1', ua: 'UA', fbp: 'fb.1.1.2', fbc: 'fb.1.1.click', eh: a.eh, url: 'https://app.hodoory.com/'})).ok, true);
    const id = await pay(a);
    await pay(await signup('qa@hodoory.test'));
    const list = await as('service_role', 'claim');
    assert.equal(list.length, 1, 'QA accounts are skipped');
    const e = list[0];
    assert.equal(e.event_name, 'StartTrial'); assert.equal(e.event_id, 'pay-' + id);
    assert.deepEqual(e.user_data.em, [sha('owner@example.com')]); assert.deepEqual(e.user_data.ph, [sha('201001234567')]);
    assert.equal(e.user_data.fbc, 'fb.1.1.click'); assert.equal(Number(e.custom_data.value), 10); assert.equal(e.custom_data.currency, 'EGP'); assert.equal(e.custom_data.predicted_ltv, 11988);
    assert.ok(!JSON.stringify(e).includes('owner@example.com'));
    assert.equal((await as('service_role', 'claim')).length, 0, 'claimed events are not sent twice');
    await as('service_role', 'done', {id: e.id, ok: true});
    assert.ok((await one('select sent_at from attend_private.meta_queue where id=$1', [e.id])).sent_at);
    await pay(a, 'renew', 99900);
    const r = (await as('service_role', 'claim'))[0];
    assert.equal(r.event_name, 'Purchase'); assert.equal(Number(r.custom_data.value), 999);
    await db.query('select attend_private.meta_dispatch()');
  } finally { await db.close(); }
});
test('the pixel only runs for marketing visitors and both sites allow it', () => {
  const lib = readFileSync('lib/meta.ts', 'utf8');
  assert.match(lib, /marketingVisitor\(\)/); assert.match(lib, /'autoConfig',false/);
  for (const f of ['public/.htaccess', 'website/htaccess']) { const csp = readFileSync(f, 'utf8'); assert.match(csp, /script-src [^;]*connect\.facebook\.net/); assert.match(csp, /connect-src [^;]*www\.facebook\.com/); }
  assert.doesNotMatch(readFileSync('website/admin/htaccess', 'utf8'), /facebook/);
  assert.match(JSON.parse(readFileSync('config/meta.json', 'utf8')).pixel, /^(\d{10,20})?$/);
});
