// Change counter behind hodoory_sync: one bump per transaction per company, no bump for
// excluded noise tables, and the RPC answers "unchanged" only for the current counter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('company change counter and hodoory_sync', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const rev = async t => Number((await db.query('select rev from attend_private.tenant_revs where tenant_id=$1', [t])).rows[0]?.rev ?? 0);
  try {
    const t = (await db.query(`insert into attend_private.tenants(payload) values('{"name":"QA","plan":"standard","policy":{"timezone":"Africa/Cairo"}}') returning id`)).rows[0].id;
    assert.equal(await rev(t), 1, 'a new company starts at 1');

    await db.transaction(async tx => {
      await tx.query(`update attend_private.tenants set payload=payload||'{"name":"QA 2"}' where id=$1`, [t]);
      await tx.query(`insert into attend_private.audit(tenant_id,event) values($1,'qa')`, [t]);
      await tx.query(`update attend_private.tenants set payload=payload||'{"name":"QA 3"}' where id=$1`, [t]);
    });
    assert.equal(await rev(t), 2, 'several changes in one transaction count once');

    await db.query(`insert into attend_private.audit(tenant_id,event) values($1,'qa')`, [t]);
    assert.equal(await rev(t), 3);

    await db.query(`insert into attend_private.client_health(tenant_id) select $1 where false`, [t]).catch(() => {});
    assert.equal(await rev(t), 3, 'excluded tables do not bump the counter');

    const triggered = (await db.query(`select count(*)::int n from pg_trigger where tgname='zz_tenant_rev'`)).rows[0].n;
    assert.ok(triggered >= 50, 'company tables carry the counter trigger');

    // RPC: unauthenticated and non-member calls are refused; a platform owner gets the counter.
    await assert.rejects(db.query(`select public.hodoory_sync($1, null)`, [t]), /UNAUTHENTICATED/);
    const owner = '00000000-0000-4000-8000-000000000001';
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'owner@qa.invalid',now())`, [owner]);
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: owner, session_id: owner, role: 'authenticated'})]);
    await assert.rejects(db.query(`select public.hodoory_sync($1, null)`, [t]), /FORBIDDEN/);
    await db.query(`insert into attend_private.platform_staff(user_id,role) values($1,'platform_owner')`, [owner]);
    const first = (await db.query(`select public.hodoory_sync($1, null) r`, [t])).rows[0].r;
    assert.deepEqual(first, {rev: 3, unchanged: false});
    const same = (await db.query(`select public.hodoory_sync($1, 3) r`, [t])).rows[0].r;
    assert.deepEqual(same, {rev: 3, unchanged: true});
    await db.query(`select set_config('request.jwt.claims', '', false)`);
    await db.query(`insert into attend_private.audit(tenant_id,event) values($1,'qa')`, [t]);
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({sub: owner, session_id: owner, role: 'authenticated'})]);
    const moved = (await db.query(`select public.hodoory_sync($1, 3) r`, [t])).rows[0].r;
    assert.deepEqual(moved, {rev: 4, unchanged: false});
  } finally { await db.close(); }
});
