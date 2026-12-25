// سياسة نهاية الخدمة لكل شركة: المالك والـ HR بيقروها ويحفظوها، والموظف لأ، وكل شركة ليها سياستها.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {normalizeEndPolicy} from '../lib/end-service.ts';

test('end-of-service policy per company on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const call = (u, t, action, body = {}) => as(u, `select public.hodoory_end_service($1,$2,$3) r`, [t, action, body]);
  const company = async name => {
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name, plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}]);
    const person = async role => {
      const u = randomUUID(), e = randomUUID(), email = `${role}-${u.slice(0, 8)}@example.invalid`;
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: role, email, active: true, role}]);
      await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,$4)`, [t, u, e, role]);
      return u;
    };
    return {t, owner: await person('owner'), hr: await person('hr'), emp: await person('employee')};
  };
  try {
    const a = await company('أ'), b = await company('ب');
    assert.equal((await call(a.owner, a.t, 'get')).policy, null);
    const p = normalizeEndPolicy({divisor: 26, rules: {resignation: {rateFirst: 0.5, percent: 50}}});
    const saved = await call(a.hr, a.t, 'save', {policy: p});
    assert.equal(saved.policy.divisor, 26); assert.equal(saved.policy.rules.resignation.percent, 50);
    assert.equal(normalizeEndPolicy((await call(a.owner, a.t, 'get')).policy).rules.resignation.rateFirst, 0.5);
    assert.equal((await call(b.owner, b.t, 'get')).policy, null, 'each company has its own policy');
    await assert.rejects(call(a.emp, a.t, 'get'), /FORBIDDEN/);
    await assert.rejects(call(b.owner, a.t, 'get'), /FORBIDDEN/);
    await assert.rejects(call(a.owner, a.t, 'save', {policy: {...p, hack: 1}}), /INVALID_POLICY/);
    await assert.rejects(call(a.owner, a.t, 'save', {policy: {...p, divisor: 0}}), /INVALID_POLICY/);
    await assert.rejects(call(a.owner, a.t, 'save', {policy: {...p, rules: {other: {}}}}), /INVALID_POLICY/);
    const audit = (await db.query(`select count(*) n from attend_private.audit where tenant_id=$1 and event='end_service.policy'`, [a.t])).rows[0].n;
    assert.equal(Number(audit), 1);
  } finally { await db.close(); }
});
