// Files on R2: object records, "stored files" across R2 + Storage, document completion, retention
// plan/purge and health usage all see R2 objects; read-link check matches bucket and access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';
import {files} from '../supabase/functions/_shared/files.ts';

test('without R2 secrets the file layer uses Supabase Storage with the same shapes', async () => {
  const calls = [];
  const db = {rpc: async () => ({data: null, error: null}), storage: {from: b => ({
    upload: async (p, _x, o) => (calls.push(['upload', b, p, o.upsert]), {data: {path: p}, error: null}),
    download: async p => (calls.push(['download', b, p]), {data: new Blob(['x']), error: null}),
    remove: async ps => (calls.push(['remove', b, ps]), {data: ps, error: null}),
    createSignedUrl: async (p, s) => (calls.push(['sign', b, p, s]), {data: {signedUrl: 'https://x/' + p}, error: null}),
  })}};
  const f = files(db);
  assert.equal(await f.backend(), 'supabase');
  assert.equal((await f.upload('attend-support', 'a/b.jpg', new Uint8Array(3), {contentType: 'image/jpeg'})).error, null);
  assert.equal((await f.signedUrl('attend-branding', 'a/l.png', 300)).data.signedUrl, 'https://x/a/l.png');
  await f.download('attend-employee-documents', 'a/d.pdf');
  await f.remove('attend-attendance', ['a/1.jpg']);
  assert.deepEqual(calls.map(c => c[0]), ['upload', 'sign', 'download', 'remove']);
  assert.equal(calls[0][3], false, 'upload never overwrites by default');
});

test('R2 object records on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const svc = async (a, b = {}) => (await one(`select public.hodoory_files_service($1,$2) r`, [a, b])).r;
  try {
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"Files Co"}')`, [t]);
    await svc('put', {bucket: 'attend-employee-documents', path: `${t}/e/d.pdf`, tenantId: t, size: 1200, type: 'application/pdf'});
    await svc('put', {bucket: 'attend-branding', path: `${t}/u/logo.png`, tenantId: t, size: 300, type: 'image/png'});
    await svc('put', {bucket: 'attend-branding', path: `${t}/u/logo.png`, tenantId: t, size: 400, type: 'image/png'});
    await assert.rejects(svc('put', {bucket: 'other', path: `${t}/x`, tenantId: t}), /check/);
    assert.equal((await one(`select attend_private.file_exists('attend-employee-documents',$1) e`, [`${t}/e/d.pdf`])).e, true);
    assert.equal((await one(`select attend_private.file_exists('attend-support',$1) e`, [`${t}/e/d.pdf`])).e, false);
    const files = (await db.query(`select bucket,bytes::int from attend_private.stored_files($1) order by bucket`, [t])).rows;
    assert.deepEqual(files, [{bucket: 'attend-branding', bytes: 400}, {bucket: 'attend-employee-documents', bytes: 1200}]);
    assert.deepEqual(await svc('usage'), {objects: 2, bytes: 1600});
    assert.deepEqual(await svc('delete', {bucket: 'attend-branding', paths: [`${t}/u/logo.png`]}), {deleted: 1});
    assert.equal((await db.query(`select * from attend_private.stored_files($1)`, [t])).rows.length, 1);
    for (const role of ['anon', 'authenticated']) {
      await db.query(`set role ${role}`);
      await assert.rejects(db.query(`select public.hodoory_files_service('usage','{}')`), /permission denied/);
      await db.query('reset role');
    }
    await db.query('set role anon');
    await assert.rejects(db.query(`select public.hodoory_media_can_read('attend-branding','x/y.png')`), /permission denied/);
    await db.query('reset role');
  } finally { await db.close(); }
});
