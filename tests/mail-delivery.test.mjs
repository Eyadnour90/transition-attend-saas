// Email queue (claim, sent, retry with delays, welcome once) on the database rebuilt from the
// migrations, and every template renders safely in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {render,day,money} from '../supabase/functions/_shared/mail.ts';

test('templates: every kind renders, escapes names and shows dates/amounts', () => {
  const data = {company: '<script>x</script> & Co', endsAt: '2027-01-15T10:00:00Z', amountMinor: 49900, masked: 'xxxx-2346', stage: 2, deleteAt: '2027-03-01T00:00:00Z', stoppedAt: '2026-12-01T00:00:00Z'};
  for (const kind of ['welcome', 'cancelled', 'resumed', 'renewed', 'card_failed', 'retention_warning', 'test']) {
    const m = render(kind, data);
    assert(m, kind);
    assert(!m.html.includes('<script>'), kind + ' escapes');
    assert(m.subject.length > 5 && m.subject.length <= 200 && !/[\r\n]/.test(m.subject), kind + ' subject');
    assert(m.html.includes('https://app.hodoory.com'), kind + ' link');
    assert(m.text.length > 20 && !m.text.includes('<b>'), kind + ' text');
  }
  assert.equal(render('unknown', {}), null);
  assert.equal(money(49900), '499 EGP');
  assert.equal(money(150), '1.50 EGP');
  assert.match(day('2027-01-15T10:00:00Z'), /15/);
  assert.match(render('retention_warning', data).subject, /2 من 3/);
  assert.match(render('renewed', data).html, /499 EGP/);
  assert.match(render('retention_warning', {...data, stage: 3}).html, /آخر تنبيه/);
});

test('mail queue on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const svc = async (a, b = {}) => (await one(`select public.hodoory_mail_service($1,$2) r`, [a, b])).r;
  try {
    await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now();`);
    const t = randomUUID(), u = randomUUID();
    await db.query(`insert into auth.users(id,email) values($1,'owner-mail@example.invalid')`, [u]);
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"Mail Co"}')`, [t]);
    await db.query(`insert into attend_private.members(tenant_id,user_id,role) values($1,$2,'owner')`, [t, u]);
    assert.deepEqual(await svc('welcome', {tenant: t}), {queued: true});
    assert.deepEqual(await svc('welcome', {tenant: t}), {queued: false});
    await svc('test', {to: 'Eyad@Example.invalid'});
    await assert.rejects(svc('test', {to: 'bad'}), /INVALID_EMAIL/);
    let rows = await svc('claim');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].kind, 'welcome');
    assert.equal(rows[0].payload.company, 'Mail Co');
    assert.equal(rows[1].to, 'eyad@example.invalid');
    assert.equal((await svc('claim')).length, 0, 'claimed rows are locked');
    assert.deepEqual(await svc('sent', {id: rows[0].id, providerId: 'p1'}), {ok: true});
    assert.deepEqual(await svc('sent', {id: rows[0].id, providerId: 'p1'}), {ok: false}, 'only once');
    await svc('failed', {id: rows[1].id, error: 'rate_limit'});
    const f = await one(`select attempts,last_error,locked_until>now()+interval '4 minutes' later from attend_private.mail_outbox where id=$1`, [rows[1].id]);
    assert.deepEqual(f, {attempts: 1, last_error: 'rate_limit', later: true});
    await db.query(`update attend_private.mail_outbox set locked_until=now()-interval '1 second' where id=$1`, [rows[1].id]);
    assert.equal((await svc('claim')).length, 1, 'retried after the delay');
    await svc('failed', {id: rows[1].id, error: 'invalid_to', final: true});
    await db.query(`update attend_private.mail_outbox set locked_until=locked_until where id=$1`, [rows[1].id]);
    assert.equal((await svc('claim')).length, 0, 'a final failure is not retried');
    const s = await svc('status');
    assert.equal(Number(s.sent24h), 1);
    for (const role of ['anon', 'authenticated']) {
      await db.query(`set role ${role}`);
      await assert.rejects(db.query(`select public.hodoory_mail_service('claim','{}')`), /permission denied/);
      await db.query('reset role');
    }
  } finally { await db.close(); }
});
