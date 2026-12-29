// hodoory.com/admin: first-time visitors who found the tour closed because of other people on the same IP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {tourHandler} from '../supabase/functions/_shared/tour-handler.ts';
import {recordTourVisit} from '../supabase/functions/_shared/tour-analytics.ts';
test('shared-network report counts only people who never had a turn', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const worker = async (a, b) => (await db.query('select attend_private.worker($1,$2) r', [a, b])).rows[0].r;
  try {
    if (!(await db.query(`select 1 from vault.decrypted_secrets where name='hodoory_tour_pepper'`)).rows.length) await db.query(`select vault.create_secret('test-pepper','hodoory_tour_pepper')`);
    let jobs = [], ip = '41.32.10.5';
    const handler = tourHandler({worker, ip: () => ip, cors: () => ({}), response: (_r, b, status = 200) => Response.json(b, {status}),
      observe: (_r, i, o, vid) => jobs.push(recordTourVisit(worker, i, o, 'EG', async () => { throw Error('offline') }, vid))});
    const press = async vid => { const r = await handler(new Request('https://x.test', {method: 'POST', body: JSON.stringify({action: 'start', vid})})); await Promise.all(jobs); jobs = []; return r.status; };
    assert.equal(await press('visitor-aaa1'), 200); assert.equal(await press('visitor-bbb2'), 200);
    assert.equal(await press('visitor-ccc3'), 409); assert.equal(await press('visitor-ccc3'), 409);
    assert.equal(await press('visitor-aaa1'), 409); assert.equal(await press('<bad>'), 409);
    const owner = randomUUID(), other = randomUUID();
    for (const u of [owner, other]) { await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [u, u + '@x.invalid']); await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]); }
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner]);
    await db.query(`insert into attend_private.an_sessions(id,vid,site,channel,city,country,utm) values($1,'visitor-ccc3','app','facebook_ads','Cairo','EG','{"campaign":"launch"}')`, [randomUUID()]);
    const read = async u => { await db.query(`select set_config('request.jwt.claims',$1,false)`, [JSON.stringify({sub: u, session_id: u, role: 'authenticated'})]); return (await db.query(`select public.hodoory_an_tour(current_date-1,current_date+1) r`)).rows[0].r; };
    await assert.rejects(read(other), /FORBIDDEN/);
    const r = await read(owner);
    assert.deepEqual([r.opened, r.blockedNew, r.blockedRepeat, r.blockedUnknown, r.networks, r.fromAds, r.paid], [2, 1, 1, 1, 1, 1, 0]);
    assert.deepEqual([r.rows[0].ip, r.rows[0].presses, r.rows[0].others, r.rows[0].campaign], [ip, 2, 2, 'launch']);
  } finally { await db.close(); }
});
