// Billing lifecycle on the database rebuilt from supabase/migrations (= production):
// signup without an account until payment, one-time sign-in, retry, 24h cleanup, receipts,
// upgrade, saved card + auto-renew, cancel/resume and special companies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

const CARD = 12345, MOTO = 54321, WALLET = 22222, APPLE = 33333;
const profile = {name: 'Billing QA', company: 'Billing QA Co', address: 'Fictional street 1', city: 'Cairo', postalCode: '11511', phone: '01000000000', country: 'EG', plan: 'standard', paymentMethod: 'card', consent: true};
const pwHash = '$2a$10$' + 'abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234'.slice(0, 53);
const sha = s => createHash('sha256').update(s).digest('hex');
let serial = 7000000;

test('billing lifecycle', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = async (user, sql, args = []) => {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [user ? JSON.stringify({sub: user, session_id: user, role: 'authenticated'}) : '']);
    try { return (await db.query(sql, args)).rows[0]?.r; } finally { await db.query(`select set_config('request.jwt.claims', '', false)`); }
  };
  const enroll = async (action, body) => (await one(`select public.hodoory_enrollment_service($1,$2) r`, [action, body])).r;
  const billing = async (action, body) => (await one(`select public.hodoory_billing_service($1,$2) r`, [action, body])).r;
  const owner = (user, t, action, body = {}) => as(user, `select public.hodoory_billing($1,$2,$3) r`, [t, action, body]);
  const prepare = (user, t, plan, purpose) => as(user, `select public.hodoory_checkout_prepare($1,$2,$3) r`, [t, plan, purpose]);
  const bind = async attempt => {
    const orderId = String(serial++);
    const auto = (await one('select auto from attend_private.billing_attempts where id=$1', [attempt.id])).auto;
    await billing('bind', {id: attempt.id, orderId, intentionId: 'qa', url: auto ? null : 'https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_fixture&clientSecret=x'});
    return orderId;
  };
  const callback = async (attempt, orderId, state = 'confirmed', integrationId = CARD, extra = {}) => {
    const event = {mode: 'test', transactionId: String(serial++), orderId, integrationId: String(integrationId), amountMinor: attempt.amountMinor, currency: 'EGP', state, ...extra};
    return {event, orderId, result: await billing('callback', event)};
  };
  const pay = async (attempt, state = 'confirmed', integrationId = CARD, extra = {}) => callback(attempt, await bind(attempt), state, integrationId, extra);
  // Stands in for GoTrue admin.createUser({email, password_hash, email_confirm:true, app_metadata}).
  const createUser = async (email, signupId, password = null) => {
    const id = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,encrypted_password) values($1,$2,now(),$3,$4)`,
      [id, email, {enrollment: 'paymob_paid', signup_id: signupId}, password ? (await one(`select extensions.crypt($1, extensions.gen_salt('bf')) h`, [password])).h : pwHash]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]);
    return id;
  };
  const signup = async (email, plan = 'standard') => {
    const token = randomUUID() + randomUUID(), tokenHash = sha(token);
    assert.deepEqual(await enroll('admit', {email, ipHash: sha(email + 'ip')}), {ok: true});
    const a = await enroll('prepare', {email, pwHash, tokenHash, termsLanguage: 'ar', ipHash: sha('ip'), profile: {...profile, plan}});
    return {email, tokenHash, a};
  };
  const provision = async (s, password) => {
    const st = await enroll('status', {tokenHash: s.tokenHash});
    assert.equal(st.state, 'activating');
    const claim = await enroll('provision_claim', {id: st.signupId});
    assert.equal(claim.state, 'create');
    assert.equal(claim.pwHash, pwHash);
    const user = await createUser(s.email, st.signupId, password);
    const done = await enroll('provision', {id: st.signupId, userId: user});
    assert.equal(done.state, 'done');
    return {user, tenant: done.tenantId, signupId: st.signupId};
  };

  try {
    await db.exec(`alter table auth.users add column if not exists encrypted_password text; alter table auth.users add column if not exists created_at timestamptz default now()`);
    await db.query(`insert into vault.decrypted_secrets(name,decrypted_secret) values('hodoory_paymob_test_v1',$1)`,
      [JSON.stringify({mode: 'test', integrationId: CARD, publicKey: 'egy_pk_test_fixture', secretKey: 'egy_sk_test_fixture', hmac: 'fictional-hmac-fixture'})]);

    // 1) Signup: nothing exists before payment, 10 EGP, failure then retry, then account + company.
    const s1 = await signup('first@qa.invalid');
    assert.equal(s1.a.amountMinor, 1000);
    assert.equal((await one(`select count(*)::int n from auth.users where email='first@qa.invalid'`)).n, 0, 'no account before payment');
    assert.equal((await one(`select count(*)::int n from attend_private.tenants`)).n, 0, 'no company before payment');
    assert.equal((await enroll('admit', {email: 'first@qa.invalid', ipHash: sha('x')})).ok, true, 'an unpaid signup does not block a new try');
    const failed = await pay(s1.a, 'failed');
    assert.equal((await enroll('status', {tokenHash: s1.tokenHash})).state, 'failed');
    const retry = await enroll('retry', {tokenHash: s1.tokenHash});
    assert.equal(retry.state, 'new'); assert.equal(retry.amountMinor, 1000); assert.notEqual(retry.id, s1.a.id);
    // One page, more methods: wallet (Vodafone Cash) and Apple Pay are accepted for the customer's own attempt; unknown IDs are not.
    await db.query(`insert into attend_private.worker_config(key,payload) values('paymob-methods',$1) on conflict(key) do update set payload=excluded.payload`, [JSON.stringify({test: {wallet: WALLET, applePay: APPLE}})]);
    const cfg = await billing('config');
    assert.equal(cfg.walletIntegrationId, String(WALLET)); assert.equal(cfg.applePayIntegrationId, String(APPLE));
    const retryOrder = await bind(retry);
    await assert.rejects(callback(retry, retryOrder, 'pending', 99999), /PAYMENT_MISMATCH/, 'an integration that is not ours is refused');
    assert.equal((await callback(retry, retryOrder, 'pending', WALLET)).result.state, 'pending', 'a wallet payment on the same page is recorded');
    const paid = await callback(retry, retryOrder, 'confirmed', APPLE, {card: 'MasterCard 2346'});
    assert.equal(paid.result.state, 'confirmed');
    assert.ok(paid.result.provision);
    assert.equal((await one(`select receipt_no from attend_private.billing_attempts where id=$1`, [retry.id])).receipt_no, 1001);
    // Paymob TOKEN callback before the company exists: the card waits for the account.
    assert.deepEqual(await billing('card', {orderId: paid.orderId, token: 'tok_' + randomUUID(), masked: 'xxxx-2346', subtype: 'MasterCard'}), {ok: true});
    assert.equal((await enroll('consume', {tokenHash: s1.tokenHash})).state, 'activating', 'no sign-in before the account exists');
    const first = await provision(s1);
    const company = await one('select payload from attend_private.tenants where id=$1', [first.tenant]);
    assert.equal(company.payload.billingStatus, 'trial');
    assert.equal(company.payload.plan, 'standard');
    assert.equal(company.payload.autoRenew, true);
    assert.equal((await one('select pw_hash from attend_private.signups where id=$1', [first.signupId])).pw_hash, null, 'password hash is dropped');
    assert.equal((await one(`select count(*)::int n from attend_private.members where user_id=$1 and role='owner'`, [first.user])).n, 1);
    assert.equal((await one(`select count(*)::int n from attend_private.saved_cards where tenant_id=$1 and active`, [first.tenant])).n, 1, 'card attached to the new company');
    assert.equal((await enroll('provision', {id: first.signupId, userId: first.user})).state, 'done', 'provision is idempotent');
    const handoff = await enroll('consume', {tokenHash: s1.tokenHash});
    assert.equal(handoff.state, 'confirmed'); assert.equal(handoff.userId, first.user);
    assert.equal((await enroll('consume', {tokenHash: s1.tokenHash})).state, 'signin', 'one-time sign-in');
    await enroll('release', {tokenHash: s1.tokenHash});
    assert.equal((await enroll('consume', {tokenHash: s1.tokenHash})).state, 'confirmed', 'a failed hand-off can be retried');
    assert.equal((await enroll('consume', {tokenHash: '0'.repeat(64)})).state, 'signin');
    assert.equal((await enroll('admit', {email: 'first@qa.invalid', ipHash: sha('y')})).error, 'ACCOUNT_EXISTS');

    // 2) Same email paid twice: the second payment is kept for review, no second account.
    const s2 = await signup('twice@qa.invalid'), order2 = await bind(s2.a), s3 = await signup('twice@qa.invalid');
    assert.equal((await enroll('retry', {tokenHash: s2.tokenHash})).state, 'expired', 'older browser cannot retry');
    await pay(s3.a); await provision(s3);
    assert.equal((await callback(s2.a, order2)).result.state, 'confirmed', 'a payment already on the gateway page is still recorded');
    const st2 = await enroll('status', {tokenHash: s2.tokenHash});
    assert.equal((await enroll('provision_claim', {id: st2.signupId})).state, 'conflict');
    assert.equal((await one('select state from attend_private.billing_attempts where id=$1', [s2.a.id])).state, 'review');

    // 3) Unpaid signups are deleted after 24 hours with their attempts and transactions.
    const s4 = await signup('unpaid@qa.invalid');
    await pay(s4.a, 'failed');
    await db.query(`update attend_private.signups set created_at=now()-interval '25 hours' where token_hash=$1`, [s4.tokenHash]);
    assert.equal((await enroll('cleanup', {})).deleted, 1);
    assert.equal((await one(`select count(*)::int n from attend_private.billing_attempts where id=$1`, [s4.a.id])).n, 0);
    assert.equal((await enroll('status', {tokenHash: s4.tokenHash})).state, 'signin');

    // 4) Owner page, renewal price and receipts.
    const t = first.tenant, u = first.user;
    const status = await owner(u, t, 'status');
    assert.equal(status.card.masked, 'xxxx-2346');
    assert.deepEqual(status.upgrade, {free: true, amountMinor: 0});
    await assert.rejects(prepare(u, t, 'premium', 'setup'), /TRIAL_ALREADY_USED/);
    const renew = await prepare(u, t, 'standard', 'renew');
    assert.equal(renew.amountMinor, 69900);
    const before = (await one('select payload from attend_private.tenants where id=$1', [t])).payload.expiresAt;
    await pay(renew);
    const afterRenew = (await one('select payload from attend_private.tenants where id=$1', [t])).payload;
    assert.equal(afterRenew.billingStatus, 'active');
    assert.equal(new Date(afterRenew.expiresAt).getUTCMonth(), (new Date(before).getUTCMonth() + 1) % 12);
    const receipts = await owner(u, t, 'payments');
    assert.equal(receipts.length, 2);
    assert.ok(Number(receipts[0].receiptNo) > Number(receipts[1].receiptNo));
    assert.equal(receipts[1].purpose, 'setup'); assert.equal(receipts[1].amountMinor, 1000); assert.equal(receipts[1].card, 'MasterCard 2346');
    assert.ok(receipts[0].periodStart && receipts[0].periodEnd);

    // 5) Upgrade for the days left; downgrade only through support.
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()+interval '9 days 2 hours')::text) where id=$1`, [t]);
    assert.equal((await owner(u, t, 'status')).upgrade.amountMinor, 10000, '10 days left x 10 EGP');
    const up = await prepare(u, t, 'premium', 'upgrade');
    assert.equal(up.amountMinor, 10000);
    const expiry = (await one('select payload from attend_private.tenants where id=$1', [t])).payload.expiresAt;
    await pay(up);
    const upgraded = (await one('select payload from attend_private.tenants where id=$1', [t])).payload;
    assert.equal(upgraded.plan, 'premium'); assert.equal(upgraded.expiresAt, expiry, 'upgrade keeps the end date');
    await assert.rejects(prepare(u, t, 'standard', 'renew'), /DOWNGRADE_VIA_SUPPORT/);
    await assert.rejects(prepare(u, t, 'premium', 'upgrade'), /INVALID_CHECKOUT/);
    const trialCo = await provision(await (async () => { const s = await signup('trialup@qa.invalid'); await pay(s.a); return s; })());
    assert.equal((await prepare(trialCo.user, trialCo.tenant, 'premium', 'upgrade')).state, 'done', 'free upgrade in the 15-day start');
    assert.equal((await one('select payload from attend_private.tenants where id=$1', [trialCo.tenant])).payload.plan, 'premium');

    // 6) Saved card: auto-renew needs the MOTO integration; due list; one email per outcome.
    await assert.rejects(billing('auto_create', {tenant: t}), /AUTO_RENEW_NOT_CONFIGURED/);
    await db.query(`update vault.decrypted_secrets set decrypted_secret=(decrypted_secret::jsonb||$1)::text where name='hodoory_paymob_test_v1'`, [JSON.stringify({motoIntegrationId: MOTO})]);
    assert.equal((await owner(u, t, 'status')).autoReady, true);
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()+interval '6 hours')::text) where id=$1`, [t]);
    assert.deepEqual(await billing('due', {}), [{tenant: t}]);
    const auto = await billing('auto_create', {tenant: t});
    assert.equal(auto.amountMinor, 99900); assert.ok(auto.token.startsWith('tok_'));
    await assert.rejects(billing('auto_create', {tenant: t}), /BUSY/);
    assert.deepEqual(await billing('due', {}), [], 'no second charge while one is open');
    await pay(auto, 'confirmed', MOTO);
    assert.equal((await one(`select count(*)::int n from attend_private.mail_outbox where tenant_id=$1 and kind='renewed'`, [t])).n, 1);
    await db.query(`update attend_private.billing_attempts set created_at=now()-interval '1 day' where tenant_id=$1 and auto`, [t]);
    const declined = await billing('auto_create', {tenant: t, user: u});
    await billing('bind', {id: declined.id, orderId: String(serial++), intentionId: 'qa', url: null});
    await billing('auto_failed', {id: declined.id, reason: 'Do not honor'});
    await billing('auto_failed', {id: declined.id, reason: 'again'});
    assert.equal((await one(`select count(*)::int n from attend_private.mail_outbox where tenant_id=$1 and kind='card_failed'`, [t])).n, 1);
    await assert.rejects(billing('auto_create', {tenant: t, user: randomUUID()}), /FORBIDDEN/);

    // 7) Auto-renew switch and removing the card.
    await owner(u, t, 'autorenew', {on: false});
    assert.equal((await owner(u, t, 'status')).autoRenew, false);
    await owner(u, t, 'autorenew', {on: true});
    await owner(u, t, 'forget_card');
    assert.equal((await owner(u, t, 'status')).card, null);

    // 8) Cancel needs a reason and the right password; resume before the end; a payment ends a cancellation.
    const pw = 'Cancel-QA-password-1';
    const cancelCo = await provision(await (async () => { const s = await signup('cancel@qa.invalid'); await pay(s.a); return s; })(), pw);
    const ct = cancelCo.tenant, cu = cancelCo.user;
    await assert.rejects(owner(cu, ct, 'cancel', {reason: 'nope', password: pw}), /CANCEL_REASON_REQUIRED/);
    assert.equal((await owner(cu, ct, 'cancel', {reason: 'price', password: 'wrong'})).error, 'WRONG_PASSWORD');
    const cancelled = await owner(cu, ct, 'cancel', {reason: 'price', note: 'QA', password: pw});
    assert.equal(cancelled.ok, true);
    const cs = await owner(cu, ct, 'status');
    assert.equal(cs.cancelled, true); assert.equal(cs.autoRenew, false); assert.equal(cs.cancelReason, 'price');
    await assert.rejects(owner(cu, ct, 'cancel', {reason: 'price', password: pw}), /ALREADY_CANCELLED/);
    await assert.rejects(owner(cu, ct, 'autorenew', {on: true}), /RESUME_FIRST/);
    assert.equal((await one(`select count(*)::int n from attend_private.mail_outbox where tenant_id=$1 and kind='cancelled'`, [ct])).n, 1);
    await owner(cu, ct, 'resume');
    assert.equal((await owner(cu, ct, 'status')).cancelled, false);
    assert.equal((await owner(cu, ct, 'status')).autoRenew, true);
    await owner(cu, ct, 'cancel', {reason: 'temporary', password: pw});
    await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',(now()-interval '40 days')::text,'billingStatus','active') where id=$1`, [ct]);
    await assert.rejects(owner(cu, ct, 'resume'), /RENEW_INSTEAD/);
    const back = await prepare(cu, ct, 'standard', 'renew');
    await pay(back);
    const returned = (await one('select payload from attend_private.tenants where id=$1', [ct])).payload;
    assert.equal(returned.cancelledAt, undefined, 'paying again ends the cancellation');
    assert.ok(new Date(returned.expiresAt) > new Date(Date.now() + 27 * 86400000), 'new month counts from the payment day');
    for (let i = 0; i < 5; i++) await owner(cu, ct, 'cancel', {reason: 'price', password: 'wrong'});
    assert.equal((await owner(cu, ct, 'cancel', {reason: 'price', password: pw})).error, 'TOO_MANY_ATTEMPTS');

    // 9) Special companies: only the platform owner, no payment, no expiry.
    const platform = randomUUID();
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'platform@qa.invalid',now())`, [platform]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [platform]);
    await db.query(`insert into attend_private.platform_staff(user_id,role) values($1,'platform_owner')`, [platform]);
    await assert.rejects(owner(cu, ct, 'special', {on: true}), /FORBIDDEN/);
    await owner(platform, ct, 'special', {on: true});
    const sp = await owner(cu, ct, 'status');
    assert.equal(sp.special, true);
    assert.equal((await one('select payload from attend_private.tenants where id=$1', [ct])).payload.expiresAt, '2099-12-31T00:00:00Z');
    await assert.rejects(prepare(cu, ct, 'standard', 'renew'), /SPECIAL_NO_PAYMENT/);
    await assert.rejects(owner(cu, ct, 'cancel', {reason: 'price', password: pw}), /SPECIAL_NO_PAYMENT/);
    await owner(platform, ct, 'special', {on: false});
    const off = (await one('select payload from attend_private.tenants where id=$1', [ct])).payload;
    assert.equal(off.billingStatus, 'active');
    assert.ok(new Date(off.expiresAt) > new Date(Date.now() + 6 * 86400000));

    // 10) Access: foreign owners, anon and authenticated callers of service functions.
    await assert.rejects(owner(cu, t, 'status'), /FORBIDDEN/);
    await assert.rejects(owner(null, t, 'status'), /FORBIDDEN/);
    for (const role of ['anon', 'authenticated']) {
      await db.query('begin'); await db.query(`set local role ${role}`);
      await assert.rejects(db.query(`select public.hodoory_enrollment_service('status','{}')`), /permission denied/);
      await db.query('rollback');
    }
    await db.query('begin'); await db.query('set local role anon');
    await assert.rejects(db.query(`select public.hodoory_billing($1,'status','{}')`, [t]), /permission denied/);
    await db.query('rollback');
  } finally { await db.close(); }
});
