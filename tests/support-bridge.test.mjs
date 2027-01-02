// Automatic support replies: one token = one conversation, nothing personal, a person always wins, faults go to the fixer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {build} from '../scripts/build-support-knowledge.mjs';

test('support knowledge file is up to date and has no secrets', () => {
  const text = readFileSync(new URL('../support-assistant/knowledge.md', import.meta.url), 'utf8');
  assert.equal(text, build(), 'run: node --experimental-strip-types scripts/build-support-knowledge.mjs');
  for (const f of ['knowledge.md', 'rules.md', 'facts.md', 'talk.py']) assert(!/sk-ant|eyJhbGci|01\d{9}/.test(readFileSync(new URL('../support-assistant/' + f, import.meta.url), 'utf8')), f);
});

test('support conversations', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (q, a = []) => Object.values((await db.query(q, a)).rows[0] || {})[0];
  const bot = (a, b = {}) => one('select public.hodoory_support_bot($1,$2) r', [a, JSON.stringify(b)]);
  const claims = c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, q, a) => { await claims(c); try { return await one(q, a); } finally { await claims(null); } };
  const talk = (s, d, b = {}) => bot('talk', {request: s.request, token: s.token, do: d, ...b});
  const open = async () => { const l = await bot('claim'); assert.equal(l.length, 1); await bot('fired', {request: l[0].request, ok: true}); return l[0]; };
  try {
    const o = randomUUID(), cu = randomUUID(), st = randomUUID();
    for (const id of [o, cu, st]) { await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [id, id + '@example.invalid']); await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]); }
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [o]);
    const O = {sub: o, session_id: o, role: 'authenticated'}, X = {sub: cu, session_id: cu, role: 'authenticated'};
    const start = (name = 'منى أحمد', body = 'السيستم بيعمل إيه؟') => as(null, 'select public.hodoory_chat_start($1) r', [JSON.stringify({name, phone: '01000000000', body, lang: 'ar'})]);

    await start('قبل التشغيل');
    assert.equal(await one('select count(*)::int from attend_private.support_bot_sessions'), 0, 'off by default');
    await assert.rejects(as(X, 'select public.hodoory_support_auto(true) r'), /FORBIDDEN/);
    assert.equal((await as(O, 'select public.hodoory_support_auto(true) r')).on, true);
    for (const r of ['anon', 'authenticated']) assert.equal(await one(`select has_function_privilege('${r}','public.hodoory_support_bot(text,jsonb)','execute')`), false);

    // Visitor: start, answer, follow-up, and a wrong token gets nothing.
    await db.query('delete from attend_private.chat_msgs'); await db.query('delete from attend_private.chat_threads');
    const v = await start(), s = await open();
    assert.equal((await bot('talk', {request: s.request, token: 'x'.repeat(48), do: 'start'})).state, 'closed');
    const first = await talk(s, 'start');
    assert.equal(first.who, 'visitor'); assert.equal(first.name, 'منى'); assert.deepEqual(first.messages.map(m => m.from), ['customer']);
    assert(!JSON.stringify(first).includes('01000000000'), 'no phone');
    assert.equal((await talk(s, 'facts')).state, 'none');
    assert.equal((await talk(s, 'say', {body: 'أهلًا بيك'})).state, 'ok');
    const seen = await one('select public.hodoory_chat_poll($1,$2,0) r', [v.id, v.token]);
    assert.equal(seen.messages.at(-1).author, 'مساعد حضوري'); assert.equal(seen.messages.at(-1).from, 'staff');
    assert.equal((await talk(s, 'wait')).state, 'idle');
    await one('select public.hodoory_chat_send($1,$2,$3) r', [v.id, v.token, 'والسعر كام؟']);
    assert.equal((await bot('claim')).length, 0, 'the open session gets it');
    assert.deepEqual((await talk(s, 'wait')).messages, ['والسعر كام؟']);

    // Fault: goes to the fixer without the conversation, and the answer comes back to the customer.
    await assert.rejects(talk(s, 'fix', {summary: 'قصير'}), /INVALID_INPUT/);
    assert.equal((await talk(s, 'fix', {area: 'الطلبات', summary: 'زرار طلب جديد مش بيفتح النافذة على موبايل أندرويد'})).state, 'ok');
    assert.equal((await talk(s, 'fix', {area: 'الطلبات', summary: 'زرار طلب جديد مش بيفتح النافذة على موبايل أندرويد'})).state, 'already');
    const f = await open(); assert.equal(f.fix, true);
    const job = await talk(f, 'start');
    assert.equal(job.state, 'fix'); assert(!JSON.stringify(job).includes('منى'));
    await assert.rejects(talk(f, 'say', {body: 'x'}), /UNKNOWN_ACTION/);
    await talk(f, 'done', {result: 'fixed', answer: 'اتصلّحت، حدّث الصفحة.'});
    const back = await talk(s, 'wait'); assert.equal(back.state, 'message'); assert.equal(back.fixes[0].result, 'fixed');
    assert.equal((await talk(s, 'wait')).state, 'idle', 'told once');

    // A person answers: the assistant stops and stays quiet.
    await as(O, 'select public.hodoory_desk($1,$2) r', ['reply', JSON.stringify({kind: 'c', id: v.id, body: 'معاك الفريق'})]);
    assert.equal((await talk(s, 'say', {body: 'x'})).state, 'human');
    await one('select public.hodoory_chat_send($1,$2,$3) r', [v.id, v.token, 'تمام']);
    assert.equal((await bot('claim')).length, 0);

    // The website contact form stays for the owner.
    await start('حد تاني', 'كلموني\n(من فورم التواصل في الموقع)');
    assert.equal((await bot('claim')).length, 0);

    // Company ticket: technical facts only, and only inside that company.
    const t = randomUUID(), t2 = randomUUID(), b = randomUUID(), e = randomUUID(), e2 = randomUUID(), z = randomUUID();
    for (const [id, n] of [[t, 'شركة أ'], [t2, 'شركة ب']]) await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [id, JSON.stringify({name: n, plan: 'premium', expiresAt: '2099-01-01T00:00:00Z', billingStatus: 'active', setupDone: true})]);
    await db.query(`insert into attend_private.branches(id,tenant_id,payload) values($1,$2,'{"name":"فرع"}')`, [b, t]);
    for (const [id, tt, n] of [[e, t, 'هالة'], [e2, t, 'سامي'], [z, t2, 'سامي بتاع ب']]) await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [id, tt, JSON.stringify({name: n, email: 'secret@' + id + '.invalid', salary: 54321, branchId: b, active: true, role: 'employee'})]);
    await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,'hr')`, [t, cu, e]);
    const tk = await one(`insert into attend_private.tickets(tenant_id,creator_id,subject) values($1,$2,'الحضور') returning id`, [t, cu]);
    await db.query(`insert into attend_private.messages(ticket_id,user_id,author,name,body) values($1,$2,'customer','هالة','سامي مش عارف يسجّل')`, [tk, cu]);
    const k = await open(), ts = await talk(k, 'start');
    assert.equal(ts.who, 'hr'); assert.equal(ts.subject, 'الحضور');
    const facts = await talk(k, 'facts', {employee: 'سامي'});
    assert.equal(facts.employees.length, 1); assert.equal(facts.employees[0].hasAccount, false); assert.equal(facts.employees[0].hasBranch, true); assert.equal(facts.employees[0].branchHasLocation, false);
    assert(!/54321|secret@|شركة/.test(JSON.stringify(facts)), 'nothing personal');
    await db.query(`update attend_private.members set role='employee' where user_id=$1`, [cu]);
    const own = await talk(k, 'facts', {employee: 'سامي'}); assert(!own.employees && !('subscriptionEnds' in own), 'an employee sees only himself');
    await talk(k, 'say', {body: 'الفرع من غير موقع'});
    const mine = 'select public.hodoory_support_mine($1) r';
    assert.equal((await as(O, mine, [tk])).length, 1); assert.equal((await as(X, mine, [tk])).length, 0);
    assert.equal((await talk(k, 'escalate', {reason: 'عايز سعر خاص'})).state, 'ok');
    assert.equal(await one(`select count(*)::int from attend_private.ops_alerts where key=$1 and severity='critical'`, ['support:' + tk]), 1);
    assert.equal((await talk(k, 'end', {resolved: true})).state, 'closed');
    assert.equal(await one('select status from attend_private.tickets where id=$1', [tk]), 'resolved');

    // Nobody answers: three tries, then the owner is told.
    const w = await start('مستني');
    for (let i = 0; i < 3; i++) { const q = await open(); await db.query(`update attend_private.support_bot_sessions set state='closed' where id=$1`, [q.request]); await db.query(`update attend_private.chat_threads set last_at=now()-interval '2 minutes' where id=$1`, [w.id]); await db.query('select attend_private.support_bot_sweep()'); }
    assert.equal((await bot('claim')).length, 0);
    assert.equal(await one(`select count(*)::int from attend_private.ops_alerts where key=$1`, ['support:wait:' + w.id]), 1);
  } finally { await db.close?.(); }
});
