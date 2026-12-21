// Data protection tools (law 151): owner's full company export (owner only, once a minute,
// no secrets or other companies), and employee data rights (see own data only, request
// copy/correction/deletion, owner/HR decide with reasons, notices + audit).
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('data rights and company export on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const rights = (user, t, action, body = {}) => as(user, `select public.hodoory_data_rights($1,$2,$3) r`, [t, action, body]);
  const company = async name => {
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name, plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}]);
    const person = async (role, name) => {
      const u = randomUUID(), e = randomUUID(), email = `${role}-${u.slice(0, 8)}@example.invalid`;
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name, email, active: true, role, nationalId: '29001011234567', salary: 9000}]);
      await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,$4)`, [t, u, e, role]);
      return {u, e, email};
    };
    return {t, owner: await person('owner', 'Owner ' + name), hr: await person('hr', 'HR ' + name), emp: await person('employee', 'Emp ' + name)};
  };
  try {
    await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now();`);
    const a = await company('Alpha'), b = await company('Beta');
    await db.query(`insert into attend_private.employee_history(id,tenant_id,employee_id,actor_id,event,changes) values(gen_random_uuid(),$1,$2,$3,'salary.changed','{"salary":9000}'),(gen_random_uuid(),$1,$4,$3,'salary.changed','{}'),(gen_random_uuid(),$5,$6,$3,'salary.changed','{}')`,
      [a.t, a.emp.e, a.owner.u, a.hr.e, b.t, b.emp.e]);
    await db.query(`insert into attend_private.employee_documents(id,tenant_id,employee_id,title,category,file_name,object_path,size_bytes,state,created_by,content_hash) values(gen_random_uuid(),$1,$2,'Contract','contract','c.pdf',$3,100,'ready',$4,$5)`,
      [a.t, a.emp.e, `${a.t}/${a.emp.e}/x.pdf`, a.owner.u, 'f'.repeat(64)]);

    // The employee sees only their own data.
    const mine = await rights(a.emp.u, a.t, 'mine');
    assert.equal(mine.employee.name, 'Emp Alpha');
    assert.ok(mine.history.some(h => h.event === 'salary.changed'));
    const own = Number((await one(`select count(*) n from attend_private.employee_history where employee_id=$1`, [a.emp.e])).n);
    assert.equal(mine.history.length, own, 'only this employee history');
    assert.equal(mine.documents.length, 1);
    assert.equal(mine.documents[0].title, 'Contract');
    assert.ok(!JSON.stringify(mine).includes('HR Alpha'), 'no other employee');
    assert.ok(!JSON.stringify(mine).includes('object_path') && !JSON.stringify(mine).includes(a.t + '/'), 'no storage paths');
    await assert.rejects(rights(a.emp.u, b.t, 'mine'), /FORBIDDEN/, 'other company');
    await assert.rejects(rights(randomUUID(), a.t, 'mine'), /FORBIDDEN/);

    // Requests: validation, limits, who decides.
    await assert.rejects(rights(a.emp.u, a.t, 'create', {kind: 'wipe'}), /INVALID_INPUT/);
    await assert.rejects(rights(a.emp.u, a.t, 'create', {kind: 'correct', details: ''}), /DETAILS_REQUIRED/);
    const r1 = await rights(a.emp.u, a.t, 'create', {kind: 'correct', details: 'My national ID has a typo'});
    await rights(a.emp.u, a.t, 'create', {kind: 'copy'});
    await rights(a.emp.u, a.t, 'create', {kind: 'delete', details: 'Remove my old phone number'});
    await assert.rejects(rights(a.emp.u, a.t, 'create', {kind: 'copy'}), /TOO_MANY_PENDING/);
    const notices = Number((await one(`select count(*) n from attend_private.notices where tenant_id=$1 and title like 'طلب بيانات%'`, [a.t])).n);
    assert.equal(notices, 6, 'owner and HR are told about each request');
    await assert.rejects(rights(a.emp.u, a.t, 'list'), /FORBIDDEN/, 'employee cannot see the inbox');
    const inbox = await rights(a.hr.u, a.t, 'list');
    assert.equal(inbox.length, 3);
    assert.equal(inbox[0].name, 'Emp Alpha');
    assert.equal((await rights(b.owner.u, b.t, 'list')).length, 0, 'companies are separate');
    await assert.rejects(rights(a.hr.u, a.t, 'decide', {id: r1.id, status: 'refused', response: ''}), /REASON_REQUIRED/);
    await assert.rejects(rights(a.emp.u, a.t, 'decide', {id: r1.id, status: 'done'}), /FORBIDDEN/);
    await assert.rejects(rights(b.owner.u, b.t, 'decide', {id: r1.id, status: 'done'}), /NOT_FOUND/);
    assert.deepEqual(await rights(a.hr.u, a.t, 'decide', {id: r1.id, status: 'done', response: 'Fixed'}), {id: r1.id, status: 'done'});
    await assert.rejects(rights(a.owner.u, a.t, 'decide', {id: r1.id, status: 'refused', response: 'Again'}), /ALREADY_DECIDED/);
    const after = await rights(a.emp.u, a.t, 'mine');
    assert.equal(after.dataRequests.find(x => x.id === r1.id).status, 'done');
    assert.equal(Number((await one(`select count(*) n from attend_private.notices where user_id=$1 and title like 'تم تنفيذ%'`, [a.emp.u])).n), 1);
    // HR cannot decide the owner's own request.
    const ownReq = await rights(a.owner.u, a.t, 'create', {kind: 'copy'});
    await assert.rejects(rights(a.hr.u, a.t, 'decide', {id: ownReq.id, status: 'done'}), /FORBIDDEN/);
    await assert.rejects(rights(a.owner.u, a.t, 'decide', {id: ownReq.id, status: 'done'}), /FORBIDDEN/, 'nobody decides their own');
    assert.ok(Number((await one(`select count(*) n from attend_private.audit where tenant_id=$1 and event like 'data_request.%'`, [a.t])).n) >= 5);

    // Company export: owner only, own company only, no secrets, once a minute.
    await assert.rejects(rights(a.hr.u, a.t, 'company_export'), /FORBIDDEN/);
    await assert.rejects(rights(a.emp.u, a.t, 'company_export'), /FORBIDDEN/);
    const ex = await rights(a.owner.u, a.t, 'company_export');
    assert.equal(ex.company, 'Alpha');
    assert.equal(ex.tables.employees.length, 3);
    assert.equal(ex.tables.employee_history.length, Number((await one(`select count(*) n from attend_private.employee_history where tenant_id=$1`, [a.t])).n));
    assert.equal(ex.tables.members.length, 3);
    assert.ok(ex.tables.data_requests.length >= 4);
    const text = JSON.stringify(ex);
    assert.ok(!text.includes('Beta'), 'no other company');
    assert.ok(!text.includes('object_path') && !text.includes('content_hash') && !text.includes('"tenant_id"'), 'internal columns removed');
    await assert.rejects(rights(a.owner.u, a.t, 'company_export'), /RATE_LIMITED/);
    await db.query(`update attend_private.portal_rate_limits set expires_at=now()-interval '1 second' where key=$1`, ['export:' + a.t]);
    assert.ok((await rights(a.owner.u, a.t, 'company_export')).tables.employees);
    await db.query('set role anon');
    await assert.rejects(db.query(`select public.hodoory_data_rights($1,'mine','{}')`, [a.t]), /permission denied/);
    await db.query('reset role');
  } finally { await db.close(); }
});
