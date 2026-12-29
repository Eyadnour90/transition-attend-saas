// Expiry flow agreed with Eyad (2026-12-29): 2 grace days for everyone, one email the day before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {render} from '../supabase/functions/_shared/mail.ts';

test('two grace days and one email a day before the end', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (q, a = []) => (await db.query(q, a)).rows[0];
  const company = async (hours, extra = {}) => {
    const u = randomUUID();
    const t = (await one('insert into attend_private.tenants(payload) values($1) returning id', [{name: 'Co', plan: 'premium', billingStatus: 'trial', expiresAt: new Date(Date.now() + hours * 3600000).toISOString(), policy: {timezone: 'Africa/Cairo'}, ...extra}])).id;
    const b = (await one(`insert into attend_private.branches(tenant_id,payload) values($1,'{"name":"Main"}') returning id`, [t])).id;
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [u, u + '@qa.invalid']);
    const e = (await one('insert into attend_private.employees(tenant_id,payload) values($1,$2) returning id', [t, {name: 'o', email: u + '@qa.invalid', role: 'owner', branchId: b, active: true, salary: 1}])).id;
    await db.query('insert into attend_private.members values($1,$2,$3,$4,$5)', [t, u, e, 'owner', b]);
    return t;
  };
  const live = async t => (await one('select attend_private.is_live($1) r', [t])).r;
  const mails = async t => (await one(`select count(*)::int n from attend_private.mail_outbox where tenant_id=$1 and kind='expiring'`, [t])).n;
  try {
    await db.exec('alter table auth.users add column if not exists created_at timestamptz default now()');
    for (const billingStatus of ['trial', 'active']) {
      assert.equal(await live(await company(-47, {billingStatus})), true, billingStatus + ' inside grace');
      assert.equal(await live(await company(-49, {billingStatus})), false, billingStatus + ' after grace');
    }
    assert.equal(await live(await company(-1, {billingStatus: 'pending_verification'})), false);
    const stopped = await company(-49);
    await db.query(`update attend_private.tenants set created_at=now()-interval '30 days' where id=$1`, [stopped]);
    assert.equal((await one(`select attend_private.retention_stop(id)=(payload->>'expiresAt')::timestamptz+interval '2 days' r from attend_private.tenants where id=$1`, [stopped])).r, true);

    const due = await company(23), early = await company(30), past = await company(-1);
    const cancelled = await company(20, {cancelledAt: new Date().toISOString()}), special = await company(20, {special: true, billingStatus: 'exempt'});
    const scan = () => db.query(`select public.hodoory_retention_service('scan','{}')`);
    await scan(); await scan();
    assert.equal(await mails(due), 1, 'one email only');
    for (const t of [early, past, cancelled, special]) assert.equal(await mails(t), 0);
    // A renewal that ends later gets its own email then.
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()+interval '20 hours')::text) where id=$1`, [due]);
    await scan();
    assert.equal(await mails(due), 2);
  } finally { await db.close(); }
});

test('the email says when it ends and that two days are left', () => {
  const m = render('expiring', {company: 'شركة <b>', endsAt: new Date(Date.now() + 86400000).toISOString()});
  assert.match(m.subject, /بكره آخر يوم/); assert.match(m.html, /يومين بس/); assert.ok(!m.html.includes('شركة <b>'));
  assert.match(render('expiring', {endsAt: new Date().toISOString()}).subject, /النهارده آخر يوم/);
});
