// «اسأل حضوري» بيتعلّم من الناس: الأسئلة اللي مااتفهمتش، و«تقصد إيه»، والتصحيحات، و«غير مفيد» بتتسجّل من غير أسامي ولا أرقام،
// للمالك والـ HR بس، بحد للمحاولات، ولصاحب المنصة بس في لوحة الدعم.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {maskQuestion} from '../lib/ask-learn.ts';
import {reviewSeed} from '../lib/review.ts';

test('the browser masks names, branches, numbers and contacts before anything leaves it', () => {
  const s = reviewSeed();
  const m = maskQuestion('ليه سارة علي اتخصم منها 250 جنيه في فرع القاهرة؟ ابعت لـ boss@x.com او 01012345678 وعمر', s);
  assert.ok(!/سارة|ساره|علي|عمر|القاهرة|القاهره|250|0101|boss/.test(m), m);
  assert.match(m, /«اسم»/); assert.match(m, /«فرع»/); assert.match(m, /#/);
  assert.equal(maskQuestion('هندفع كام اخر الشهر', s), 'هندفع كام اخر الشهر');
});

test('ask learning log on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: user, session_id: user, role: 'authenticated'})]);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const learn = (u, t, p) => as(u, `select public.hodoory_ask_learn($1,$2) r`, [t, p]);
  const company = async (name, extra = {}) => {
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name, plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z', ...extra}]);
    const person = async (role, pname) => {
      const u = randomUUID(), e = randomUUID(), email = `${role}-${u.slice(0, 8)}@example.invalid`;
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]);
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: pname, email, active: true, role}]);
      await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,$4)`, [t, u, e, role]);
      return u;
    };
    return {t, owner: await person('owner', 'محمود سامي'), hr: await person('hr', 'منى فؤاد'), emp: await person('employee', 'كريم عادل')};
  };
  try {
    const a = await company('شركة النور'), qa = await company('QA Live 1', {qa: true});
    // المالك والـ HR بيسجّلوا، والموظف لأ
    assert.equal(await learn(a.owner, a.t, {event: 'miss', question: 'ليه كريم عادل بيتأخر 3 مرات', understood: 'مافهمتش'}), true);
    assert.equal(await learn(a.hr, a.t, {event: 'pick', question: 'مين ملطوع في البيت', picked: 'مين لسه ماسجلش حضور'}), true);
    await assert.rejects(learn(a.emp, a.t, {event: 'miss', question: 'سؤال'}), /FORBIDDEN/);
    await assert.rejects(learn(a.owner, a.t, {event: 'hack', question: 'سؤال'}), /INVALID_EVENT/);
    // السيرفر بيشيل الأسامي والأرقام تاني حتى لو الواجهة نسيت
    const row = await one(`select question,understood from attend_private.ask_learn where event='miss'`);
    assert.equal(row.question, 'ليه «اسم» بيتأخر # مرات');
    // شركات QA مابتتسجلش
    assert.equal(await learn(qa.owner, qa.t, {event: 'miss', question: 'سؤال تجربة'}), false);
    // حد 40 كل 10 دقايق للحساب
    for (let i = 0; i < 45; i++) await learn(a.hr, a.t, {event: 'down', question: 'سؤال رقم ' + i});
    assert.equal(Number((await one(`select count(*) n from attend_private.ask_learn where actor=$1`, [a.hr])).n), 40);

    // لوحة الدعم: صاحب المنصة بس
    const owner = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'p@hodoory.example',now())`, [owner]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [owner]);
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner]);
    const list = await as(owner, `select public.hodoory_ask_learning('list','{}') r`);
    assert.ok(list.items.length >= 2); assert.ok(list.open >= 2);
    const pick = list.items.find(i => i.question === 'مين ملطوع في البيت');
    assert.equal(pick.picked, 'مين لسه ماسجلش حضور'); assert.equal(pick.events.pick, 1); assert.equal(pick.companies, 1);
    await as(owner, `select public.hodoory_ask_learning('review',$1) r`, [{question: 'مين ملطوع في البيت'}]);
    assert.equal((await as(owner, `select public.hodoory_ask_learning('list','{}') r`)).items.find(i => i.question === 'مين ملطوع في البيت').open, false);
    await assert.rejects(as(a.owner, `select public.hodoory_ask_learning('list','{}') r`), /FORBIDDEN/);
  } finally { await db.close(); }
});
