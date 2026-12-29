import test from 'node:test';
import assert from 'node:assert/strict';
import {rebuild} from '../scripts/db-rebuild.mjs';
test('an IP gets two 10-minute tours and no third, even after they end', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const call = async (a, b) => (await db.query('select attend_private.worker($1,$2) r', [a, b])).rows[0].r;
  try {
    if (!(await db.query(`select 1 from vault.decrypted_secrets where name='hodoory_tour_pepper'`)).rows.length) await db.query(`select vault.create_secret('test-pepper','hodoory_tour_pepper')`);
    const ip = '203.0.113.79', a = await call('tour.start', {ip}), b = await call('tour.start', {ip});
    assert.equal(a.remainingSeconds, 600); assert.notEqual(a.token, b.token);
    for (const t of [a, b]) assert.ok((await call('tour.check', {ip, token: t.token})).remainingSeconds <= 600);
    await assert.rejects(call('tour.start', {ip}), /TOUR_ALREADY_USED/);
    await db.query(`update attend_private.tour_claims set expires_at=now()-interval '1 day'`);
    await assert.rejects(call('tour.start', {ip}), /TOUR_ALREADY_USED/);
    await assert.rejects(call('tour.check', {ip, token: a.token}), /TOUR_EXPIRED/);
    assert.equal((await call('tour.start', {ip: '203.0.113.80'})).remainingSeconds, 600);
  } finally { await db.close(); }
});
