// 90-day deletion with three sent warnings, and detailed browser-error logging,
// on the database rebuilt from supabase/migrations (= production).
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('retention and browser errors', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const svc = async (action, body = {}) => (await one(`select public.hodoory_retention_service($1,$2) r`, [action, body])).r;
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [user ? JSON.stringify({sub: user, session_id: user, role: 'authenticated'}) : '']);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const company = async (name, expiresDaysAgo, extra = {}) => {
    const owner = randomUUID(), worker = randomUUID();
    const t = (await one(`insert into attend_private.tenants(payload) values($1) returning id`, [{name, plan: 'standard', billingStatus: 'active', expiresAt: new Date(Date.now() - expiresDaysAgo * 86400000).toISOString(), policy: {timezone: 'Africa/Cairo'}, ...extra}])).id;
    await db.query(`update attend_private.tenants set created_at=now()-interval '400 days' where id=$1`, [t]);
    const b = (await one(`insert into attend_private.branches(tenant_id,payload) values($1,'{"name":"Main"}') returning id`, [t])).id;
    for (const [u, role] of [[owner, 'owner'], [worker, 'employee']]) {
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, u + '@qa.invalid']);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      const e = (await one(`insert into attend_private.employees(tenant_id,payload) values($1,$2) returning id`, [t, {name: role, email: u + '@qa.invalid', role, branchId: b, active: true, salary: 1000}])).id;
      await db.query(`insert into attend_private.members values($1,$2,$3,$4,$5)`, [t, u, e, role, b]);
      await db.query(`insert into attend_private.records(tenant_id,employee_id,day,payload) values($1,$2,current_date,'{}') on conflict do nothing`, [t, e]).catch(() => {});
    }
    const tk = (await one(`insert into attend_private.tickets(tenant_id,creator_id,payload) values($1,$2,'{}') returning id`, [t, owner]).catch(() => ({id: null}))).id;
    if (tk) await db.query(`insert into attend_private.messages(ticket_id,user_id,payload) values($1,$2,'{}')`, [tk, owner]).catch(() => {});
    return {t, owner, worker};
  };
  try {
    // Columns some stubs lack.
    await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now();`);

    const live = await company('Live Co', -20);                 // still paid
    const old = await company('Old Co', 200);                    // stopped ~197 days ago
    const special = await company('Special Co', 200, {special: true, billingStatus: 'exempt'});
    const fresh = await company('Fresh Co', 10);                 // stopped a week ago

    // 1) Warnings: all three for the long-stopped company, none for live/special/fresh.
    let scan = await svc('scan');
    assert.equal(scan.warned, 3);
    assert.deepEqual(scan.due, [], 'nothing is due while the emails are unsent');
    const mails = (await db.query(`select payload from attend_private.mail_outbox where tenant_id=$1 and kind='retention_warning' order by id`, [old.t])).rows;
    assert.deepEqual(mails.map(m => m.payload.stage), [1, 2, 3]);
    for (const c of [live, special, fresh]) assert.equal((await one(`select count(*)::int n from attend_private.retention_notices where tenant_id=$1`, [c.t])).n, 0);
    assert.equal((await svc('scan')).warned, 0, 'a warning is sent once');
    assert.ok((await one(`select count(*)::int n from attend_private.notices where tenant_id=$1`, [old.t])).n >= 3, 'owner also sees it inside the app');
    await assert.rejects(svc('plan', {tenant: old.t}), /NOT_DUE/);
    await assert.rejects(svc('purge', {tenant: old.t}), /NOT_DUE/);

    // 2) Sent, but the last one less than 10 days ago: still not due.
    await db.query(`update attend_private.mail_outbox set sent_at=now()-interval '2 days' where tenant_id=$1`, [old.t]);
    assert.deepEqual((await svc('scan')).due, []);
    await db.query(`update attend_private.mail_outbox set sent_at=now()-interval '11 days' where tenant_id=$1`, [old.t]);
    assert.deepEqual((await svc('scan')).due, [old.t]);

    // 3) A renewal resets the clock: the old warnings no longer count.
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()+interval '5 days')::text) where id=$1`, [old.t]);
    assert.deepEqual((await svc('scan')).due, []);
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()-interval '200 days')::text) where id=$1`, [old.t]);
    scan = await svc('scan');
    assert.equal(scan.warned, 3, 'a new stop means three new warnings');
    assert.deepEqual(scan.due, []);
    await db.query(`update attend_private.mail_outbox set sent_at=now()-interval '11 days' where tenant_id=$1 and sent_at is null`, [old.t]);
    assert.deepEqual((await svc('scan')).due, [old.t]);

    // 4) Plan lists the users that belong only to this company; files must be gone before purging.
    const shared = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'shared@qa.invalid',now())`, [shared]);
    for (const c of [old, live]) {
      const e = (await one(`insert into attend_private.employees(tenant_id,payload) values($1,'{"name":"Shared","email":"shared@qa.invalid","role":"employee","active":true}') returning id`, [c.t])).id;
      await db.query(`insert into attend_private.members values($1,$2,$3,'employee',null)`, [c.t, shared, e]);
    }
    const plan = await svc('plan', {tenant: old.t});
    assert.deepEqual(plan.users.sort(), [old.owner, old.worker].sort(), 'someone also working elsewhere keeps the account');

    // 5) Purge: every company row goes, receipts are archived, other companies are untouched.
    await db.query(`insert into attend_private.billing_profiles(tenant_id,user_id,payload) values($1,$2,'{}')`, [old.t, old.owner]);
    await db.query(`insert into attend_private.billing_attempts(tenant_id,user_id,plan,purpose,amount_minor,integration_id,state,applied_at,applied_transaction_id,receipt_no,order_id) values($1,$2,'standard','renew',69900,1,'confirmed',now(),'9001',1500,'7001')`, [old.t, old.owner]);
    const before = (await one(`select count(*)::int n from attend_private.employees where tenant_id=$1`, [live.t])).n;
    const purged = await svc('purge', {tenant: old.t});
    assert.deepEqual(purged.users.sort(), [old.owner, old.worker].sort());
    assert.equal((await one(`select count(*)::int n from attend_private.tenants where id=$1`, [old.t])).n, 0);
    for (const tbl of ['employees', 'members', 'branches', 'notices', 'mail_outbox', 'retention_notices', 'audit', 'billing_attempts']) {
      assert.equal((await one(`select count(*)::int n from attend_private.${tbl} where tenant_id=$1`, [old.t])).n, 0, tbl);
    }
    assert.equal((await one(`select receipt_no from attend_private.billing_archive where tenant_id=$1`, [old.t])).receipt_no, 1500);
    assert.equal((await one(`select company from attend_private.purge_log where tenant_id=$1`, [old.t])).company, 'Old Co');
    assert.equal((await one(`select count(*)::int n from attend_private.employees where tenant_id=$1`, [live.t])).n, before);
    assert.equal((await one(`select count(*)::int n from attend_private.tenants where id=$1`, [special.t])).n, 1);

    // 6) Only the service can run any of this.
    for (const role of ['anon', 'authenticated']) {
      await db.query('begin'); await db.query(`set local role ${role}`);
      await assert.rejects(db.query(`select public.hodoory_retention_service('scan','{}')`), /permission denied/);
      await db.query('rollback');
    }

    // Browser errors ---------------------------------------------------------------------
    const log = async (user, p) => as(user, `select public.hodoory_log_error($1) r`, [p]);
    const base = {kind: 'runtime', message: 'TypeError: x is undefined at 42', source: 'https://app.hodoory.com/_next/static/chunks/a.js?v=1', line: 10, col: 5, stack: 'at f (a.js:10:5)', page: '/company/?id=secret#x', release: 'abc123'};
    await log(null, base);
    await log(null, {...base, message: 'TypeError: x is undefined at 77'}); // numbers do not split the group
    let row = await one(`select * from attend_private.client_errors`);
    assert.equal(row.hits, 2); assert.equal(row.page, '/company/'); assert.equal(row.tenant_id, null); assert.equal(row.release, 'abc123');
    for (const noise of ['Script error.', 'ResizeObserver loop limit exceeded', 'TypeError: Failed to fetch', 'TypeError: Load failed']) await log(null, {...base, message: noise});
    await log(null, {...base, message: 'boom', source: 'chrome-extension://abc/x.js'});
    await log(null, {kind: 'bogus', message: 'x'});
    assert.equal((await one(`select count(*)::int n from attend_private.client_errors`)).n, 1, 'noise is ignored');
    // A member may tag the company; a stranger may not.
    await log(live.owner, {...base, kind: 'promise', message: 'Unhandled rejection: Q', tenant: live.t});
    assert.equal((await one(`select tenant_id from attend_private.client_errors where kind='promise'`)).tenant_id, live.t);
    await log(live.owner, {...base, kind: 'react', message: 'Render failed', tenant: special.t});
    assert.equal((await one(`select tenant_id from attend_private.client_errors where kind='react'`)).tenant_id, null);
    // Rate limit: 30 per 10 minutes per caller.
    for (let i = 0; i < 40; i++) await log(fresh.worker, {...base, message: 'Flood ' + 'x'.repeat(i % 3) + String.fromCharCode(97 + (i % 26)) + i});
    assert.ok((await one(`select count(*)::int n from attend_private.client_errors where user_id=$1`, [fresh.worker])).n <= 30);
    // Owner-only reading.
    await assert.rejects(as(live.owner, `select public.hodoory_client_errors(7) r`), /FORBIDDEN/);
    const platform = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'p@qa.invalid',now())`, [platform]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [platform]);
    await db.query(`insert into attend_private.platform_staff(user_id,role) values($1,'platform_owner')`, [platform]);
    const list = await as(platform, `select public.hodoory_client_errors(7) r`);
    assert.ok(list.length >= 3);
    assert.ok(list.some(x => x.company === 'Live Co'));
  } finally { await db.close(); }
});
