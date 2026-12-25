// Section 4 features (2026-12-22): safety register (DB), fingerprint device import parsing,
// end-of-service estimate, and the help content per role.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {readGrid,toDays,autoMatch,plan,textGrid,parseTime,slashOrder,timesIn} from '../lib/device-import.ts';
import {endOfService,normalizeEndPolicy} from '../lib/end-service.ts';
import {helpFor,HELP_ITEMS} from '../lib/help.ts';

test('device times and dates', () => {
  assert.equal(parseTime('8:05'), '08:05');
  assert.equal(parseTime('08:05:33'), '08:05');
  assert.equal(parseTime('5:30 PM'), '17:30');
  assert.equal(parseTime('12:10 am'), '00:10');
  assert.equal(parseTime('4:15 م'), '16:15');
  assert.equal(parseTime('25:00'), null);
  assert.deepEqual(timesIn('08:01 12:30 17:05'), ['08:01', '12:30', '17:05']);
  assert.deepEqual(timesIn('8:01 AM, 5:02 PM'), ['08:01', '17:02']);
  assert.equal(slashOrder(['13/12/2026', '01/12/2026']), 'dmy');
  assert.equal(slashOrder(['12/13/2026']), 'mdy');
});

test('ZKTeco punch log (xlsx-like grid)', () => {
  const grid = [
    ['Department', 'Name', 'No.', 'Date/Time', 'Status'],
    ['Office', 'Ahmed Ali', '1', '01/12/2026 08:55:10', 'C/In'],
    ['Office', 'Ahmed Ali', '1', '01/12/2026 13:00:00', 'C/Out'],
    ['Office', 'Ahmed Ali', '1', '01/12/2026 17:05:00', 'C/Out'],
    ['Office', 'منى سعيد', '2', '01/12/2026 09:20:00', 'C/In'],
    ['Office', 'Ahmed Ali', '1', '02/12/2026 08:40:00', 'C/In'],
    ['Office', 'Ahmed Ali', '1', '02/12/2026 16:59:00', 'C/Out'],
  ];
  const days = toDays(readGrid(grid));
  assert.deepEqual(days.map(d => [d.dev, d.day, d.inTime, d.outTime]), [
    ['1', '2026-12-01', '08:55', '17:05'], ['2', '2026-12-01', '09:20', ''], ['1', '2026-12-02', '08:40', '16:59']]);
  const staff = [{id: 'a', name: 'Ahmed Ali', active: true}, {id: 'm', name: 'مُنى سعيد', active: true}, {id: 'x', name: 'Old', active: false}];
  const match = autoMatch([{dev: '1', name: 'Ahmed Ali'}, {dev: '2', name: 'منى سعيد'}, {dev: '9', name: 'Nobody'}], staff);
  assert.deepEqual(match, {1: 'a', 2: 'm'});
  const {rows, skipped} = plan(days, match, new Set(['a|2026-12-02']), '2026-12-22');
  assert.deepEqual(rows, [{employeeId: 'a', day: '2026-12-01', inTime: '08:55', outTime: '17:05'}]);
  assert.deepEqual(skipped.map(s => s.why).sort(), ['exists', 'single']);
  assert.equal(plan(days, {1: 'a'}, new Set(), '2026-11-30').skipped.filter(s => s.why === 'future').length, 2);
});

test('daily sheet with in/out and a multi-time cell, CSV and attlog.dat', () => {
  const daily = textGrid('AC-No.,Name,Date,Clock In,Clock Out\n7,Sara,2026-12-03,08:10,16:45\n8,Omar,2026-12-03,,\n');
  assert.deepEqual(toDays(readGrid(daily)).map(d => [d.dev, d.inTime, d.outTime]), [['7', '08:10', '16:45']]);
  const multi = [['الرقم', 'الاسم', 'التاريخ', 'الوقت'], ['3', 'كريم', '04/12/2026', '08:02 12:00 16:31']];
  assert.deepEqual(toDays(readGrid(multi)).map(d => [d.day, d.inTime, d.outTime]), [['2026-12-04', '08:02', '16:31']]);
  const dat = textGrid('    11\t2026-12-05 08:00:01\t1\t0\t1\t0\n    11\t2026-12-05 17:10:00\t1\t1\t1\t0\n');
  assert.deepEqual(toDays(readGrid(dat)).map(d => [d.dev, d.day, d.inTime, d.outTime]), [['11', '2026-12-05', '08:00', '17:10']]);
  assert.throws(() => readGrid([['a', 'b'], ['c', 'd']]), /HEADER/);
  assert.deepEqual(textGrid('"a, b",c\n'), [['a, b', 'c']]);
});

test('end of service follows the company policy', () => {
  // القيم الافتراضية
  const r = endOfService({start: '2020-01-01', end: '2025-12-31', wage: 9000, reason: 'unjustified', noticeDays: 0, leaveDays: 10, unpaidDays: 5, extras: 0, deductions: 1000});
  assert.equal(r.years, 6); assert.equal(r.months, 0); assert.equal(r.days, 0);
  const by = Object.fromEntries(r.lines.map(l => [l.key, l.amount]));
  assert.equal(by.unpaid, 1500); assert.equal(by.leave, 3000); assert.equal(by.notice, 27000);
  assert.ok(Math.abs(by.gratuity - 9000 * 2 * r.serviceYears) < 1);
  assert.equal(by.deductions, -1000);
  assert.equal(r.total, Math.round((1500 + 3000 + 27000 + by.gratuity - 1000) * 100) / 100);
  assert.ok(!r.warnings.some(w => /م\. \d|قانون|محامي/.test(w.ar)), 'no law articles or lawyer notes');
  const res = endOfService({start: '2024-03-01', end: '2026-12-22', wage: 6000, reason: 'resignation', noticeDays: 0, leaveDays: 0, unpaidDays: 0, extras: 0, deductions: 0});
  assert.equal(res.total, 0); assert.ok(res.warnings.some(w => w.ar.includes('7 يوم عمل')));
  const fixed = endOfService({start: '2023-01-01', end: '2026-12-22', wage: 6000, reason: 'fixed_term_employer', noticeDays: 0, leaveDays: 0, unpaidDays: 0, extras: 0, deductions: 0});
  assert.ok(!fixed.lines.some(l => l.key === 'gratuity') && fixed.warnings.some(w => w.ar.includes('بعد 5 سنين')));
  assert.throws(() => endOfService({start: '2026-02-01', end: '2026-01-01', wage: 1, reason: 'resignation', noticeDays: 0, leaveDays: 0, unpaidDays: 0, extras: 0, deductions: 0}), /DATES/);

  // سياسة شركة: الأجر ÷ 26، إجازات بحد 15 يوم، مكافأة استقالة نص شهر لحد 5 سنين وشهر بعدها بنسبة 50٪ وبعد سنتين، وخصم إخطار الاستقالة الناقص
  const policy = normalizeEndPolicy({divisor: 26, leaveCap: 15, noticeDays: 60, resignNoticeDays: 30, resignDeduct: true, payDays: 0, note: 'بتتصرف مع مرتب آخر الشهر',
    rules: {resignation: {rateFirst: 0.5, threshold: 5, rateAfter: 1, minYears: 2, percent: 50, notice: false}}});
  const q = endOfService({start: '2018-01-01', end: '2025-12-31', wage: 7800, reason: 'resignation', noticeDays: 10, leaveDays: 20, unpaidDays: 0, extras: 0, deductions: 0}, policy);
  const qb = Object.fromEntries(q.lines.map(l => [l.key, l.amount]));
  assert.equal(q.daily, 300); assert.equal(qb.leave, 15 * 300);
  assert.ok(Math.abs(qb.gratuity - 7800 * (5 * 0.5 + 3 * 1) * 0.5) < 1); // 8 سنين
  assert.equal(qb.resign_notice, -20 * 300); assert.equal(qb.notice, undefined);
  assert.ok(q.warnings.some(w => w.ar === 'بتتصرف مع مرتب آخر الشهر') && !q.warnings.some(w => w.ar.includes('يوم عمل')));
  const early = endOfService({start: '2025-01-01', end: '2025-12-31', wage: 7800, reason: 'resignation', noticeDays: 30, leaveDays: 0, unpaidDays: 0, extras: 0, deductions: 0}, policy);
  assert.ok(!early.lines.some(l => l.key === 'gratuity') && early.warnings.some(w => w.ar.includes('بعد 2 سنين')));
  const noLeave = endOfService({start: '2025-01-01', end: '2025-12-31', wage: 3000, reason: 'employer_notice', noticeDays: 60, leaveDays: 9, unpaidDays: 0, extras: 0, deductions: 0}, normalizeEndPolicy({leavePayout: false, noticeDays: 60}));
  assert.ok(!noLeave.lines.some(l => l.key === 'leave' || l.key === 'notice'));
  // القيم الغلط بتتظبط
  const fixedUp = normalizeEndPolicy({divisor: 0, leaveCap: -4, rules: {unjustified: {percent: 400}}});
  assert.equal(fixedUp.divisor, 1); assert.equal(fixedUp.leaveCap, 0); assert.equal(fixedUp.rules.unjustified.percent, 100); assert.equal(fixedUp.rules.unjustified.rateFirst, 2);
});

test('help content per role', () => {
  assert.ok(helpFor('employee').length >= 8);
  assert.ok(!helpFor('employee').some(x => /رابط الموظفين|صلاحيات|تصدير/.test(x.q[0])), 'employees do not get admin answers');
  assert.ok(helpFor('owner').length > helpFor('hr').length);
  for (const x of HELP_ITEMS) { assert.ok(x.q[0] && x.q[1] && x.a[0] && x.a[1]); assert.ok(!/app\.hodoory\.com\/?[a-z]/.test(x.a[0])); }
});

test('safety register on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const safety = (u, t, action, body = {}) => as(u, `select public.hodoory_safety($1,$2,$3) r`, [t, action, body]);
  try {
    const t = randomUUID(), t2 = randomUUID(), b1 = randomUUID(), b2 = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2),($3,$2)`, [t, {name: 'Safe Co', plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}, t2]);
    await db.query(`insert into attend_private.branches(id,tenant_id,payload) values($1,$3,'{"name":"A"}'),($2,$3,'{"name":"B"}')`, [b1, b2, t]);
    const person = async (tenant, role, branch = null) => {
      const u = randomUUID(), e = randomUUID();
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, `${role}-${u.slice(0, 6)}@example.invalid`]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, tenant, {name: role + ' person', email: `${role}-${u.slice(0, 6)}@example.invalid`, active: true, role, branchId: branch, salary: 5000}]);
      await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id) values($1,$2,$3,$4,$5)`, [tenant, u, e, role, branch]);
      return {u, e};
    };
    const owner = await person(t, 'owner'), hr = await person(t, 'hr'), mgr = await person(t, 'manager', b1), emp = await person(t, 'employee', b1), other = await person(t2, 'owner');
    const when = new Date(Date.now() - 3600000).toISOString();
    const id = (await safety(mgr.u, t, 'save', {kind: 'injury', severity: 'high', occurredAt: when, description: 'Cut on hand at line 2', employeeId: emp.e, branchId: b2})).id;
    const row = await one(`select * from attend_private.safety_incidents where id=$1`, [id]);
    assert.equal(row.branch_id, b1, 'a manager always records in their own branch');
    assert.equal(Number((await one(`select count(*) n from attend_private.notices where tenant_id=$1 and title like 'إصابة عمل%'`, [t])).n), 2, 'owner and HR are told to notify insurance');
    await safety(owner.u, t, 'save', {kind: 'hazard', occurredAt: when, description: 'Wet floor near branch B door', branchId: b2});
    assert.equal((await safety(owner.u, t, 'list')).items.length, 2);
    assert.equal((await safety(mgr.u, t, 'list')).items.length, 1, 'manager sees own branch only');
    assert.equal((await safety(mgr.u, t, 'list')).canManage, false);
    await assert.rejects(safety(emp.u, t, 'list'), /FORBIDDEN/);
    await assert.rejects(safety(other.u, t, 'list'), /FORBIDDEN/);
    await assert.rejects(safety(mgr.u, t, 'close', {id}), /FORBIDDEN/);
    await assert.rejects(safety(owner.u, t, 'save', {kind: 'injury', occurredAt: new Date(Date.now() + 3 * 86400000).toISOString(), description: 'future'}), /INVALID_INPUT/);
    await assert.rejects(safety(owner.u, t, 'save', {kind: 'fire', occurredAt: when, description: 'xx yy'}), /INVALID_INPUT/);
    await safety(hr.u, t, 'save', {id, kind: 'injury', severity: 'high', occurredAt: when, description: 'Cut on hand at line 2', employeeId: emp.e, branchId: b1, insuranceReportedOn: '2026-12-22', lostDays: 3, correctiveAction: 'Gloves'});
    const listed = (await safety(owner.u, t, 'list')).items.find(x => x.id === id);
    assert.equal(listed.insuranceReportedOn, '2026-12-22'); assert.equal(listed.lostDays, 3);
    assert.equal((await safety(hr.u, t, 'close', {id})).status, 'closed');
    assert.equal((await safety(hr.u, t, 'reopen', {id})).status, 'open');
    assert.ok(Number((await one(`select count(*) n from attend_private.audit where tenant_id=$1 and event like 'safety.%'`, [t])).n) >= 4);
    assert.ok(Number((await one(`select rev from attend_private.tenant_revs where tenant_id=$1`, [t])).rev) > 0, 'change counter moves');
    await db.query(`alter table auth.users add column if not exists created_at timestamptz default now()`);
    const exp = await as(owner.u, `select public.hodoory_data_rights($1,'company_export','{}') r`, [t]);
    assert.equal(exp.tables.safety_incidents.length, 2, 'company export includes the register');
    assert.ok(!('tenant_id' in exp.tables.safety_incidents[0]));
  } finally { await db.close(); }
});
