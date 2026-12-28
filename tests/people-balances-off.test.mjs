// الموظف بيشوف نفسه بس في شؤون الموظفين، والشركة اللي عليها balancesOff مالهاش رصيد إجازات وأذونات.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('people view self-only for employees + balancesOff skips balance checks', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const t = randomUUID();
  await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name: 'x', plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}]);
  const person = async role => {
    const u = randomUUID(), e = randomUUID(), email = `${role}-${u.slice(0, 8)}@example.invalid`;
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
    await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: role, email, active: true, role, leaveBalance: 0, permissionBalance: 0}]);
    await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,$4)`, [t, u, e, role]);
    return {u, e};
  };
  try {
    const owner = await person('owner'), emp = await person('employee'); await person('employee'); await person('hr');
    const view = u => as(u, `select public.hodoory_people($1,'view','{}') r`, [t]);
    const mine = await view(emp.u);
    assert.equal(mine.staff.length, 1); assert.equal(mine.staff[0].id, emp.e);
    assert.equal((await view(owner.u)).staff.length, 4);
    const off = async () => (await db.query(`select attend_private.balances_off($1) r`, [t])).rows[0].r;
    assert.equal(await off(), false);
    await db.query(`update attend_private.tenants set payload=payload||'{"balancesOff":true}' where id=$1`, [t]);
    assert.equal(await off(), true);
    const sql = (await db.query(`select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure) r`)).rows[0].r;
    assert.equal((sql.match(/balances_off\(t\)/g) || []).length, 2);
  } finally { await db.close(); }
});
