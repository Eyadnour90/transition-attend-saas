// The database must be rebuildable from supabase/migrations alone, and the rebuilt functions
// must be byte-for-byte (whitespace-normalised) the ones running on production.
// supabase/production-functions.json is the production snapshot (sha256 per function).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {rebuild, hashes} from '../scripts/db-rebuild.mjs';

test('supabase/migrations rebuilds every production function exactly', {timeout: 600000}, async () => {
  const expected = JSON.parse(await readFile(new URL('../supabase/production-functions.json', import.meta.url), 'utf8'));
  const {defs} = await rebuild();
  const actual = hashes(defs);
  const missing = Object.keys(expected).filter(k => !(k in actual));
  const extra = Object.keys(actual).filter(k => !(k in expected));
  const changed = Object.keys(expected).filter(k => k in actual && actual[k] !== expected[k]);
  assert.deepEqual({missing, extra, changed}, {missing: [], extra: [], changed: []},
    'Migrations and the production snapshot disagree. If production changed on purpose, add the migration and refresh supabase/production-functions.json.');
});
