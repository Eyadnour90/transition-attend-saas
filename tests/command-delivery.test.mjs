import{before,after,test}from'node:test';import assert from'node:assert/strict';import{createCommandDelivery,commitAndRefresh}from'../lib/command-delivery.ts';import{currentDatabase,harness}from'./helpers/qa-fixture.mjs';
let db,h,f;const items=new Map(),storage={getItem:k=>items.get(k)||null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)};
before(async()=>{db=await currentDatabase();h=harness(db);f=await h.fixture()});after(async()=>await db?.close());
const body=reason=>({type:'adjustment.add',employeeId:f.employee,month:f.month,kind:'bonus',mode:'cash',value:125,reason});
test('round 3: lost acknowledgement after a committed write survives a reload and has one money effect',async()=>{
 const command=body('QA lost response'),options={userId:f.owner,tenantId:f.tenant,body:command,storage};let firstKey;
 await assert.rejects(createCommandDelivery()({...options,send:async key=>{firstKey=key;await h.command(f,command,f.owner,key);throw Error('CONNECTION_RESET')}}),/CONNECTION_RESET/);assert.equal(items.size,1);
 await createCommandDelivery()({...options,send:key=>{assert.equal(key,firstKey);return h.command(f,command,f.owner,key)}});assert.equal(items.size,0);assert.equal((await h.snapshot(f)).adjustments.filter(x=>x.reason===command.reason).length,1);
});
test('round 3: failure before commit can retry safely, including when browser storage is unavailable',async()=>{
 const deliver=createCommandDelivery(),command=body('QA blocked storage'),broken={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}},options={userId:f.owner,tenantId:f.tenant,body:command,storage:broken};let key;
 await assert.rejects(deliver({...options,send:async id=>{key=id;throw Error('OFFLINE')}}),/OFFLINE/);
 await deliver({...options,send:id=>{assert.equal(id,key);return h.command(f,command,f.owner,id)}});assert.equal((await h.snapshot(f)).adjustments.filter(x=>x.reason===command.reason).length,1);
});
test('round 3: refresh failure after a successful commit does not reopen the write for a duplicate retry',async()=>{
 let modalOpen=true,writes=0;const result=await commitAndRefresh(async()=>{writes++},async()=>{throw Error('READ_TIMEOUT')},()=>{modalOpen=false});assert.equal(result.refreshFailed,true);assert.equal(modalOpen,false);assert.equal(writes,1);
});
test('round 3: a rejected write never reports success or refreshes; pending identities are separated by actor',async()=>{
 let committed=false,reads=0;await assert.rejects(commitAndRefresh(async()=>{throw Error('FORBIDDEN')},async()=>{reads++},()=>{committed=true}),/FORBIDDEN/);assert.equal(committed,false);assert.equal(reads,0);
 const deliver=createCommandDelivery(),keys=[];for(const userId of['actor-a','actor-b'])await assert.rejects(deliver({userId,tenantId:'tenant',body:{type:'example'},send:async key=>{keys.push(key);throw Error('OFFLINE')}}),/OFFLINE/);assert.notEqual(keys[0],keys[1]);
});
test('simultaneous taps share one in-flight operation and release on success',async()=>{
 const deliver=createCommandDelivery();let calls=0;
 const options={userId:'one',tenantId:'two',body:{type:'example'},send:async()=>++calls};
 assert.deepEqual(await Promise.all([deliver(options),deliver(options)]),[1,1]);assert.equal(await deliver(options),2)
});
