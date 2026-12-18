import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {currentDatabase,harness} from './helpers/qa-fixture.mjs';
let db,h;
before(async()=>{db=await currentDatabase({extensions:{pgcrypto}});
await db.exec('create extension pgcrypto with schema extensions');
for(const file of ['device-policy','delegated-review','staff-controls'])await db.exec(await readFile('supabase/'+file+'.sql','utf8'));h=harness(db);await db.exec(await readFile('supabase/phase-three.sql','utf8'));await db.exec(await readFile('supabase/attendance-completion.sql','utf8'))});
after(async()=>db?.close());
test('rules and rotating codes are scoped to owner and branch',async()=>{
 const f=await h.fixture(),other=await h.fixture(),w=await h.member(f);
 const body={type:'shift.rules',employeeId:w.id,sites:[f.branch],days:[1],qr:true};
 await assert.rejects(h.command(f,body,w.user),/FORBIDDEN/);
 await assert.rejects(h.command(f,{...body,sites:[other.branch]}),/INVALID_SITE/);
 await h.command(f,body);
 const info=(u,b)=>h.as(u,()=>h.rpc('shift_info',[f.tenant,b]));
 assert.equal((await info(w.user,null))[w.id].qr,true);
 await assert.rejects(info(w.user,f.branch),/FORBIDDEN/);
 await assert.rejects(info(f.owner,other.branch),/FORBIDDEN/);
 assert.ok((await info(f.owner,f.branch)).token)
});
test('break is self-only and cannot close an attendance day during pause',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 const body={type:'attendance.manual',employeeId:w.id,day:f.today,inTime:'00:00',outTime:'',reason:'QA'};
 await h.command(f,body);
 const pause=action=>h.command(f,{type:'shift.pause',action},w.user);
 await pause('break');await assert.rejects(pause('break'),/INVALID_PAUSE/);
 await assert.rejects(h.command(f,{...body,outTime:'20:00'}),/PAUSE_ACTIVE/);
 await pause('resume');assert.equal((await h.snapshot(f)).records.find(x=>x.employeeId===w.id).intervals.length,1)
});
import{datePlus,deviceRows,netMinutes,rotation}from'../lib/shift-tools.ts';
test('overnight net minutes, incomplete shifts, impossible dates and duplicate CSV',()=>{
 assert.equal(netMinutes({inTime:'23:00',outTime:'07:00',pauseSeconds:1800}),450);
 assert.equal(netMinutes({inTime:'23:00',outTime:''}),null);
 assert.throws(()=>datePlus('2026-02-29',1));
 assert.throws(()=>deviceRows('email,date,in,out\na,2026-01-01,08:00,16:00\nA,2026-01-01,08:00,16:00',[{email:'a',id:'1',active:true}]));
});
test('rotation applies and import is atomic and non-overwriting',async()=>{
 const f=await h.fixture(),w=await h.member(f);
 const rows=rotation(w.id,f.today,14,7,['08:00','16:00','10:00','18:00'],[0,1,2,3,4,5,6]);
 await h.command(f,{type:'shift.batch',rows});
 assert.equal((await h.snapshot(f)).workSchedules.length,2);
 const row={employeeId:w.id,day:datePlus(f.today,-1),inTime:'09:00',outTime:'17:00'};
 const save=rows=>h.command(f,{type:'shift.import',rows});
 await assert.rejects(save([row,row]),/IMPORT_CONFLICT/);
 await save([row]);await assert.rejects(save([row]),/IMPORT_CONFLICT/);
});
test('one-day swap restores original shifts, deputy cannot cross tenants',async()=>{
 const f=await h.fixture(),a=await h.member(f,'manager'),b=await h.member(f,'manager'),c=await h.member(await h.fixture(),'manager');
 const body={type:'shift.deputy',employeeId:a.id,deputy:b.id,from:f.today,until:datePlus(f.today,5)};
 await assert.rejects(h.command(f,{...body,deputy:c.id}),/FORBIDDEN/);
 await assert.rejects(h.command(f,body,a.user),/FORBIDDEN/);
 await h.command(f,body);
 await h.command(f,{type:'schedule.save',employeeIds:[a.id],inherit:false,label:'A',effectiveFrom:f.today,start:'11:00',end:'19:00',weekdays:[0,1,2,3,4,5,6]});
 await h.command(f,{type:'shift.swap',employeeId:a.id,other:b.id,day:datePlus(f.today,1)});
 const time=async(x,i)=>(await db.query("select attend_private.employee_policy($1,$2,$3)->>'start' s",[f.tenant,x.id,datePlus(f.today,i)])).rows[0].s;
 assert.equal(await time(a,1),'09:00');assert.equal(await time(b,1),'11:00');assert.equal(await time(a,2),'11:00');assert.equal(await time(b,2),'09:00')
});
test('real clock path rejects fabricated metadata and expired codes while preserving evidence',async()=>{
 const f=await h.fixture(),w=await h.member(f),b=(await h.snapshot(f)).branches[0];
 await h.command(f,{type:'shift.rules',employeeId:w.id,sites:[],days:[],qr:true});
 const media=await h.as(w.user,()=>h.rpc('attend_service',['media.register',{tenantId:f.tenant,userId:w.user,employeeId:w.id,kind:'in',path:'qa/'+crypto.randomUUID()+'.jpg'}]),'service_role');
 const punch=props=>h.command(f,{type:'attendance.clock',action:'in',employeeId:w.id,mediaId:media.id,position:{latitude:b.lat,longitude:b.lng,accuracy:2,timestamp:Date.now(),...props}},w.user);
 const code=async()=> (await h.as(f.owner,()=>h.rpc('shift_info',[f.tenant,b.id]))).token;
 await assert.rejects(punch({mocked:true}),/INVALID_LOCATION/);
 await assert.rejects(punch({}),/QR_REQUIRED/);
 const old=await code();
 await db.query('update attend_private.clock_codes set expires=now() where tenant_id=$1',[f.tenant]);
 await assert.rejects(punch({qr:old}),/QR_REQUIRED/);
 await punch({qr:await code()});
 const row=(await h.snapshot(f)).records.find(x=>x.employeeId===w.id);
 assert.ok(row.inTime);assert.equal(row.position?.qr,undefined)
});
test('delegated manager rights expire with principal and cannot be re-issued',async()=>{
 const f=await h.fixture(),a=await h.member(f,'manager'),b=await h.member(f,'manager'),w=await h.member(f);
 const grant=(u,employee,rights)=>h.as(u,()=>h.rpc('hodoory_reviews',[f.tenant,'set',{employee,rights}]));
 await grant(f.owner,a.id,['arrival']);
 await h.command(f,{type:'shift.deputy',employeeId:a.id,deputy:b.id,from:f.today,until:f.today});
 const check=async()=> (await db.query("select attend_private.is_reviewer($1,$2,'arrival') ok",[f.tenant,b.id])).rows[0].ok;
 assert.equal(await check(),true);await assert.rejects(grant(b.user,w.id,['arrival']),/FORBIDDEN/);
 await grant(f.owner,a.id,[]);assert.equal(await check(),false)
});
import {payroll} from '../lib/domain.ts';
test('hourly split periods: permissions, conflict, gross pay and locked snapshot',async()=>{
 const f=await h.fixture(),w=await h.member(f),id=w.id;
 const c={type:'hourly.set',employeeId:id,month:f.month,rate:60};
 await assert.rejects(h.command(f,c,w.user),/FORBIDDEN/);
 await h.command(f,c);
 await assert.rejects(h.command(f,c),/STALE_RATE/);
 const plan={type:'schedule.save',employeeIds:[id],effectiveFrom:f.today,inherit:false,label:'Split',weekdays:[0,1,2,3,4,5,6],start:'09:00',firstEnd:'12:00',secondStart:'14:00',end:'18:00'};
 await assert.rejects(h.command(f,{...plan,secondStart:'11:00'}),/INVALID_SCHEDULE/);
 await h.command(f,plan);
 await h.command(f,{type:'attendance.manual',employeeId:id,day:f.today,inTime:'09:00',outTime:'18:00',reason:'Split QA'});
 const s=await h.snapshot(f);
 assert.equal(s.hourly[id].minutes,420);
 assert.equal(payroll(s,id,f.month).net,420);
 await h.command(f,{type:'month.close',month:f.month,reason:'test close'});
 assert.equal((await h.snapshot(f)).frozenPayroll[id].net,420);
 await assert.rejects(h.command(f,{...c,rate:55,previous:60}),/MONTH_CLOSED/);
});
test('clock requires a private, current, single-use face approval and rejects a replayed location',async()=>{
 const f=await h.fixture(),w=await h.member(f),branch=(await h.snapshot(f)).branches[0];
 const media=async kind=>h.as(w.user,()=>h.rpc('attend_service',['media.register',{tenantId:f.tenant,userId:w.user,employeeId:w.id,kind,path:'qa/'+crypto.randomUUID()+'.jpg'}]),'service_role');
 const ctx=await h.as(w.user,()=>h.rpc('face_context',[f.tenant,w.id,false]));
 assert.equal(ctx.enabled,false);await assert.rejects(h.as(w.user,()=>h.rpc('face_context',[f.tenant,w.id,true])),/FORBIDDEN/);
 const a=await media('in'),stamp=Date.now();
 const command=(action,mediaId)=>h.command(f,{type:'attendance.clock',employeeId:w.id,action,mediaId,position:{latitude:branch.lat,longitude:branch.lng,accuracy:2,timestamp:stamp}},w.user);
 const worker=(op,u,s,m=null,v=null,enc=null)=>h.as(u,()=>h.rpc('private_face_worker',[f.tenant,w.id,u,s,op,m,v,enc]),'service_role');
 const admin=await h.as(f.owner,()=>h.rpc('face_context',[f.tenant,w.id,true]));
 await worker('enroll',f.owner,admin.session,null,null,'x'.repeat(160));
 await assert.rejects(command('in',a.id),/FACE_REQUIRED/);
 const profile=await worker('read',w.user,ctx.session,a.id);
 await worker('pass',w.user,ctx.session,a.id,profile.version);
 await command('in',a.id);
 assert.equal((await db.query('select count(*)::int n from attend_private.face_passes where media_id=$1',[a.id])).rows[0].n,0);
 await worker('remove',f.owner,admin.session);
 await assert.rejects(command('out',(await media('out')).id),/INVALID_LOCATION/)
});
test('overlapping break and scheduled split gap are deducted only once',async()=>{
 const at=t=>'2026-01-05T'+t+':00Z';
 const x={policy:{timezone:'UTC',firstEnd:'12:00',secondStart:'14:00'},inTime:'09:00',outTime:'18:00',punchStart:at('09:00'),punchEnd:at('18:00'),pauseSeconds:1800,intervals:[{kind:'break',from:at('11:45'),to:at('12:15')}]};
 assert.equal((await db.query('select attend_private.work_minutes($1) mins',[x])).rows[0].mins,405)
});
test('location watcher skips old timestamp until receiving a fresh fix',async()=>{
 const {attendanceLocation}=await import('../lib/attendance-location.ts');
 const old=Object.getOwnPropertyDescriptor(navigator,'geolocation');
 let cleared=false;
 try{
 Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition(cb){const coords={latitude:30,longitude:31,accuracy:5};cb({coords,timestamp:stamp});cb({coords,timestamp:stamp+1});return 17},clearWatch(n){cleared=n===17}}});
 const stamp=Date.now()-500;
 const fix=await attendanceLocation(new AbortController().signal,stamp);
 assert.equal(fix.timestamp,stamp+1);assert.ok(cleared)
 }finally{if(old)Object.defineProperty(navigator,'geolocation',old);else delete navigator.geolocation}
});
