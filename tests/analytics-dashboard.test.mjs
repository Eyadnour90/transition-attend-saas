// Analytics dashboard (hodoory.com/admin): access gate, IP location, website → app → signup → payment linking,
// leads with notes, business numbers, and that no secret (token hash) leaves the database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('analytics dashboard reads on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const service = {role: 'service_role'};
  try {
    const owner = randomUUID(), stranger = randomUUID();
    for (const [id, mail] of [[owner, 'owner@example.invalid'], [stranger, 'x@example.invalid']]) {
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [id, mail]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]);
    }
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner]);
    const O = {sub: owner, session_id: owner, role: 'authenticated'}, X = {sub: stranger, session_id: stranger, role: 'authenticated'};

    // IP location from geo_ip.
    await db.query(`insert into attend_private.geo_ip values('41.32.0.0','41.32.255.255','EG','Cairo','Nasr City'),('8.8.8.0','8.8.8.255','US',null,null)`);
    assert.deepEqual((await one(`select attend_private.geo_lookup('41.32.10.5') g`)).g, {country: 'EG', region: 'Cairo', city: 'Nasr City'});
    assert.deepEqual((await one(`select attend_private.geo_lookup('41.33.0.1') g`)).g, {}, 'outside any range');

    // A visitor from a Facebook ad on the website, then the app, then signup and payment.
    const vid = 'vweb12345678', web = randomUUID(), app = randomUUID();
    const track = p => as(service, `select public.hodoory_track_service($1) r`, [p]);
    await track({sid: web, vid, site: 'web', isNew: true, landing: '/?utm_source=facebook', utm: {source: 'facebook', campaign: 'launch', content: 'post1'}, click: {type: 'fbclid', id: 'x'},
      ip: '41.32.10.5', device: 'mobile', os: 'Android', browser: 'Facebook', ev: [{t: 'page', p: '/'}, {t: 'click', n: 'visit_system_hero', p: '/'}, {t: 'chat_open', p: '/'}], dur: 50, scroll: 80});
    const s1 = await one(`select country,region,city from attend_private.an_sessions where id=$1`, [web]);
    assert.deepEqual(s1, {country: 'EG', region: 'Cairo', city: 'Nasr City'});
    const token = 'enrollment-secret-token';
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await track({sid: app, vid, site: 'app', ip: '41.32.10.5', device: 'mobile', ev: [{t: 'page', p: '/'}, {t: 'view', n: 'register'}, {t: 'signup_start', n: 'premium', m: {eh: tokenHash.slice(0, 16)}}]});

    const sg = randomUUID();
    await db.query(`insert into attend_private.signups(id,email,pw_hash,profile,terms_language,token_hash) values($1,'Lead@Example.invalid','x',$2,'ar',$3)`,
      [sg, {name: 'منى', company: 'شركة الأمل', phone: '01001234567', city: 'القاهرة', plan: 'premium'}, tokenHash]);
    let lead = await one(`select * from attend_private.an_leads where id=$1`, [sg]);
    assert.equal(lead.email, 'lead@example.invalid'); assert.equal(lead.eh, tokenHash.slice(0, 16)); assert.equal(lead.status, 'pending');
    const att = randomUUID();
    await db.query(`insert into attend_private.billing_attempts(id,signup_id,plan,purpose,amount_minor,integration_id,state) values($1,$2,'premium','setup',100,1,'pending')`, [att, sg]);
    await db.query(`update attend_private.billing_attempts set state='failed' where id=$1`, [att]);
    assert.equal((await one(`select status,attempts from attend_private.an_leads where id=$1`, [sg])).status, 'failed');

    // Leads list with source, then a note.
    let leads = await as(O, `select public.hodoory_an_leads() r`);
    assert.equal(leads.length, 1);
    assert.equal(leads[0].company, 'شركة الأمل'); assert.equal(leads[0].status, 'failed'); assert.equal(leads[0].from.source, 'facebook_ads'); assert.equal(leads[0].from.campaign, 'launch');
    await as(O, `select public.hodoory_an_lead_note($1,true,'اتصلت بيها') r`, ['lead@example.invalid']);
    leads = await as(O, `select public.hodoory_an_leads() r`);
    assert.equal(leads[0].contacted, true); assert.equal(leads[0].note, 'اتصلت بيها');

    // Paid: the lead leaves the list and the campaign shows a payment.
    const att2 = randomUUID();
    await db.query(`insert into attend_private.billing_attempts(id,signup_id,plan,purpose,amount_minor,integration_id,state) values($1,$2,'premium','setup',100,1,'pending')`, [att2, sg]);
    await db.query(`update attend_private.billing_attempts set state='confirmed',applied_at=now() where id=$1`, [att2]);
    await db.query(`update attend_private.signups set paid_at=now() where id=$1`, [sg]);
    assert.equal((await one(`select status from attend_private.an_leads where id=$1`, [sg])).status, 'paid');
    assert.equal((await as(O, `select public.hodoory_an_leads() r`)).length, 0, 'paid leads are not leads');

    const today = (await one(`select (now() at time zone 'Africa/Cairo')::date::text d`)).d;
    const w = await as(O, `select public.hodoory_an_traffic('web',$1::date,$1::date) r`, [today]);
    assert.equal(w.kpi.visitors, 1); assert.equal(w.funnel.tried, 1); assert.equal(w.funnel.signups, 1); assert.equal(w.funnel.paid, 1);
    assert.equal(w.campaigns[0].source, 'facebook'); assert.equal(w.campaigns[0].campaign, 'launch'); assert.equal(w.campaigns[0].paid, 1);
    assert.equal(w.cities[0].k, 'Nasr City');
    const a = await as(O, `select public.hodoory_an_traffic('app',$1::date,$1::date) r`, [today]);
    assert.equal(a.funnel.tried, 1, 'opened the signup form');

    const v = await as(O, `select public.hodoory_an_visits('app',$1::date,$1::date,'',50,0) r`, [today]);
    assert.equal(v.total, 1); assert.equal(v.rows[0].signup, true); assert.equal(v.rows[0].paid, true); assert.equal(v.rows[0].city, 'Nasr City');
    assert.equal((await as(O, `select public.hodoory_an_visits('web',$1::date,$1::date,'41.32',50,0) r`, [today])).total, 1, 'search by IP');
    assert.equal((await as(O, `select public.hodoory_an_visits('web',$1::date,$1::date,'nothing',50,0) r`, [today])).total, 0);

    const ses = await as(O, `select public.hodoory_an_session($1) r`, [app]);
    assert.equal(ses.events.length, 3); assert.equal(ses.others.length, 1); assert.equal(ses.lead.company, 'شركة الأمل');
    assert.ok(!JSON.stringify(ses).includes(tokenHash.slice(0, 16)), 'the token hash prefix never leaves the database');

    const sys = await as(O, `select public.hodoory_an_system($1::date,$1::date) r`, [today]);
    assert.equal(Number(sys.revenue.period), 1); assert.equal(Number(sys.daily.at(-1).revenue), 1); assert.equal(sys.daily.length, 1); assert.equal(sys.signups.started, 1); assert.equal(sys.signups.paid, 1);
    assert.equal((await as(O, `select public.hodoory_an_whoami() r`)).ok, true);

    // Access.
    assert.equal((await as(X, `select public.hodoory_an_whoami() r`)).ok, false);
    for (const sql of [`select public.hodoory_an_traffic('web',current_date,current_date) r`, `select public.hodoory_an_visits('web',current_date,current_date) r`,
      `select public.hodoory_an_system(current_date,current_date) r`, `select public.hodoory_an_leads() r`, `select public.hodoory_an_session('${app}') r`,
      `select public.hodoory_an_lead_note('lead@example.invalid',true,'') r`]) await assert.rejects(as(X, sql), /FORBIDDEN/, sql);
    for (const fn of ['public.hodoory_an_traffic(text,date,date)', 'public.hodoory_an_leads()', 'public.hodoory_an_system(date,date)'])
      assert.equal((await one(`select has_function_privilege('anon',$1,'execute') ok`, [fn])).ok, false, fn);
    await db.query(`insert into attend_private.analytics_viewers(user_id) values($1)`, [stranger]);
    assert.equal((await as(X, `select public.hodoory_an_whoami() r`)).ok, true, 'listed viewers may read');
    await assert.rejects(as(O, `select public.hodoory_an_traffic('web',current_date,current_date-1) r`), /INVALID_RANGE/);

    // Cleanup keeps 30 days.
    await db.query(`insert into attend_private.an_leads(id,email,last_at,created_at) values($1,'old@example.invalid',now()-interval '31 days',now()-interval '31 days')`, [randomUUID()]);
    const c = await as(service, `select attend_private.leads_cleanup() r`);
    assert.equal(c.deleted, 1);
  } finally { await db.close(); }
});
