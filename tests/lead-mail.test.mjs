// Follow-up email from hodoory.com/admin: who may send, to whom, limits, and the message itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {leadMail} from '../supabase/functions/_shared/lead-mail.ts';

test('lead follow-up message is escaped, from support, with replies to support', () => {
  const m = leadMail('a@b.co', 'دفع\nماكملش', 'أهلًا <b>x</b>\nادخل app.hodoory.com');
  assert.equal(m.subject, 'دفع ماكملش');
  assert(!m.html.includes('<b>x</b>') && m.html.includes('&lt;b&gt;') && m.html.includes('<br>') && m.html.includes('href="https://app.hodoory.com"'));
  assert(m.from.includes('<support@hodoory.com>') && m.reply_to === 'support@hodoory.com' && m.to[0] === 'a@b.co');
});

test('lead follow-up queue', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const claims = c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const send = async (c, mail, s = 'عنوان الرسالة', b = 'نص الرسالة هنا للعميل') => { await claims(c); try { return (await db.query('select public.hodoory_an_lead_mail($1,$2,$3) r', [mail, s, b])).rows[0].r; } finally { await claims(null); } };
  try {
    const o = randomUUID(), x = randomUUID();
    for (const [id, mail] of [[o, 'o@example.invalid'], [x, 'x@example.invalid']]) {
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [id, mail]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]);
    }
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [o]);
    const O = {sub: o, session_id: o, role: 'authenticated'}, X = {sub: x, session_id: x, role: 'authenticated'};
    await db.query(`insert into attend_private.an_leads(id,email,last_at,created_at) values($1,'lead@example.invalid',now(),now())`, [randomUUID()]);
    await db.query(`insert into attend_private.an_leads(id,email,last_at,created_at,paid_at) values($1,'paid@example.invalid',now(),now(),now())`, [randomUUID()]);
    await db.query(`insert into attend_private.lead_notes(email,contacted,note) values('lead@example.invalid',false,'ملاحظة')`);
    await assert.rejects(send(X, 'lead@example.invalid'), /FORBIDDEN/);
    await assert.rejects(send(O, 'nobody@example.invalid'), /NOT_FOUND/);
    await assert.rejects(send(O, 'paid@example.invalid'), /ALREADY_PAID/);
    await assert.rejects(send(O, 'lead@example.invalid', ' '), /INVALID_MAIL/);
    const sent = await send(O, 'Lead@Example.invalid');
    assert(sent.ok && sent.id && sent.to === 'lead@example.invalid');
    assert.equal((await db.query(`select public.hodoory_mail_service('claim','{}') r`)).rows[0].r.length, 0, 'not in the maintenance queue');
    await assert.rejects(send(O, 'lead@example.invalid'), /RATE_LIMITED/);
    await db.query(`select public.hodoory_an_lead_mail_done($1,'p')`, [sent.id]);
    await db.query(`update attend_private.mail_outbox set created_at=now()-interval '5 minutes'`);
    await assert.rejects(send(O, 'lead@example.invalid'), /RATE_LIMITED/, 'already sent');
    await db.query(`update attend_private.mail_outbox set sent_at=null`);
    await db.query(`select public.hodoory_an_lead_mail_done($1,null)`, [sent.id]);
    assert((await send(O, 'lead@example.invalid')).ok, 'a failed send can be tried again');
    const rows = (await db.query(`select to_email,kind,payload from attend_private.mail_outbox`)).rows;
    assert.equal(rows.length, 1); assert.equal(rows[0].to_email, 'lead@example.invalid');
    assert.deepEqual((await db.query(`select contacted,note from attend_private.lead_notes`)).rows, [{contacted: true, note: 'ملاحظة'}]);
    assert.equal((await db.query(`select has_function_privilege('anon','public.hodoory_an_lead_mail(text,text,text)','execute') a`)).rows[0].a, false);
  } finally { await db.close?.(); }
});
