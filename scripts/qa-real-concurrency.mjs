// Disposable loopback PostgreSQL only. Never accepts a remote URL or Supabase credentials.
// Distinct backends provide real DB concurrency; Auth, Realtime and Storage are local stubs.
import EmbeddedPostgres from './qa-runtime/node_modules/embedded-postgres/dist/index.js';
import pg from './qa-runtime/node_modules/pg/lib/index.js';
import{trackPoolDrain}from'./qa-runtime/drain-pool.mjs';
import{readFile,writeFile,access}from'node:fs/promises';import{resolve}from'node:path';import assert from'node:assert/strict';
import{BOOTSTRAP_SQL,SCHEMA_FILES}from'../tests/helpers/schema-bootstrap.mjs';
const[directory,reportPath,soakArgument='0']=process.argv.slice(2);const soakSeconds=Number(soakArgument);assert(Number.isInteger(soakSeconds)&&soakSeconds>=0&&soakSeconds<=7200,'SOAK_DURATION_INVALID');if(!directory||!reportPath)throw Error('Pass a disposable directory and report path');
if(process.getuid?.()===0)throw Error('NON_ROOT_RUNTIME_REQUIRED: run this isolated benchmark on the GitHub runner');
if(await access(directory).then(()=>true,()=>false))throw Error('FRESH_DISPOSABLE_DIRECTORY_REQUIRED');
const port=17429,password=crypto.randomUUID();
const server=new EmbeddedPostgres({databaseDir:resolve(directory),user:'postgres',password,port,persistent:false,authMethod:'scram-sha-256',postgresFlags:['-c','listen_addresses=127.0.0.1','-c','max_connections=230'],onLog:()=>{},onError:()=>{}});
const report={scope:'Real multi-connection PostgreSQL on an isolated GitHub runner. Synthetic SQL role claims; NOT Supabase Free capacity, real Auth HTTP, Realtime, devices, photos or payments.',stages:[],races:[]};
let control,pool,closePool,started=false;const backgroundError=error=>{report.backgroundErrors??=[];report.backgroundErrors.push({code:error.code||'',message:error.message});report.passed=false;process.exitCode=1};
const save=()=>writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
try{
 await server.initialise();await server.start();started=true;
 control=server.getPgClient('postgres','127.0.0.1');control.on('error',backgroundError);await control.connect();
 report.postgres=(await control.query('select version()v')).rows[0].v;
 await control.query(BOOTSTRAP_SQL);
 for(const file of SCHEMA_FILES)await control.query(await readFile(new URL('../supabase/'+file,import.meta.url),'utf8'));
 const source=await readFile(new URL('../tests/qa-volume.sql',import.meta.url),'utf8');
 // The only committed test fixtures are in this throwaway LOCAL cluster, removed at shutdown.
 await control.query(source.replace('begin;',"begin;select set_config('hodoory.qa_volume_count','2000',true);select set_config('hodoory.qa_history_days','1',true);").replace("statement_timeout='55s'","statement_timeout='180s'").replace('rollback;','commit;'));
 const fixtures=(await control.query("select m.tenant_id tenant,m.user_id owner,e.id employee,(e.payload->>'branchId')::uuid branch from attend_private.members m join attend_private.employees e on e.tenant_id=m.tenant_id and e.id=m.employee_id where m.role='owner' order by e.payload->>'name'")).rows;
 assert.equal(fixtures.length,2000);report.companies=2000;report.employees=130000;
 pool=new pg.Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres',max:200,connectionTimeoutMillis:10000});closePool=trackPoolDrain(pool);pool.on('error',backgroundError);
 const execute=async(f,body,key=crypto.randomUUID())=>{const client=await pool.connect();try{
  await client.query('begin');await client.query("set local statement_timeout='8s'");
  await client.query("select set_config('request.jwt.claim.sub',$1,true)",[f.owner]);await client.query('set local role authenticated');
  const pid=(await client.query('select pg_backend_pid()pid')).rows[0].pid;
  const result=(await client.query('select public.attend_command($1,$2,$3)result',[f.tenant,key,body])).rows[0].result;
  await client.query('commit');return{pid,result};
 }catch(e){await client.query('rollback').catch(()=>{});throw e}finally{client.release()}};
 const month=(await control.query("select to_char(now()at time zone 'Africa/Cairo','YYYY-MM')m")).rows[0].m;
 const adjustment=(f,value,reason)=>({type:'adjustment.add',employeeId:f.employee,month,kind:'bonus',mode:'cash',value,reason});
 async function batch(count,jobs,fn){let next=0;const result=[];await Promise.all(Array.from({length:count},async()=>{while(next<jobs){const index=next++,tick=performance.now();try{const r=await fn(index);result.push({ok:true,ms:performance.now()-tick,...r})}catch(e){result.push({ok:false,ms:performance.now()-tick,error:e.message})}}}));return result}
 // Progressive independent writes across two thousand companies, including both seat-cap-sized plans.
 for(const concurrency of[5,10,25,50,100,200]){
  const reason='QA parallel '+concurrency,before=Number((await control.query('select count(*)n from attend_private.adjustments')).rows[0].n);
  const tick=performance.now(),rows=await batch(concurrency,2000,i=>{const f=fixtures[i%fixtures.length];return execute(f,adjustment(f,1,reason))});
  const times=rows.map(r=>r.ms).sort((a,b)=>a-b),pids=new Set(rows.filter(r=>r.ok).map(r=>r.pid));
  const stage={concurrency,operations:rows.length,passed:rows.filter(r=>r.ok).length,failed:rows.filter(r=>!r.ok),distinctBackends:pids.size,p50Ms:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1],elapsedMs:performance.now()-tick};
  report.stages.push(stage);await save();assert.equal(stage.failed.length,0);assert.equal(pids.size,concurrency);
  assert.equal(Number((await control.query('select count(*)n from attend_private.adjustments')).rows[0].n)-before,2000);
 }
 // Two independent backends attempt to hand over the same physical asset.
 const custodyFixture=fixtures[1];
 const custodyCreated=await execute(custodyFixture,{type:'custody.create',code:'QA-RACE',name:'Disposable QA laptop',serial:'',category:'QA',condition:'good',notes:''});
 const custodyId=custodyCreated.result.id;
 const custodyRace=await batch(2,2,()=>execute(custodyFixture,{type:'custody.assign',id:custodyId,revision:0,employeeId:custodyFixture.employee,condition:'good',notes:'Concurrent handover'}));
 assert.equal(custodyRace.filter(x=>x.ok).length,1);assert.equal(custodyRace.filter(x=>x.error==='STALE_CUSTODY').length,1);
 assert.equal(Number((await control.query("select count(*)n from attend_private.custody_events where asset_id=$1 and kind='assign'",[custodyId])).rows[0].n),1);
 const custodyReturnKey=crypto.randomUUID(),custodyReturn={type:'custody.return',id:custodyId,revision:1,status:'available',condition:'good',notes:'Concurrent replay'};
 const custodyReplay=await batch(2,2,()=>execute(custodyFixture,custodyReturn,custodyReturnKey));assert(custodyReplay.every(x=>x.ok));
 assert.equal(Number((await control.query("select count(*)n from attend_private.custody_events where asset_id=$1 and kind='return'",[custodyId])).rows[0].n),1);
 report.races.push({case:'custody double handover / idempotent return',passed:true});
 // An approved mission must have one decision and one attendance adjustment,
 // even when independent approver connections race.
 const missionFixture=fixtures[1999],missionDay=(await control.query("select (now()at time zone 'Africa/Cairo')::date::text d")).rows[0].d;
 await execute(missionFixture,{type:'request.add',employeeId:missionFixture.employee,kind:'mission',start:missionDay,end:missionDay,fullDay:true,fromTime:'',toTime:'',destination:'Disposable QA client',minutes:0,days:1,weekdays:[],reason:'QA concurrent mission'});
 const missionRequest=(await control.query("select id from attend_private.requests where tenant_id=$1 and payload->>'reason'='QA concurrent mission'",[missionFixture.tenant])).rows[0].id;
 const missionApprovals=await batch(50,50,()=>execute(missionFixture,{type:'request.decide',id:missionRequest,approve:true,reason:'QA approve mission'}));
 assert.equal(missionApprovals.filter(r=>r.ok).length,1);assert(missionApprovals.filter(r=>!r.ok).every(r=>r.error==='REQUEST_ALREADY_DECIDED'));
 assert.equal(Number((await control.query("select count(*)n from attend_private.audit where tenant_id=$1 and event='request.decide'and after_value->>'id'=$2",[missionFixture.tenant,missionRequest])).rows[0].n),1);
 report.races.push({name:'50 simultaneous mission approval decisions',accepted:1,expectedRejections:49,decisionEffects:1});
 // Premium HR desk creation/replies are idempotent and status edits reject stale writers.
 const deskTenant=(await control.query("select id from attend_private.tenants where payload->>'plan'='premium'limit 1")).rows[0].id;
 const deskFixture=fixtures.find(x=>x.tenant===deskTenant),deskKey=crypto.randomUUID(),deskBody={type:'hrdesk.create',category:'other',subject:'Disposable concurrent HR service',body:'QA conversation only'};
 const deskCreates=await batch(50,50,()=>execute(deskFixture,deskBody,deskKey));assert(deskCreates.every(x=>x.ok));
 const deskId=deskCreates[0].result.id;assert(deskCreates.every(x=>x.result.id===deskId));
 const deskReplies=await batch(50,50,i=>execute(deskFixture,{type:'hrdesk.reply',id:deskId,body:'Parallel reply '+i}));assert(deskReplies.every(x=>x.ok));
 assert.equal(Number((await control.query('select count(*)n from attend_private.hr_service_messages where ticket_id=$1',[deskId])).rows[0].n),51);
 const deskRevision=(await control.query('select revision from attend_private.hr_service_tickets where id=$1',[deskId])).rows[0].revision;
 const deskStatuses=await batch(50,50,()=>execute(deskFixture,{type:'hrdesk.status',id:deskId,revision:deskRevision,status:'closed',reason:'QA close once'}));
 assert.equal(deskStatuses.filter(x=>x.ok).length,1);assert(deskStatuses.filter(x=>!x.ok).every(x=>x.error==='STALE_HR_SERVICE'));
 report.races.push({name:'HR desk 50 create retries, 50 parallel replies and 50 competing closures',tickets:1,replies:50,closures:1});
 const f=fixtures[0],nonce=crypto.randomUUID();
 const replay=await batch(200,200,()=>execute(f,adjustment(f,37,'QA shared nonce'),nonce));assert(replay.every(r=>r.ok));
 assert.equal(Number((await control.query("select count(*)n from attend_private.adjustments where payload->>'reason'='QA shared nonce'")).rows[0].n),1);
 report.races.push({name:'200 identical simultaneous submissions',accepted:200,monetaryEffects:1});await save();
 const collision=crypto.randomUUID(),collisions=await batch(2,2,i=>execute(f,adjustment(f,i?222:111,'QA nonce collision'),collision));
 assert.equal(collisions.filter(r=>r.ok).length,1);assert.equal(collisions.filter(r=>!r.ok&&r.error==='IDEMPOTENCY_MISMATCH').length,1);
 report.races.push({name:'same nonce with different payload',accepted:1,rejected:1});await save();
 // Free one seat; concurrent additions must never exceed the active package seat cap.
 const spare=(await control.query("select id,payload from attend_private.employees where tenant_id=$1 and payload->>'role'<>'owner' order by id limit 1",[f.tenant])).rows[0];
 await execute(f,{type:'employee.save',id:spare.id,...spare.payload,active:false});
 const adds=await batch(2,2,i=>execute(f,{type:'employee.save',name:'QA last seat '+i,email:crypto.randomUUID()+'@example.invalid',role:'employee',title:'QA',branchId:f.branch,salary:12000,leaveBalance:21,permissionBalance:4,active:true}));
 assert.equal(adds.filter(r=>r.ok).length,1);assert.equal(adds.filter(r=>!r.ok&&r.error==='PLAN_LIMIT').length,1);
 report.races.push({name:'two additions competing for one active seat',accepted:1,rejected:1});await save();
 // Closing and adding money serialize on the tenant; either accepted-before-freeze or rejected-after.
 const closeFixture=fixtures[1],closing=await batch(2,2,i=>execute(closeFixture,i?adjustment(closeFixture,500,'QA close race'):{type:'month.close',month,reason:'QA freeze race'}));
 assert(closing[0].ok||closing[1].ok);assert(closing.filter(r=>!r.ok).every(r=>r.error==='MONTH_CLOSED'));
 const frozen=(await control.query('select payload from attend_private.closed_payroll where tenant_id=$1 and employee_id=$2 and month=$3',[closeFixture.tenant,closeFixture.employee,month])).rows[0].payload;
 const amount=Number((await control.query("select coalesce(sum((payload->>'amount')::numeric),0)n from attend_private.adjustments where tenant_id=$1 and employee_id=$2 and month=$3",[closeFixture.tenant,closeFixture.employee,month])).rows[0].n);
 assert.equal(frozen.bonus,amount);assert.equal(frozen.net,frozen.base-frozen.deduction+frozen.bonus+frozen.overtime);
 report.races.push({name:'payroll close against cash adjustment',consistentFrozenPayroll:true,expectedClosedRejections:closing.filter(r=>!r.ok).length});await save();
 // Same photo metadata/employee under simultaneous distinct nonces produces one attendance effect.
 const photo=(await control.query("select m.tenant_id tenant,m.user_id owner,m.employee_id employee,(e.payload->>'branchId')::uuid branch from attend_private.members m join attend_private.employees e on e.id=m.employee_id join attend_private.tenants t on t.id=m.tenant_id where m.role='employee'and t.payload->>'plan'='premium'and(e.payload->>'active')::boolean and not exists(select from attend_private.month_locks ml where ml.tenant_id=m.tenant_id and ml.month=to_char(now()at time zone 'Africa/Cairo','YYYY-MM'))and not exists(select from attend_private.records r where r.tenant_id=m.tenant_id and r.employee_id=m.employee_id)limit 1")).rows[0];assert(photo);
 const media=(await control.query("insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at)values($1,$2,$3,$4,'in',now()+interval '72 hours')returning id",[photo.tenant,photo.owner,photo.employee,'qa-concurrent/'+crypto.randomUUID()+'.jpg'])).rows[0].id;
 const photoBody={type:'attendance.clock',employeeId:photo.employee,action:'in',mediaId:media,position:{latitude:30,longitude:31,accuracy:5,timestamp:Date.now()}};
 const photoRows=await batch(100,100,()=>execute(photo,photoBody));assert.equal(photoRows.filter(r=>r.ok).length,1);assert(photoRows.filter(r=>!r.ok).every(r=>r.error==='LIVE_PHOTO_REQUIRED'||r.error==='ALREADY_CHECKED_IN'));
 assert.equal(Number((await control.query('select count(*)n from attend_private.records where tenant_id=$1 and employee_id=$2',[photo.tenant,photo.employee])).rows[0].n),1);
 report.races.push({name:'100 repeated attendance captures with one photo metadata id',accepted:1,expectedRejections:99,storedRecords:1,realPhotoUpload:false});
 // Independent nonces still serialize business decisions and stale employee forms.
 const editFixture=fixtures[4],editOld=(await control.query('select attend_private.entitlement_employee(tenant_id,id)payload from attend_private.employees where id=$1',[editFixture.employee])).rows[0].payload;
 const edits=await batch(2,2,i=>execute(editFixture,{type:'employee.save',...editOld,id:editFixture.employee,salary:i?14000:13000,expectedEmployee:{...editOld,id:editFixture.employee}}));
 assert.equal(edits.filter(r=>r.ok).length,1);assert.equal(edits.filter(r=>!r.ok&&r.error==='STALE_EMPLOYEE').length,1);report.races.push({name:'two stale employee forms',accepted:1,staleRejected:1});
 const future=(await control.query("select(current_date+45)::text d")).rows[0].d;
 async function leave(f,reason){await execute(f,{type:'request.add',employeeId:f.employee,kind:'leave',start:future,end:future,minutes:0,days:1,weekdays:[],reason});return(await control.query("select id from attend_private.requests where tenant_id=$1 and payload->>'reason'=$2",[f.tenant,reason])).rows[0].id}
 const leaveFixture=fixtures[5],leaveId=await leave(leaveFixture,'QA approval storm');
 const approvals=await batch(50,50,()=>execute(leaveFixture,{type:'request.decide',id:leaveId,approve:true,reason:'QA approve'}));assert.equal(approvals.filter(r=>r.ok).length,1);assert(approvals.filter(r=>!r.ok).every(r=>r.error==='REQUEST_ALREADY_DECIDED'));
 assert.equal(Number((await control.query("select(payload->>'leaveBalance')::numeric balance from attend_private.employees where id=$1",[leaveFixture.employee])).rows[0].balance),20);report.races.push({name:'50 approvals for one leave request',accepted:1,expectedRejections:49,balanceDebits:1});
 const overlapFixture=fixtures[6];
 const overlap=await batch(2,2,i=>execute(overlapFixture,{type:'request.add',employeeId:overlapFixture.employee,kind:'leave',start:future,end:future,minutes:0,days:1,weekdays:[],reason:'QA overlapping submission '+i}));assert.equal(overlap.filter(r=>r.ok).length,1);assert.equal(overlap.filter(r=>!r.ok&&r.error==='OVERLAPPING_REQUEST').length,1);report.races.push({name:'two overlapping leave submissions reserve one date before approval',accepted:1,overlapRejected:1});
 const reserveFixture=fixtures[10],reserveOld=(await control.query('select attend_private.entitlement_employee(tenant_id,id)payload from attend_private.employees where id=$1',[reserveFixture.employee])).rows[0].payload;
 await execute(reserveFixture,{...reserveOld,type:'employee.save',id:reserveFixture.employee,leaveBalance:1});const reserveDates=(await control.query("select (current_date+55)::text a,(current_date+57)::text b")).rows[0];
 const reservations=await batch(2,2,i=>execute(reserveFixture,{type:'request.add',employeeId:reserveFixture.employee,kind:'leave',start:i?reserveDates.b:reserveDates.a,end:i?reserveDates.b:reserveDates.a,minutes:0,days:1,weekdays:[],reason:'QA last leave balance '+i}));assert.equal(reservations.filter(r=>r.ok).length,1);assert.equal(reservations.filter(r=>!r.ok&&r.error==='REQUEST_BALANCE_RESERVED').length,1);report.races.push({name:'two simultaneous requests compete for one available day',accepted:1,balanceReservationRejected:1});await save();
 // Advance disbursement and salary confirmation must each have one financial effect.
 const loanFixture=(await control.query("select m.tenant_id tenant,m.user_id owner,m.employee_id employee,(e.payload->>'branchId')::uuid branch from attend_private.members m join attend_private.employees e on e.id=m.employee_id join attend_private.tenants t on t.id=m.tenant_id where m.role='owner'and t.payload->>'plan'='premium'and not(m.tenant_id=any($1::uuid[]))limit 1",[fixtures.slice(0,20).map(x=>x.tenant)])).rows[0];assert(loanFixture);
 const loanEmployee=(await control.query('select attend_private.entitlement_employee(tenant_id,id)payload from attend_private.employees where id=$1',[loanFixture.employee])).rows[0].payload;await execute(loanFixture,{...loanEmployee,type:'employee.save',id:loanFixture.employee,salary:12000});
 const advanceId=(await execute(loanFixture,{type:'loan.request',employeeId:loanFixture.employee,amount:1000,installments:3,reason:'QA concurrent advance'})).result.id;
 await execute(loanFixture,{type:'loan.review',id:advanceId,revision:1,approve:true,amount:1000,installments:3,firstMonth:month,reason:'QA approval'});
 const payouts=await batch(50,50,()=>execute(loanFixture,{type:'loan.disburse',id:advanceId,revision:2,firstMonth:month,method:'cash',reference:'QA handover only',confirmed:true}));assert.equal(payouts.filter(x=>x.ok).length,1);assert(payouts.filter(x=>!x.ok).every(x=>x.error==='STALE_LOAN'));assert.equal(Number((await control.query('select sum(amount)amount from attend_private.loan_installments where loan_id=$1',[advanceId])).rows[0].amount),1000);report.races.push({name:'50 simultaneous advance disbursement confirmations',accepted:1,rejected:49,principal:1000,installments:3});
 await execute(loanFixture,{type:'month.close',month,reason:'QA close before actual salary confirmation'});
 const salaries=await batch(50,50,()=>execute(loanFixture,{type:'payroll.paid',employeeId:loanFixture.employee,month,reference:'QA salary handover only',confirmed:true}));assert.equal(salaries.filter(x=>x.ok).length,1);assert(salaries.filter(x=>!x.ok).every(x=>x.error==='PAYROLL_ALREADY_PAID'));assert.equal(Number((await control.query('select count(*)n from attend_private.salary_disbursements where tenant_id=$1',[loanFixture.tenant])).rows[0].n),1);assert.equal(Number((await control.query('select sum(amount)amount from attend_private.loan_installments where loan_id=$1 and paid_at is not null',[advanceId])).rows[0].amount),333.33);report.races.push({name:'50 simultaneous salary payment confirmations',accepted:1,rejected:49,repaymentEffects:1,amount:333.33});await save();
 // Independent advanced leave types reserve one remaining day under real concurrency.
 const advancedFixture=(await control.query("select m.tenant_id tenant,m.user_id owner,m.employee_id employee,(e.payload->>'branchId')::uuid branch from attend_private.members m join attend_private.employees e on e.id=m.employee_id join attend_private.tenants t on t.id=m.tenant_id where m.role='owner'and not(m.tenant_id=any($1::uuid[]))limit 1",[[...fixtures.slice(0,20).map(x=>x.tenant),loanFixture.tenant]])).rows[0];assert(advancedFixture);
 const advancedPolicy=(await control.query("select payload->'policy' p from attend_private.tenants where id=$1",[advancedFixture.tenant])).rows[0].p;const advancedToday=(await control.query("select(now()at time zone 'Africa/Cairo')::date::text d")).rows[0].d;
 await execute(advancedFixture,{type:'policy.save',policy:{...advancedPolicy,effectiveFrom:advancedToday,leaveSettings:{carryover:false,carryLimit:0,monthlyAccrual:false,monthlyDays:1.75,sickDays:1,casualDays:0,unpaidDays:0}}});
 const typeRace=await batch(2,2,i=>execute(advancedFixture,{type:'request.add',employeeId:advancedFixture.employee,kind:'leave',leaveType:'sick',start:future,end:future,minutes:0,days:1,weekdays:[],reason:'QA independent sick allowance '+i}));assert.equal(typeRace.filter(x=>x.ok).length,1);assert.equal(typeRace.filter(x=>!x.ok&&x.error==='REQUEST_BALANCE_RESERVED').length,1);
 const sickRequest=(await control.query("select id from attend_private.requests where tenant_id=$1 and payload->>'leaveType'='sick'",[advancedFixture.tenant])).rows[0].id;
 const sickApprovals=await batch(50,50,()=>execute(advancedFixture,{type:'request.decide',id:sickRequest,approve:true,reason:'QA typed leave approval'}));assert.equal(sickApprovals.filter(x=>x.ok).length,1);assert(sickApprovals.filter(x=>!x.ok).every(x=>x.error==='REQUEST_ALREADY_DECIDED'));
 assert.equal(Number((await control.query("select attend_private.leave_available($1,$2,'sick',$3::date)b",[advancedFixture.tenant,advancedFixture.employee,advancedToday])).rows[0].b),0);assert.equal(Number((await control.query("select attend_private.leave_available($1,$2,'annual',$3::date)b",[advancedFixture.tenant,advancedFixture.employee,advancedToday])).rows[0].b),21);report.races.push({name:'independent sick balance reservation and 50 approvals',acceptedRequests:1,reservationRejected:1,approvalEffects:1,annualAllowanceUnchanged:true});await save();
 // Concurrent final approvals must create one waiver effect and preserve decision audit.
 const waiverFixture=fixtures[7],waiverDay=(await control.query("select(now()at time zone 'Africa/Cairo')::date::text d")).rows[0].d;
 await execute(waiverFixture,{type:'attendance.manual',employeeId:waiverFixture.employee,day:waiverDay,inTime:'09:35',outTime:'17:00',reason:'QA waiver race'});
 const waiverRecord=(await control.query('select id,payload from attend_private.records where tenant_id=$1 and employee_id=$2 and day=$3',[waiverFixture.tenant,waiverFixture.employee,waiverDay])).rows[0];assert(Number(waiverRecord.payload.deduction)>0);
 const waiverId=(await execute(waiverFixture,{type:'waiver.request',recordId:waiverRecord.id,reason:'QA waiver storm'})).result.id;
 const waiverApprovals=await batch(50,50,()=>execute(waiverFixture,{type:'waiver.review',id:waiverId,approve:true,reason:'QA final approval'}));
 assert.equal(waiverApprovals.filter(r=>r.ok).length,1);assert(waiverApprovals.filter(r=>!r.ok).every(r=>r.error==='REQUEST_ALREADY_DECIDED'));
 assert.equal((await control.query('select payload from attend_private.records where id=$1',[waiverRecord.id])).rows[0].payload.waived,true);
 assert.equal((await control.query('select status,final_reviewer from attend_private.deduction_waivers where id=$1',[waiverId])).rows[0].final_reviewer,waiverFixture.owner);
 report.races.push({name:'50 final approvals for one deduction waiver',accepted:1,expectedRejections:49,waiverEffects:1});await save();
 // Real multi-connection payment ledger races. Synthetic TEST callbacks, no gateway or money.
 const billingOwner=crypto.randomUUID();await control.query('insert into auth.users(id,email,email_confirmed_at)values($1,$2,now())',[billingOwner,billingOwner+'@example.invalid']);
 await control.query('insert into vault.decrypted_secrets(name,decrypted_secret)values($1,$2)',['hodoory_paymob_test_v1',JSON.stringify({mode:'test',integrationId:12345,publicKey:'egy_pk_test_fixture',secretKey:'egy_sk_test_fixture',hmac:'fictional-hmac-fixture-only'})]);
 async function billingRpc(role,name,args){const client=await pool.connect();try{await client.query('begin');await client.query("set local statement_timeout='8s'");await client.query("select set_config('request.jwt.claim.sub',$1,true)",[billingOwner]);await client.query('set local role '+role);const result=(await client.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')})result`,args)).rows[0].result;await client.query('commit');return{result}}catch(e){await client.query('rollback').catch(()=>{});throw e}finally{client.release()}}
 const billingTenant=(await billingRpc('authenticated','hodoory_start',[{name:'QA owner',company:'QA billing race',address:'Fictional QA street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan:'premium',paymentMethod:'card',consent:true}])).result;
 const preparations=await batch(50,50,()=>billingRpc('authenticated','hodoory_checkout_prepare',[billingTenant,'premium','setup']));assert.equal(preparations.filter(r=>r.ok).length,1);assert(preparations.filter(r=>!r.ok).every(r=>r.error==='CHECKOUT_IN_PROGRESS'));
 const billingAttempt=preparations.find(r=>r.ok).result;
 await billingRpc('service_role','hodoory_billing_service',['bind',{id:billingAttempt.id,orderId:'123456789',intentionId:'qa-intention',url:'https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_fixture&clientSecret=fictional'}]);
 const billingBody={mode:'test',orderId:'123456789',transactionId:'987654321',integrationId:'12345',amountMinor:99900,currency:'EGP',state:'confirmed'};
 const callbacks=await batch(50,50,()=>billingRpc('service_role','hodoory_billing_service',['callback',billingBody]));assert(callbacks.every(r=>r.ok));
 assert.equal(Number((await control.query('select count(*)n from attend_private.trial_claims where tenant_id=$1',[billingTenant])).rows[0].n),1);assert.equal(Number((await control.query('select count(*)n from attend_private.payment_events where tenant_id=$1',[billingTenant])).rows[0].n),1);
 report.races.push({name:'50 checkout preparations and 50 repeated TEST setup callbacks',intentions:1,trialClaims:1,paymentEffects:1,realGateway:false});
 const renewalAttempt=(await billingRpc('authenticated','hodoory_checkout_prepare',[billingTenant,'premium','renew'])).result;
 await billingRpc('service_role','hodoory_billing_service',['bind',{id:renewalAttempt.id,orderId:'123456790',intentionId:'qa-renewal',url:'https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_fixture&clientSecret=fictional'}]);
 const expectedExpiry=(await control.query("select((payload->>'expiresAt')::timestamptz+interval '1 month')::text expected from attend_private.tenants where id=$1",[billingTenant])).rows[0].expected;
 const renewals=await batch(50,50,()=>billingRpc('service_role','hodoory_billing_service',['callback',{...billingBody,orderId:'123456790',transactionId:'987654322'}]));assert(renewals.every(r=>r.ok));
 assert.equal(new Date((await control.query('select payload from attend_private.tenants where id=$1',[billingTenant])).rows[0].payload.expiresAt).getTime(),new Date(expectedExpiry).getTime());
 assert.equal(Number((await control.query("select count(*)n from attend_private.audit where tenant_id=$1 and event='subscription.test.renewed'",[billingTenant])).rows[0].n),1);
 report.races.push({name:'50 repeated TEST renewal callbacks',monthsAdded:1,renewalAuditEffects:1,realGateway:false});await save();
 if(soakSeconds){
  const started=performance.now(),deadline=started+soakSeconds*1000,eligible=fixtures.filter(x=>x.tenant!==closeFixture.tenant&&x.tenant!==loanFixture.tenant),initialReceipts=Number((await control.query('select count(*)n from attend_private.receipts')).rows[0].n);
  const today=(await control.query("select(now()at time zone 'Africa/Cairo')::date::text d")).rows[0].d;
  report.soak={requestedSeconds:soakSeconds,startedAt:new Date().toISOString(),scope:'Loopback PostgreSQL and synthetic SQL identities only',operations:0,writes:0,reads:0,unexpectedFailures:0,samples:[]};let cycle=0;
  async function readWorkspace(f){const client=await pool.connect();try{await client.query('begin');await client.query("set local statement_timeout='8s'");await client.query("select set_config('request.jwt.claim.sub',$1,true)",[f.owner]);await client.query('set local role authenticated');const snap=(await client.query('select public.attend_workspace($1,$2)s',[f.tenant,month])).rows[0].s;assert.equal(snap.company.id,f.tenant);assert.equal(snap.me.role,'owner');assert.equal(snap.employees.length,f.employeeCount);await client.query('commit');return{read:true}}catch(e){await client.query('rollback').catch(()=>{});throw e}finally{client.release()}}
  const counts=await control.query('select tenant_id,count(*)::int n from attend_private.employees group by tenant_id');for(const f of eligible)f.employeeCount=counts.rows.find(x=>x.tenant_id===f.tenant).n;
  while(performance.now()<deadline){const tick=performance.now();const rows=await batch(20,100,i=>{const f=eligible[(cycle*100+i)%eligible.length];if(i%2===0)return readWorkspace(f);const body=i%8===1?adjustment(f,1,'QA sustained bonus'):i%8===3?{type:'request.add',employeeId:f.employee,kind:'arrival',start:future,end:future,minutes:600,days:0,weekdays:[],reason:'QA sustained permission'}:i%8===5?{type:'support.send',subject:'QA sustained support',body:'Fictional local message'}:{type:'attendance.manual',employeeId:f.employee,day:today,inTime:'09:00',outTime:'17:00',reason:'QA sustained attendance'};return execute(f,body)});
   report.soak.operations+=rows.length;report.soak.reads+=rows.filter(r=>r.ok&&r.read).length;report.soak.writes+=rows.filter(r=>r.ok&&!r.read).length;const expected=rows.filter(r=>!r.ok&&['OVERLAPPING_REQUEST','REQUEST_BALANCE_RESERVED'].includes(r.error));report.soak.expectedPolicyRejections=(report.soak.expectedPolicyRejections||0)+expected.length;report.soak.unexpectedFailures+=rows.filter(r=>!r.ok&&!['OVERLAPPING_REQUEST','REQUEST_BALANCE_RESERVED'].includes(r.error)).length;
   if(rows.some(r=>!r.ok&&!['OVERLAPPING_REQUEST','REQUEST_BALANCE_RESERVED'].includes(r.error)))throw Error('SOAK_OPERATION_FAILED: '+rows.filter(r=>!r.ok&&!['OVERLAPPING_REQUEST','REQUEST_BALANCE_RESERVED'].includes(r.error)).map(r=>r.error).join(','));
   if(cycle%6===0){const times=rows.map(r=>r.ms).sort((a,b)=>a-b),stats=(await control.query("select pg_database_size(current_database())::bigint bytes,(select count(*)from pg_stat_activity where datname=current_database())::int backends,(select deadlocks from pg_stat_database where datname=current_database())deadlocks")).rows[0];assert(Number(stats.bytes)<500000000,'SOAK_DATABASE_BUDGET_EXCEEDED');assert.equal(Number(stats.deadlocks),0);const sample={elapsedSeconds:(performance.now()-started)/1000,operations:report.soak.operations,p95Ms:times[Math.ceil(times.length*.95)-1],databaseBytes:Number(stats.bytes),backends:stats.backends,nodeRssBytes:process.memoryUsage().rss};report.soak.samples.push(sample);await save();console.log('QA_SOAK_HEARTBEAT '+JSON.stringify(sample))}
   cycle++;const pause=Math.min(deadline-performance.now(),10000-(performance.now()-tick));if(pause>0)await new Promise(resolve=>setTimeout(resolve,pause));
  }
  report.soak.elapsedSeconds=(performance.now()-started)/1000;assert(report.soak.elapsedSeconds>=soakSeconds);assert.equal(Number((await control.query('select count(*)n from attend_private.receipts')).rows[0].n)-initialReceipts,report.soak.writes);assert.equal(Number((await control.query('select count(*)n from(select tenant_id,employee_id,day,count(*)from attend_private.records group by 1,2,3 having count(*)>1)x')).rows[0].n),0);report.soak.completed=true;await save();
 }
 if(report.backgroundErrors?.length)throw Error('QA_BACKGROUND_CONNECTION_ERROR');report.passed=true;await save();
}catch(e){report.passed=false;report.error=e.message;process.exitCode=1;console.log('QA_CONCURRENCY_FAILURE '+JSON.stringify({error:e.message,completedStages:report.stages.length,completedRaces:report.races.length}));await save().catch(()=>{})}
finally{try{await closePool?.()}catch(error){backgroundError(error)}await control?.end().catch(backgroundError);if(started){try{await server.stop();report.localClusterRemoved=!(await access(directory).then(()=>true,()=>false))}catch(error){backgroundError(error)}await save()}}
console.log('QA_CONCURRENCY_RESULT '+JSON.stringify(report));


