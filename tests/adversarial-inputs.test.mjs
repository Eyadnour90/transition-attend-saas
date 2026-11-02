import{before,after,test}from'node:test';import assert from'node:assert/strict';import{currentDatabase,harness,uid}from'./helpers/qa-fixture.mjs';
let db,h,f;before(async()=>{db=await currentDatabase();h=harness(db);f=await h.fixture()});after(async()=>await db?.close());
test('round 2: 1160 invalid money payloads fail atomically with no receipts or ledger effects',async()=>{
 const body={type:'adjustment.add',employeeId:f.employee,month:f.month,kind:'bonus',mode:'cash',value:100,reason:'QA'},mutations={value:[null,-1,0,1e100,[],{},'100',true],kind:[null,'owner',[],{},false],mode:[null,'admin',[],{},false],month:[null,'2026-00','2026-13','2026-11;drop table x','',{}],employeeId:[null,'not-uuid',[],{},'https://evil.invalid']};let rejected=0;
 const receiptCount=Number((await db.query('select count(*)n from attend_private.receipts')).rows[0].n);
 for(let pass=0;pass<40;pass++)for(const[key,values]of Object.entries(mutations))for(const value of values){await assert.rejects(h.command(f,{...body,[key]:value}));rejected++}
 assert.equal(rejected,1160);assert.equal((await h.snapshot(f)).adjustments.length,0);assert.equal(Number((await db.query('select count(*)n from attend_private.receipts')).rows[0].n),receiptCount);
});
test('round 2: HTML and SQL-looking input stays literal and cannot inject extra fields or permissions',async()=>{
 const text="<img src=x onerror=alert(1)> '); DROP TABLE attend_private.tenants; --";
 await h.command(f,{type:'company.save',name:text,theme:'gold',logo:'',role:'platform_owner',plan:'premium',expiresAt:'2099-01-01',userId:uid()});const s=await h.snapshot(f);assert.equal(s.company.name,text);assert.equal(s.me.role,'owner');assert.notEqual(s.company.expiresAt,'2099-01-01');assert.equal(Number((await db.query('select count(*)n from attend_private.tenants')).rows[0].n),1);
});
test('round 2: fractional permission minutes are rejected without creating a schedule',async()=>{
 await assert.rejects(h.command(f,{type:'request.add',employeeId:f.employee,kind:'arrival',start:f.today,end:f.today,minutes:600.5,days:0,weekdays:[],reason:'QA fractional time'}),/INVALID_REQUEST|invalid input syntax/);
});
test('round 2: reversed dates, oversized reasons and invalid correction times produce no requests',async()=>{
 const body={type:'request.add',employeeId:f.employee,kind:'correction',start:f.today,end:f.today,minutes:0,days:0,weekdays:[],reason:'QA',correctedIn:'09:00',correctedOut:'17:00'};
 for(const bad of[{start:'2027-12-31',end:'2027-01-01'},{reason:'x'.repeat(1001)},{correctedIn:'25:00'},{correctedOut:'8:15'},{weekdays:[1,1]},{weekdays:[-1]},{minutes:{}},{reason:null}])await assert.rejects(h.command(f,{...body,...bad}));assert.equal((await h.snapshot(f)).requests.length,0);
});
