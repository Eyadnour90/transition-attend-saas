// تغيير كلمة المرور زي دوامي: إيميل الاستعادة للمالك والـ HR بس، والباقي برابط من المالك أو الـ HR.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('password reset: owner/HR e-mail, employee link by owner/HR only', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const link = (u, t, e) => as(u, `select public.hodoory_reset_authorize($1,$2) r`, [t, e]);
  const portal = async (t, email, key) => (await db.query(`select public.hodoory_portal_recovery($1,$2,$3) r`, [t, email, key])).rows[0].r;
  const company = async name => {
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name, slug: 'co-' + t.slice(0, 6), plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}]);
    const person = async (role, account = true) => {
      const u = randomUUID(), e = randomUUID(), email = `${role}-${u.slice(0, 8)}@example.invalid`;
      if (account) {
        await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]);
        await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      }
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: role, email, active: true, role}]);
      if (account) await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,$4)`, [t, u, e, role]);
      return {u, e, email};
    };
    return {t, owner: await person('owner'), hr: await person('hr'), mgr: await person('manager'), emp: await person('employee'), fresh: await person('employee', false)};
  };
  try {
    const a = await company('أ'), b = await company('ب');
    const k = n => n.toString(16).padStart(64, '0');
    // Recovery e-mail gate: owner and HR yes, manager/employee/unknown no.
    assert.equal((await portal(a.t, a.owner.email, k(1))).staff, true);
    assert.equal((await portal(a.t, a.hr.email.toUpperCase(), k(2))).staff, true);
    assert.equal((await portal(a.t, a.mgr.email, k(3))).staff, false);
    assert.equal((await portal(a.t, a.emp.email, k(4))).staff, false);
    assert.equal((await portal(a.t, 'nobody@example.invalid', k(5))).staff, false);
    assert.equal((await portal(b.t, a.owner.email, k(6))).staff, false, 'another company');
    for (let i = 0; i < 10; i++) await portal(a.t, a.emp.email, k(7));
    assert.equal((await portal(a.t, a.emp.email, k(7))).limited, true);
    // Links: HR → employee/manager; owner → anyone else; never employee, never cross-company.
    const r = await link(a.hr.u, a.t, a.emp.e);
    assert.equal(r.email, a.emp.email); assert.ok(r.slug);
    assert.equal((await link(a.hr.u, a.t, a.mgr.e)).email, a.mgr.email);
    await assert.rejects(link(a.hr.u, a.t, a.owner.e), /FORBIDDEN/);
    assert.equal((await link(a.owner.u, a.t, a.hr.e)).email, a.hr.email);
    await assert.rejects(link(a.owner.u, a.t, a.owner.e), /USE_OWN_RESET/);
    await assert.rejects(link(a.emp.u, a.t, a.mgr.e), /FORBIDDEN/);
    await assert.rejects(link(a.mgr.u, a.t, a.emp.e), /FORBIDDEN/);
    await assert.rejects(link(b.owner.u, a.t, a.emp.e), /FORBIDDEN/);
    await assert.rejects(link(a.owner.u, a.t, b.emp.e), /EMPLOYEE_NOT_FOUND/);
    await assert.rejects(link(a.owner.u, a.t, a.fresh.e), /NO_ACCOUNT/);
    await db.query(`update attend_private.employees set payload=payload||'{"active":false}' where id=$1`, [a.emp.e]);
    await assert.rejects(link(a.owner.u, a.t, a.emp.e), /EMPLOYEE_INACTIVE/);
    const audits = (await db.query(`select count(*)::int n from attend_private.audit where tenant_id=$1 and event='password.link'`, [a.t])).rows[0].n;
    assert.equal(audits, 3);
    // HR limit: 30 links an hour.
    await db.query(`update attend_private.employees set payload=payload||'{"active":true}' where id=$1`, [a.emp.e]);
    for (let i = 0; i < 29; i++) await link(a.owner.u, a.t, a.emp.e);
    await assert.rejects(link(a.owner.u, a.t, a.emp.e), /RATE_LIMITED/);
  } finally { await db.close(); }
});

test('UI: employees get no recovery e-mail, HR link only for allowed roles', () => {
  const portal = readFileSync(new URL('../components/company-portal.tsx', import.meta.url), 'utf8');
  assert.match(portal, /action:'recovery'/);
  assert.match(portal, /if\(staff\.data\?\.staff\)\{saveCompanyReturn\(id\);await requestRecovery/);
  assert.match(portal, /verifyOtp\(\{token_hash:resetToken\.current,type:'recovery'\}\)/);
  const fn = readFileSync(new URL('../supabase/functions/reset-link/index.ts', import.meta.url), 'utf8');
  assert.match(fn, /generateLink\(\{type:'recovery'/);
  assert.doesNotMatch(fn, /resetPasswordForEmail|inviteUserByEmail/, 'no e-mail from the link function');
});
