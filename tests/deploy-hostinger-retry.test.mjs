import{test}from'node:test';import assert from'node:assert/strict';import{spawnSync}from'node:child_process';
test('FTPS faults reconnect safely, rewind content, enforce retry limits and preserve certificate checks',()=>{const result=spawnSync('python3',['tests/deploy-hostinger-qa.py'],{encoding:'utf8'});assert.equal(result.status,0,result.stdout+'\n'+result.stderr)});
