// Platform owner subscriptions page: access gate, list, extend, plan change with limits, pause/resume, note.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('platform subscriptions on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const fails = async (c, sql, args, code) => { await claims(c); try { await assert.rejects(db.query(sql, args), e => String(e.message).includes(code)); } finally { await claims(null); } };
  try {
    const owner = randomUUID(), customer = randomUUID();
    for (const [id, mail] of [[owner, 'owner@example.invalid'], [customer, 'boss@example.invalid']]) {
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [id, mail]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]);
    }
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner]);
    const O = {sub: owner, session_id: owner, role: 'authenticated'}, C = {sub: customer, session_id: customer, role: 'authenticated'};
    const call = (c, action, body = {}) => as(c, `select public.hodoory_platform_subscriptions($1,$2) r`, [action, body]);
    const SQL = `select public.hodoory_platform_subscriptions($1,$2) r`;

    const paid = randomUUID(), trial = randomUUID(), qa = randomUUID(), internal = randomUUID();
    const soon = new Date(Date.now() + 3 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2),($3,$4),($5,$6),($7,$8)`, [
      paid, {name: 'Paid Co', plan: 'premium', billingStatus: 'active', expiresAt: soon},
      trial, {name: 'Trial Co', plan: 'standard', billingStatus: 'trial', expiresAt: '2099-01-01T00:00:00Z'},
      qa, {name: 'QA Live 1', plan: 'premium', billingStatus: 'exempt', expiresAt: '2099-01-01T00:00:00Z', qa: true},
      internal, {name: 'Internal', plan: 'premium', billingStatus: 'exempt', expiresAt: '2099-01-01T00:00:00Z'}]);
    await db.query(`insert into attend_private.internal_companies(tenant_id,owner_id) values($1,$2)`, [internal, owner]);
    await db.query(`insert into attend_private.members(tenant_id,user_id,role) values($1,$2,'owner')`, [paid, customer]);
    for (let i = 0; i < 31; i++) await db.query(`insert into attend_private.employees(tenant_id,payload) values($1,$2)`, [paid, {name: 'E' + i, email: `e${i}@x.invalid`, active: true}]);

    // Only the platform owner.
    await fails(C, SQL, ['list', {}], 'FORBIDDEN');
    await fails(null, SQL, ['list', {}], 'FORBIDDEN');

    let list = await call(O, 'list');
    const byName = n => list.companies.find(c => c.name === n);
    assert.equal(list.companies.length, 3, 'QA companies are hidden');
    assert.equal(byName('Paid Co').status, 'active');
    assert.equal(byName('Paid Co').employees, 31);
    assert.equal(byName('Paid Co').email, 'boss@example.invalid');
    assert.equal(byName('Internal').special, true);
    assert.equal(list.totals.expiring7, 1);
    assert.equal(list.totals.mrr, 999);

    // Extend from the current expiry.
    const before = new Date(byName('Paid Co').expiresAt).getTime();
    const ext = await call(O, 'extend', {tenant: paid, days: 30, reason: 'gift'});
    assert.ok(Math.abs(new Date(ext.expiresAt).getTime() - before - 30 * 864e5) < 2000);
    await fails(O, SQL, ['extend', {tenant: paid, days: 0}], 'INVALID_DAYS');
    await fails(O, SQL, ['extend', {tenant: paid, days: 400}], 'INVALID_DAYS');
    await fails(O, SQL, ['extend', {tenant: internal, days: 5}], 'SPECIAL_NO_PAYMENT');
    await fails(O, SQL, ['extend', {tenant: qa, days: 5}], 'NOT_FOUND');

    // Plan: downgrade blocked over 30 employees.
    await fails(O, SQL, ['plan', {tenant: paid, plan: 'standard'}], 'PLAN_LIMIT');
    await call(O, 'plan', {tenant: trial, plan: 'premium'});
    assert.equal((await one(`select payload->>'plan' p from attend_private.tenants where id=$1`, [trial])).p, 'premium');
    await fails(O, SQL, ['plan', {tenant: trial, plan: 'gold'}], 'INVALID_PLAN');

    // Pause locks the company; resume gives the time back.
    const left = new Date((await one(`select payload->>'expiresAt' e from attend_private.tenants where id=$1`, [paid])).e).getTime() - Date.now();
    await call(O, 'pause', {tenant: paid, on: true});
    assert.equal((await one(`select attend_private.is_live($1) l`, [paid])).l, false);
    list = await call(O, 'list');
    assert.equal(byName('Paid Co').status, 'paused');
    assert.equal(byName('Paid Co').autoRenew, false);
    await fails(O, SQL, ['extend', {tenant: paid, days: 5}], 'PAUSED');
    await call(O, 'pause', {tenant: paid, on: false});
    assert.equal((await one(`select attend_private.is_live($1) l`, [paid])).l, true);
    const back = new Date((await one(`select payload->>'expiresAt' e from attend_private.tenants where id=$1`, [paid])).e).getTime() - Date.now();
    assert.ok(Math.abs(back - left) < 5000, 'remaining time restored');
    const p = (await one(`select payload p from attend_private.tenants where id=$1`, [paid])).p;
    assert.ok(!('pausedAt' in p) && !('pausedLeft' in p));
    assert.equal(p.autoRenew, true);

    // Note.
    await call(O, 'note', {tenant: trial, note: '  call on Sunday '});
    list = await call(O, 'list');
    assert.equal(byName('Trial Co').note, 'call on Sunday');
    await call(O, 'note', {tenant: trial, note: ''});
    list = await call(O, 'list');
    assert.equal(byName('Trial Co').note, '');

    const events = (await db.query(`select event from attend_private.audit where tenant_id=$1 order by id`, [paid])).rows.map(r => r.event);
    assert.deepEqual(events.filter(e => e.startsWith('subscription.')), ['subscription.extended', 'subscription.paused', 'subscription.resumed_by_platform']);
  } finally { await db.close(); }
});
