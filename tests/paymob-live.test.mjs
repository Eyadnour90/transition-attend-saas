// Paymob LIVE switch (2026-12-29): live turns on only through the vault secret hodoory_paymob_live_v1.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('live vault secret switches billing to live, invalid live secret fails closed, removing it returns to test', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const q = async sql => (await db.query(sql)).rows[0];
  const put = v => db.query('insert into vault.decrypted_secrets(name,decrypted_secret) values($1,$2)', ['hodoory_paymob_live_v1', JSON.stringify(v)]);
  try {
    await db.query('insert into vault.decrypted_secrets(name,decrypted_secret) values($1,$2)', ['hodoory_paymob_test_v1', JSON.stringify({mode: 'test', integrationId: '12345', publicKey: 'egy_pk_test_x', secretKey: 'egy_sk_test_x', hmac: 'h'.repeat(32)})]);
    assert.equal((await q('select attend_private.paymob_mode() m')).m, 'test');
    assert.equal((await q('select attend_private.paymob_config() c')).c.mode, 'test');
    await put({mode: 'live', integrationId: '777', publicKey: 'egy_pk_test_wrong', secretKey: 'egy_sk_live_x', hmac: 'h'.repeat(32)});
    assert.equal((await q('select attend_private.paymob_mode() m')).m, 'live');
    await assert.rejects(db.query('select attend_private.paymob_config()'), /BILLING_NOT_CONFIGURED/);
    await db.query("update vault.decrypted_secrets set decrypted_secret=$1 where name='hodoory_paymob_live_v1'", [JSON.stringify({mode: 'live', integrationId: '777', publicKey: 'egy_pk_live_x', secretKey: 'egy_sk_live_x', hmac: 'h'.repeat(32)})]);
    const c = (await q('select attend_private.paymob_config() c')).c;
    assert.equal(c.mode, 'live'); assert.equal(c.integrationId, '777');
    for (const fn of ['attend_private.payment_status(text)', 'attend_private.billing_service(text,jsonb)', 'attend_private.checkout_prepare(uuid,text,text)', 'public.hodoory_enrollment_service(text,jsonb)', 'attend_private.enrollment_checkout(uuid,text,text)']) {
      const d = (await q(`select pg_get_functiondef('${fn}'::regprocedure) d`)).d;
      assert.ok(!d.includes("'mode','test'"), fn); assert.ok(d.includes('paymob_mode()'), fn);
    }
    // Regression: in live mode 'bind' must accept a live checkout link and refuse a test one (the first live signups failed here).
    const profile = {name: 'Live QA', company: 'Live QA Co', address: 'Fictional street 1', city: 'Cairo', postalCode: '11511', phone: '01000000000', country: 'EG', plan: 'standard', paymentMethod: 'card', consent: true};
    const prepared = (await db.query("select public.hodoory_enrollment_service('prepare',$1) r", [{email: 'live-qa@example.invalid', pwHash: '$2a$10$' + 'a'.repeat(53), profile, termsLanguage: 'ar', tokenHash: 'a'.repeat(64), ipHash: 'b'.repeat(64)}])).rows[0].r;
    assert.equal(prepared.mode, 'live');
    const bind = key => db.query("select attend_private.billing_service('bind',$1) r", [{id: prepared.id, orderId: '9001', intentionId: 'pi_live', url: `https://accept.paymob.com/unifiedcheckout/?publicKey=${key}&clientSecret=s`}]);
    await assert.rejects(bind('egy_pk_test_x'), /INVALID_PROVIDER_RESPONSE/);
    assert.equal((await bind('egy_pk_live_x')).rows[0].r.ok, true);
    await db.query("delete from vault.decrypted_secrets where name='hodoory_paymob_live_v1'");
    assert.equal((await q('select attend_private.paymob_mode() m')).m, 'test');
  } finally { await db.close(); }
});
