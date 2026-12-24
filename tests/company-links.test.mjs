// Employee link by company name: automatic slug, -2 for duplicates, follows renames, custom choice, old links resolve.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('company links follow the name, stay unique and keep old links', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const fails = async (c, sql, args, code) => { await claims(c); try { await assert.rejects(db.query(sql, args), e => String(e.message).includes(code)); } finally { await claims(null); } };
  const slug = async id => (await one(`select payload->>'slug' s from attend_private.tenants where id=$1`, [id])).s;
  try {
    assert.equal((await one(`select attend_private.slug_base('TRANSITION') s`)).s, 'transition');
    assert.equal((await one(`select attend_private.slug_base('شركة النور للتجارة') s`)).s, 'alnwr-lltgara');
    assert.equal((await one(`select attend_private.slug_base('Al Nour & Co.') s`)).s, 'al-nour-and-co');
    assert.equal((await one(`select attend_private.slug_base('!!') s`)).s, 'my-company');

    const a = randomUUID(), b = randomUUID(), c = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"TRANSITION","billingStatus":"active","expiresAt":"2099-01-01T00:00:00Z"}')`, [a]);
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"Transition","billingStatus":"active","expiresAt":"2099-01-01T00:00:00Z"}')`, [b]);
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"Admin"}')`, [c]);
    assert.equal(await slug(a), 'transition');
    assert.equal(await slug(b), 'transition-2');
    assert.equal(await slug(c), 'admin-co', 'reserved words are never used');

    // Rename: the link follows, the old one still opens the same company.
    await db.query(`update attend_private.tenants set payload=payload||'{"name":"Nova Group"}' where id=$1`, [b]);
    assert.equal(await slug(b), 'nova-group');
    let r = await as(null, `select public.hodoory_company_slug('transition-2') r`);
    assert.equal(r.id, b); assert.equal(r.slug, 'nova-group');
    assert.equal(await as(null, `select public.hodoory_company_slug('nothing-here') r`), null);
    // A save that rebuilds the payload without the slug gets it back unchanged.
    await db.query(`update attend_private.tenants set payload=payload-'slug' where id=$1`, [b]);
    assert.equal(await slug(b), 'nova-group');

    // Owner picks his own link; renames stop changing it; '' goes back to the name.
    const owner = randomUUID(), other = randomUUID();
    for (const [id, mail] of [[owner, 'o@x.invalid'], [other, 'p@x.invalid']]) {
      await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [id, mail]);
      await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [id]);
    }
    for (const [t, u, mail] of [[a, owner, 'o@x.invalid'], [b, other, 'p@x.invalid']]) {
      const e = randomUUID();
      await db.query(`insert into attend_private.employees(id,tenant_id,payload) values($1,$2,$3)`, [e, t, {name: 'Owner', email: mail, active: true, role: 'owner'}]);
      await db.query(`insert into attend_private.members(tenant_id,user_id,employee_id,role) values($1,$2,$3,'owner')`, [t, u, e]);
    }
    const O = {sub: owner, session_id: owner, role: 'authenticated'}, P = {sub: other, session_id: other, role: 'authenticated'};
    const SQL = `select public.hodoory_company_link($1,$2) r`;
    await fails(P, SQL, [a, 'mine'], 'FORBIDDEN');
    await fails(O, SQL, [a, 'nova-group'], 'SLUG_TAKEN');
    await fails(O, SQL, [a, 'admin'], 'SLUG_RESERVED');
    await fails(O, SQL, [a, 'Bad Link'], 'SLUG_INVALID');
    await fails(O, SQL, [a, 'ab'], 'SLUG_INVALID');
    assert.equal((await as(O, SQL, [a, 'trans-agency'])).slug, 'trans-agency');
    await db.query(`update attend_private.tenants set payload=payload||'{"name":"Something Else"}' where id=$1`, [a]);
    assert.equal(await slug(a), 'trans-agency');
    assert.equal((await as(null, `select public.hodoory_company_slug('transition') r`)).id, a, 'old link still works');
    assert.equal((await as(O, SQL, [a, ''])).slug, 'something-else');
    // The old name is still held by this company, so nobody else can take it.
    await db.query(`update attend_private.tenants set payload=payload||'{"name":"TRANSITION"}' where id=$1`, [c]);
    assert.equal(await slug(c), 'transition-3');
    assert.equal((await one(`select count(*)::int n from attend_private.company_slugs where tenant_id=$1 and is_current`, [a])).n, 1);
    assert.ok((await one(`select count(*)::int n from attend_private.audit where event='company.link'`)).n >= 2);
  } finally { await db.close(); }
});
