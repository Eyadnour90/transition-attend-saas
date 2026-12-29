// Growth: own visitor analytics (service-role only, channel detection, limits) and the visitor support
// chat (anon start/send/poll with a secret, rate limits, platform inbox and replies, push to staff).
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('visitor analytics and visitor chat on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const headers = async ip => db.query(`select set_config('request.headers', $1, false)`, [ip ? JSON.stringify({'cf-connecting-ip': ip}) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const service = {role: 'service_role'};
  const anon = {role: 'anon'};
  try {
    // --- analytics
    const track = p => as(service, `select public.hodoory_track_service($1) r`, [p]);
    for (const r of ['anon', 'authenticated']) assert.equal((await one(`select has_function_privilege($1,'public.hodoory_track_service(jsonb)','execute') ok`, [r])).ok, false, r + ' cannot write analytics');
    const sid = randomUUID();
    const first = await track({sid, vid: 'vabc12345678', site: 'app', isNew: true, ref: '', refHost: '', landing: '/?utm_source=facebook', utm: {source: 'facebook', campaign: 'launch'}, click: {type: 'fbclid', id: 'x'},
      ip: '1.2.3.4', cc: 'EG', device: 'mobile', os: 'Android', browser: 'Facebook', ev: [{t: 'page', p: '/'}, {t: 'click', n: 'register', p: '/', m: {x: 'ابدأ'}}, {t: 'BAD!', p: '/'}], dur: 12, scroll: 40});
    assert.equal(first.ok, true);
    assert.equal(first.added, 2, 'bad event names are dropped');
    let s = await one(`select * from attend_private.an_sessions where id=$1`, [sid]);
    assert.equal(s.channel, 'facebook_ads');
    assert.equal(s.pages, 1);
    assert.equal(s.dur, 12);
    await track({sid, vid: 'vabc12345678', ev: [{t: 'page', p: '/login'}], dur: 30, scroll: 20});
    s = await one(`select * from attend_private.an_sessions where id=$1`, [sid]);
    assert.equal(s.pages, 2); assert.equal(s.dur, 30); assert.equal(s.scroll, 40);
    const hijack = await track({sid, vid: 'vother1234567', ev: [{t: 'page', p: '/x'}]});
    assert.equal(hijack.ok, false, 'a session belongs to one visitor');
    const channel = async (src, clk, host, browser, isNew) => (await one(`select attend_private.an_channel($1,$2,$3,$4,$5) c`, [src, clk, host, browser, isNew])).c;
    assert.equal(await channel('', null, 'www.google.com', 'Chrome', true), 'google_search');
    assert.equal(await channel('', null, '', 'Instagram', true), 'instagram_link');
    assert.equal(await channel('', null, '', 'Chrome', false), 'returning');
    assert.equal(await channel('', null, '', 'Chrome', true), 'link');
    assert.equal(await channel('', 'ttclid', '', 'TikTok', true), 'tiktok_ads');
    assert.equal(await channel('newsletter', null, '', 'Chrome', true), 'campaign');
    for (let i = 0; i < 1000; i++) await track({sid: randomUUID(), vid: 'vflood1234567', ip: '9.9.9.9', ev: []});
    const blocked = await track({sid: randomUUID(), vid: 'vflood1234567', ip: '9.9.9.9', ev: []});
    assert.equal(blocked.ok, false, '1000 sessions an hour per IP (mobile networks share one address)');

    // Platform owner summary.
    const owner = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.invalid',now())`, [owner]);
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner]);
    const ownerClaims = {sub: owner, session_id: owner, role: 'authenticated'};
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [owner]);
    const sum = await as(ownerClaims, `select public.hodoory_an_summary(7) r`);
    assert.ok(sum.sessions >= 60);
    assert.equal(sum.channels.facebook_ads, 1);
    const stranger = randomUUID();
    await assert.rejects(as({sub: stranger, session_id: stranger, role: 'authenticated'}, `select public.hodoory_an_summary(7) r`), /FORBIDDEN/);

    // --- visitor chat
    await headers('5.5.5.5');
    const start = p => as(anon, `select public.hodoory_chat_start($1) r`, [p]);
    await assert.rejects(start({name: 'A', email: 'a@b.co', body: 'hello'}), /NAME_REQUIRED/);
    await assert.rejects(start({name: 'Ahmed', body: 'hello'}), /CONTACT_REQUIRED/);
    await assert.rejects(start({name: 'Ahmed', email: 'nope', body: 'hello'}), /INVALID_EMAIL/);
    const c = await start({name: 'Ahmed', email: 'ahmed@example.invalid', phone: '+20 100 000 0000', body: 'عايز أعرف الأسعار', lang: 'ar', vid: 'vabc12345678', page: '/'});
    assert.ok(c.id && c.token);
    assert.equal(c.chat.messages.length, 2, 'visitor message + automatic welcome');
    assert.equal(c.chat.messages[1].from, 'bot');
    const th = await one(`select * from attend_private.chat_threads where id=$1`, [c.id]);
    assert.notEqual(th.token_hash, c.token, 'only the hash is stored');
    assert.equal(th.phone, '+201000000000');
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1`, [owner])).n), 1, 'platform owner gets a push');

    await assert.rejects(as(anon, `select public.hodoory_chat_poll($1,$2,0) r`, [c.id, 'wrong']), /NOT_FOUND/);
    await as(anon, `select public.hodoory_chat_send($1,$2,$3) r`, [c.id, c.token, 'وكمان التجربة']);
    assert.equal(Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1`, [owner])).n), 1, 'no second push within 2 minutes');

    // Platform inbox and reply.
    await assert.rejects(as({sub: stranger, session_id: stranger, role: 'authenticated'}, `select public.hodoory_visitor_chats('inbox') r`), /FORBIDDEN/);
    const inbox = await as(ownerClaims, `select public.hodoory_visitor_chats('inbox') r`);
    assert.equal(inbox.threads.length, 1);
    assert.equal(inbox.threads[0].unread, 2);
    assert.equal(inbox.threads[0].last, 'وكمان التجربة');
    const view = await as(ownerClaims, `select public.hodoory_visitor_chats('thread',$1) r`, [{id: c.id}]);
    assert.equal(view.thread.email, 'ahmed@example.invalid');
    assert.equal(view.thread.visit.channel, 'facebook_ads', 'chat is linked to the visit');
    await as(ownerClaims, `select public.hodoory_visitor_chats('reply',$1) r`, [{id: c.id, body: 'أهلًا أحمد، الأسعار في الصفحة الرئيسية'}]);
    const after = await as(anon, `select public.hodoory_chat_poll($1,$2,$3) r`, [c.id, c.token, c.chat.messages[1].id]);
    assert.deepEqual(after.messages.map(m => m.from), ['visitor', 'staff']);
    assert.equal(after.messages[1].author, 'فريق حضوري');
    await as(ownerClaims, `select public.hodoory_visitor_chats('close',$1) r`, [{id: c.id}]);
    assert.equal((await as(anon, `select public.hodoory_chat_poll($1,$2,0) r`, [c.id, c.token])).status, 'closed');
    await as(anon, `select public.hodoory_chat_send($1,$2,'تاني') r`, [c.id, c.token]);
    assert.equal((await one(`select status from attend_private.chat_threads where id=$1`, [c.id])).status, 'open', 'a visitor message reopens');

    // Limits: 20 new chats an hour per IP.
    for (let i = 0; i < 19; i++) await start({name: 'Spam ' + i, phone: '010000000' + (10 + i), body: 'hi there'});
    await assert.rejects(start({name: 'Spam 9', phone: '01000000009', body: 'hi there'}), /RATE_LIMITED/);
    await headers(null);

    // Retention.
    await db.query(`update attend_private.an_sessions set last_at=now()-interval '91 days' where id=$1`, [sid]);
    await db.query(`update attend_private.chat_threads set last_at=now()-interval '13 months' where id=$1`, [c.id]);
    const gone = (await one(`select attend_private.growth_cleanup() r`)).r;
    assert.equal(gone.sessions, 1); assert.equal(gone.chats, 1);
    assert.equal(Number((await one(`select count(*) n from attend_private.chat_msgs where thread_id=$1`, [c.id])).n), 0);
  } finally {
    await db.close();
  }
});
