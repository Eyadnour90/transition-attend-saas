import test from 'node:test';
import assert from 'node:assert/strict';
import {readRequest,readSequence} from '../lib/read-request.ts';

test('a stuck read times out, aborts its request and leaves existing data intact',async()=>{
  let signal;const existing={salary:5000};let displayed=existing;
  await assert.rejects(async()=>{displayed=await readRequest(s=>{signal=s;return new Promise(()=>{})},15)},/READ_TIMEOUT/);
  assert.equal(signal.aborted,true);assert.equal(displayed,existing);
});
test('a completed read returns data and a failed read keeps its real error',async()=>{
  assert.deepEqual(await readRequest(()=>Promise.resolve({ok:true}),30),{ok:true});
  await assert.rejects(readRequest(()=>Promise.reject(Error('FORBIDDEN')),30),/FORBIDDEN/);
});
test('a slow older refresh cannot overwrite a newer result or resurrect a signed-out workspace',async()=>{
  const sequence=readSequence();let finishOld;let displayed='existing';
  const apply=async(task)=>{const id=sequence.next();const data=await task;if(sequence.isCurrent(id))displayed=data};
  const old=apply(new Promise(resolve=>{finishOld=resolve}));
  await apply(Promise.resolve('newest'));finishOld('outdated');await old;assert.equal(displayed,'newest');
  let finishPending;const pending=apply(new Promise(resolve=>{finishPending=resolve}));
  sequence.invalidate();displayed=null;finishPending('private data');await pending;assert.equal(displayed,null);
});
