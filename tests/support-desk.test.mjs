// Support desk: who may use it, unified inbox (visitor chats + company tickets), replies, notes,
// assignment, status, snippets, team management, pushes to agents, and support image access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('support desk on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const user = async email => { const u = randomUUID(); await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]); await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]); return {u, c: {sub: u, session_id: u, role: 'authenticated'}}; };
  const desk = (who, action, body = {}) => as(who.c, `select public.hodoory_desk($1,$2) r`, [action, body]);
  try {
    await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now();`);
    const owner = await user('owner@hodoory.example'), agent = await user('agent@hodoory.example'), stranger = await user('x@example.invalid'), later = await user('later@hodoory.example');
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner.u]);
    await assert.rejects(desk(agent, 'whoami'), /FORBIDDEN/, 'not an agent yet');
    await assert.rejects(desk(stranger, 'inbox'), /FORBIDDEN/);
    assert.equal((await desk(owner, 'whoami')).role, 'owner');

    // Team: owner adds an existing account; unknown email asks for an invite; customers cannot be agents.
    const team = await desk(owner, 'agent_add', {email: 'agent@hodoory.example', name: 'منى'});
    assert.equal(team.agents.length, 1);
    assert.equal((await desk(owner, 'agent_add', {email: 'new@hodoory.example', name: 'جديد'})).needInvite, true);
    assert.equal((await desk(agent, 'whoami')).role, 'agent');
    assert.equal((await desk(agent, 'whoami')).name, 'منى');
    await assert.rejects(desk(agent, 'team'), /FORBIDDEN/, 'agents cannot manage the team');
    await assert.rejects(desk(agent, 'agent_set', {id: owner.u, active: false}), /FORBIDDEN/);
    await desk(agent, 'agent_set', {id: agent.u, name: 'منى أحمد'});
    assert.equal((await desk(agent, 'whoami')).name, 'منى أحمد', 'agents can rename themselves');

    // A company with a ticket from its owner.
    const t = randomUUID(), cust = await user('boss@company.example'), e = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,$2)`, [t, {name: 'شركة النور', plan: 'premium', billingStatus: 'active', expiresAt: '2099-01-01T00:00:00Z'}]);
    await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: 'سامي', active: true}]);
    await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,'owner')`, [t, cust.u, e]);
    await assert.rejects(desk(owner, 'agent_add', {email: 'boss@company.example', name: 'x'}), /AGENT_IS_CUSTOMER/);
    const q = (await one(`insert into attend_private.tickets(tenant_id,creator_id,subject) values($1,$2,'الحضور مش بيسجل') returning id`, [t, cust.u])).id;
    await db.query(`insert into attend_private.messages(ticket_id,user_id,author,name,body) values($1,$2,'customer','سامي','الموظفين مش عارفين يسجلوا')`, [q, cust.u]);
    let row = await one(`select staff_unread,last_from from attend_private.tickets where id=$1`, [q]);
    assert.equal(row.staff_unread, 1); assert.equal(row.last_from, 'customer');
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1 and path=$2`, [agent.u, '/?ticket=' + q])).n), 1, 'agent is pushed');
    await db.query(`insert into attend_private.messages(ticket_id,user_id,author,name,body) values($1,$2,'customer','سامي','ممكن بسرعة؟')`, [q, cust.u]);
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1`, [agent.u])).n), 1, 'throttled');

    // A visitor chat too.
    await db.query(`select set_config('request.headers','{"cf-connecting-ip":"7.7.7.7"}',false)`);
    const chat = await as({role: 'anon'}, `select public.hodoory_chat_start($1) r`, [{name: 'أحمد', email: 'boss@company.example', body: 'عايز أضيف فرع'}]);
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1 and path=$2`, [agent.u, '/?chat=' + chat.id])).n), 1, 'agents get visitor chats too');

    // Inbox.
    const inbox = await desk(agent, 'inbox');
    assert.equal(inbox.items.length, 2);
    const ticketRow = inbox.items.find(i => i.kind === 't');
    assert.equal(ticketRow.title, 'شركة النور'); assert.equal(ticketRow.unread, 2); assert.ok(ticketRow.waitingSince);
    assert.equal(inbox.stats.open, 2); assert.equal(inbox.stats.waiting, 2);
    assert.ok(inbox.agents.some(a => a.name === 'منى أحمد'));

    // Thread: company context, marks read; the chat recognises a customer by email.
    const view = await desk(agent, 'thread', {kind: 't', id: q});
    assert.equal(view.company.name, 'شركة النور'); assert.equal(view.company.employees, 1); assert.equal(view.contact.role, 'owner');
    assert.equal(view.messages.length, 2);
    assert.equal((await one(`select staff_unread from attend_private.tickets where id=$1`, [q])).staff_unread, 0);
    const cview = await desk(agent, 'thread', {kind: 'c', id: chat.id});
    assert.equal(cview.customer.company, 'شركة النور', 'visitor recognised as an existing customer');

    // Reply, note, assign, status.
    await desk(agent, 'reply', {kind: 't', id: q, body: 'أهلًا سامي، بنراجعها حالًا'});
    row = await one(`select status,assigned_to,last_from from attend_private.tickets where id=$1`, [q]);
    assert.equal(row.status, 'active'); assert.equal(row.assigned_to, agent.u); assert.equal(row.last_from, 'support');
    assert.equal(Number((await one(`select count(*) n from attend_private.notices where user_id=$1 and title like 'رد الدعم%'`, [cust.u])).n), 1, 'customer is notified');
    await desk(agent, 'note', {kind: 't', id: q, body: 'العميل مهم، تابع بكرة'});
    const v2 = await desk(owner, 'thread', {kind: 't', id: q});
    assert.equal(v2.notes.length, 1); assert.equal(v2.notes[0].name, 'منى أحمد');
    assert.equal(v2.messages[2].name, 'منى أحمد', 'desk sees who replied');
    await desk(owner, 'assign', {kind: 'c', id: chat.id, to: agent.u});
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1 and title like 'محادثة اتحوّلت%'`, [agent.u])).n), 1);
    await assert.rejects(desk(owner, 'assign', {kind: 'c', id: chat.id, to: stranger.u}), /INVALID_INPUT/);
    await desk(agent, 'reply', {kind: 'c', id: chat.id, body: 'تمام، من الإعدادات ← الفروع', close: true});
    assert.equal((await one(`select status from attend_private.chat_threads where id=$1`, [chat.id])).status, 'closed');
    await desk(agent, 'status', {kind: 't', id: q, open: false});
    assert.equal((await one(`select status from attend_private.tickets where id=$1`, [q])).status, 'resolved');
    const after = await desk(agent, 'inbox');
    assert.equal(after.stats.open, 0);
    assert.equal(after.stats.firstResponseMin !== null, true);

    // Snippets.
    const sn = await desk(agent, 'snippets');
    assert.ok(sn.snippets.length >= 6);
    const added = await desk(agent, 'snippet_save', {title: 'تجربة', body: 'نص {name}'});
    const id = added.snippets.find(s => s.title === 'تجربة').id;
    const removed = await desk(agent, 'snippet_remove', {id});
    assert.ok(!removed.snippets.some(s => s.id === id));

    // Disabling an agent unassigns their conversations and blocks the desk.
    await desk(owner, 'agent_set', {id: agent.u, active: false});
    await assert.rejects(desk(agent, 'inbox'), /FORBIDDEN/);
    assert.equal((await one(`select assigned_to from attend_private.tickets where id=$1`, [q])).assigned_to, null);

    // Service add (after an invite).
    await as({role: 'service_role'}, `select public.hodoory_desk_service('add_agent',$1) r`, [{user: later.u, name: 'كريم', by: owner.u}]);
    assert.equal((await desk(later, 'whoami')).name, 'كريم');
    for (const r of ['anon', 'authenticated']) assert.equal((await one(`select has_function_privilege($1,'public.hodoory_desk_service(text,jsonb)','execute') ok`, [r])).ok, false);

    // Support image attachments are readable from the desk.
    const mediaId = randomUUID(), path = `${t}/support/x.jpg`;
    await db.query(`insert into attend_private.media(id,tenant_id,user_id,object_path,kind) values($1,$2,$3,$4,'support')`, [mediaId, t, cust.u, path]);
    await db.query(`insert into attend_private.messages(ticket_id,user_id,author,name,body,attachment_id) values($1,$2,'customer','سامي','صورة',$3)`, [q, cust.u, mediaId]);
    assert.equal(await as(later.c, `select public.hodoory_media_can_read('attend-support',$1) r`, [path]), true);
    assert.equal(await as(stranger.c, `select public.hodoory_media_can_read('attend-support',$1) r`, [path]), false);
  } finally {
    await db.close();
  }
});
