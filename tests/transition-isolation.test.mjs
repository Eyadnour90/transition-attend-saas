// System Transition code stays in lib/transition: nothing else calls the transition-* edge functions
// or the transition RPCs directly, so the rest of Hodoory does not depend on the legacy migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())out.push(...await walk(p));else if(/\.(ts|tsx)$/.test(e.name))out.push(p)}return out}
test('transition calls live only in lib/transition', async () => {
  const files=[...await walk('components'),...await walk('lib'),...await walk('app')].filter(f=>!f.startsWith(join('lib','transition')));
  const bad=[];
  for(const f of files){const s=await readFile(f,'utf8');if(/['"]transition-(access|sync)['"]|['"]hodoory_transition_[a-z_]+['"]|transition-(auth|display)['"]/.test(s))bad.push(f)}
  assert.deepEqual(bad,[]);
  const index=await readFile('lib/transition/index.ts','utf8');
  for(const name of ['signInWithTransition','displayRequest','syncTransitionSales','TRANSITION_REVIEW_RPC'])assert.ok(index.includes(name),name);
});
