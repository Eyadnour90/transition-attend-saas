// Dedicated Hodoory project only. Credentials arrive over hidden stdin and remain in memory.
// Fictional seeded Auth accounts; does not test signup SMTP or send recovery emails.
import{createClient}from'@supabase/supabase-js';import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const raw=await new Promise(resolve=>{let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>resolve(s))});let cfg;try{cfg=JSON.parse(raw)}catch{console.error('QA_CONFIG_PARSE_FAILED');process.exit(1)}
const config=JSON.parse(await readFile(new URL('../.github/production-public.json',import.meta.url),'utf8'));
assert.equal(config.NEXT_PUBLIC_SUPABASE_URL,'https://pemnpcomfhlbflxkaiur.supabase.co');assert(/^qa-live-20261103-[a-f0-9]{8}$/.test(cfg.marker));assert(cfg.users.every(u=>u.email.startsWith(cfg.marker+'-')&&u.email.endsWith('@example.invalid')));
const phase=process.argv[2],reportPath=process.argv[3],report={phase,marker:cfg.marker,scope:'Real Auth password sessions and hosted HTTPS RPCs using disposable fictional seeded identities. No SMTP delivery, real customers or real money.',checks:[],companies:cfg.companies||[]};
const clients=new Map(),sessions=new Map();
const client=()=>createClient(config.NEXT_PUBLIC_SUPABASE_URL,config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)})}});
const check=(name,ok)=>{assert(ok,name);report.checks.push({name,passed:true})};
const rpc=async(c,name,args={})=>{const r=await c.rpc(name,args);if(r.error)throw Error(name+': '+r.error.message);return r.data};
const command=(c,t,body,key=crypto.randomUUID())=>rpc(c,'attend_command',{p_tenant:t,p_request:key,p_body:body});
const workspace=(c,t)=>rpc(c,'attend_workspace',{p_tenant:t,p_month:null});
async function denied(name,fn,pattern=/FORBIDDEN|permission denied|PLAN_LIMIT/){try{await fn()}catch(e){check(name,pattern.test(e.message));return}throw Error('DENIAL_MISSING '+name)}
async function login(u){const c=client(),r=await c.auth.signInWithPassword({email:u.email,password:cfg.password});if(r.error||!r.data.session)throw Error('AUTH_LOGIN_FAILED '+u.label+': '+r.error?.message);check('password login '+u.label,r.data.user.id===u.id);console.log('QA_AUTH_LOGIN '+u.label);clients.set(u.label,c);sessions.set(u.label,r.data.session);return c}
try{
 for(const u of cfg.users.filter(u=>!['refresh','expiry','expired-media','realtime','clock'].includes(phase)||u.label.endsWith('-owner')||phase==='realtime'&&u.label==='pre-employee'))await login(u);
 if(phase==='onboard'){
  for(const[short,plan]of[['std','standard'],['pre','premium']]){const c=clients.get(short+'-owner'),tenant=await rpc(c,'hodoory_start',{p_profile:{name:'Fictional QA Owner',company:cfg.marker+' '+plan,address:'Fictional QA street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan,paymentMethod:'card',consent:true}});report.companies.push({short,plan,id:tenant});check('onboarding '+plan,typeof tenant==='string');const s=await workspace(c,tenant);check('pending verification blocks company '+plan,s.company.billingStatus==='pending_verification');}
 }
 if(phase==='exercise'){
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const f of cfg.companies){const owner=clients.get(f.short+'-owner'),initial=await workspace(owner,f.id),branch=initial.branches[0].id;f.branch=branch;f.staff=[];
   check('trial activated '+f.plan,initial.company.billingStatus==='trial');
   await command(owner,f.id,{type:'policy.save',policy:{...initial.company.policy,effectiveFrom:today,weekdays:[0,1,2,3,4,5,6]}});
   for(const[role,suffix]of[['manager','manager'],['hr','hr'],['employee','employee']]){const u=cfg.users.find(u=>u.label===f.short+'-'+suffix),id=crypto.randomUUID();await command(owner,f.id,{type:'employee.save',id,name:'QA '+role,email:u.email,role,branchId:branch,title:'QA '+role,salary:12000,leaveBalance:21,permissionBalance:4,active:true});await rpc(clients.get(u.label),'hodoory_employee_claim',{p_tenant:f.id,p_name:'QA '+role});f.staff.push({role,id,label:u.label});check('claim '+f.plan+' '+role,true);}
   const worker=f.staff.find(x=>x.role==='employee'),manager=f.staff.find(x=>x.role==='manager'),hr=f.staff.find(x=>x.role==='hr');
   for(const p of f.staff){const c=clients.get(p.label),s=await workspace(c,f.id);check('current role '+p.label,s.me.role===p.role);await command(owner,f.id,{type:'attendance.manual',employeeId:p.id,day:today,inTime:'09:35',outTime:'17:00',reason:'Fictional hosted attendance QA'});const after=await workspace(c,f.id);check('attendance deduction applies '+p.label,after.records.some(r=>r.employeeId===p.id&&r.deduction>0));}
   const own=await workspace(clients.get(worker.label),f.id);check('employee sees self only '+f.plan,own.employees.length===1&&own.employees[0].id===worker.id);
   const man=await workspace(clients.get(manager.label),f.id);check('manager peer salary redacted '+f.plan,man.employees.filter(e=>e.id!==manager.id).every(e=>!Object.hasOwn(e,'salary')));
   const hs=await workspace(clients.get(hr.label),f.id);check('HR sees full roster '+f.plan,hs.employees.length===4&&hs.employees.every(e=>Object.hasOwn(e,'salary')));
   await denied('employee cannot edit branding '+f.plan,()=>command(clients.get(worker.label),f.id,{type:'company.save',name:'Unauthorized QA',theme:'red',logo:''}));
   await denied('outsider cannot read company '+f.plan,()=>workspace(clients.get('outsider'),f.id));
   const record=(await workspace(owner,f.id)).records.find(r=>r.employeeId===worker.id),requested=await command(clients.get(manager.label),f.id,{type:'waiver.request',recordId:record.id,reason:'Hosted QA waiver'});
   check('manager request needs HR '+f.plan,requested.status==='pending_hr');
   await command(clients.get(hr.label),f.id,{type:'waiver.review',id:requested.id,approve:true,reason:'QA HR preliminary'});check('HR approval preserves deduction '+f.plan,(await workspace(owner,f.id)).records.find(r=>r.id===record.id).waived===false);
   await command(owner,f.id,{type:'waiver.review',id:requested.id,approve:true,reason:'QA CEO final'});check('CEO final waiver '+f.plan,(await workspace(owner,f.id)).records.find(r=>r.id===record.id).waived===true);
   const nonce=crypto.randomUUID(),bonus={type:'adjustment.add',employeeId:worker.id,month:today.slice(0,7),kind:'bonus',mode:'cash',value:125.5,reason:'QA hosted duplicate guard'};await command(owner,f.id,bonus,nonce);await command(owner,f.id,bonus,nonce);check('one bonus after replay '+f.plan,(await workspace(owner,f.id)).adjustments.filter(a=>a.reason===bonus.reason).length===1);
   const view=(await workspace(owner,f.id)).employees.find(e=>e.id===worker.id);await command(owner,f.id,{type:'employee.save',...view,salary:13000,expectedEmployee:view});await denied('stale salary edit '+f.plan,()=>command(owner,f.id,{type:'employee.save',...view,salary:14000,expectedEmployee:view}),/STALE_EMPLOYEE/);
  }
  for(const a of cfg.companies){const b=cfg.companies.find(x=>x.id!==a.id);await denied('foreign owner read '+a.plan,()=>workspace(clients.get(a.short+'-owner'),b.id));await denied('foreign employee write '+a.plan,()=>command(clients.get(a.short+'-employee'),b.id,{type:'month.close',month:today.slice(0,7),reason:'QA denied'}));}
  // Bounded, real authenticated transport. Measures this fixture only, not Free capacity.
  for(const concurrency of[1,3,6]){const timings=[],errors=[],started=performance.now();let next=0;await Promise.all(Array.from({length:concurrency},async()=>{while(next<24){const i=next++,f=cfg.companies[i%2],person=i%3===0?'employee':i%3===1?'hr':'owner',tick=performance.now();try{const s=await workspace(clients.get(f.short+'-'+person),f.id);assert.equal(s.company.id,f.id);timings.push(performance.now()-tick)}catch(e){errors.push(e.message)}}}));check('authenticated HTTP concurrency '+concurrency,errors.length===0);timings.sort((a,b)=>a-b);report.pressure??=[];report.pressure.push({concurrency,requests:24,p95Ms:timings[Math.ceil(timings.length*.95)-1],elapsedMs:performance.now()-started,unexpectedErrors:errors.length});}
 }
 if(phase==='storage'){
  const images=JSON.parse(await readFile(new URL('../tests/helpers/image-fixtures.json',import.meta.url),'utf8')),bytes=Uint8Array.from(Buffer.from(images.jpeg,'base64'));report.media=[];
  const upload=async(c,f,person,kind='in',data=bytes,mime='image/jpeg')=>{const body=new FormData();body.set('tenantId',f.id);body.set('kind',kind);body.set('employeeId',person.id);body.set('file',new Blob([data],{type:mime}),'qa-file.'+(mime==='image/jpeg'?'jpg':'png'));const r=await c.functions.invoke('attendance-media',{body});if(r.error){let code='';try{code=(await r.error.context.json()).error}catch{}throw Error('MEDIA '+code)}return r.data};
  const premium=cfg.companies.find(f=>f.plan==='premium'),standard=cfg.companies.find(f=>f.plan==='standard');
  for(const f of cfg.companies){const snap=await workspace(clients.get(f.short+'-owner'),f.id);f.staff=snap.employees.filter(e=>e.role!=='owner').map(e=>({id:e.id,role:e.role,label:f.short+'-'+e.role}));}
  const person=premium.staff.find(p=>p.role==='employee'),worker=clients.get(person.label);
  for(const[f,who]of[[standard,standard.staff.find(p=>p.role==='employee')]])await denied('Standard cannot upload attendance',()=>upload(clients.get(who.label),f,who),/MEDIA FORBIDDEN/);
  await denied('worker cannot upload logo',()=>upload(worker,premium,person,'logo'),/MEDIA FORBIDDEN/);
  await denied('foreign tenant cannot upload photo',()=>upload(worker,standard,person),/MEDIA FORBIDDEN/);
  await denied('fake JPEG rejected',()=>upload(worker,premium,person,'in',new TextEncoder().encode('<html>Fake JPEG payload data</html>')),/MEDIA INVALID_IMAGE/);
  const started=performance.now();const batch=await Promise.all(premium.staff.flatMap(p=>Array.from({length:3},()=>upload(clients.get(p.label),premium,p))));
  for(const m of batch)report.media.push({...m,bucket:'attend-attendance'});check('9 actual attendance JPEG uploads',batch.length===9);report.uploadMs=performance.now()-started;
  const sample=batch[0],owner=clients.get('pre-owner'),other=clients.get('std-owner');const read=await owner.storage.from('attend-attendance').download(sample.path);check('owner reads real private image',!read.error&&read.data.size===bytes.length);const foreign=await other.storage.from('attend-attendance').download(sample.path);check('foreign owner cannot download private image',!!foreign.error);
  const session=sessions.get('pre-owner');const raw=await fetch(config.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/object/authenticated/attend-attendance/'+sample.path,{headers:{apikey:config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY},signal:AbortSignal.timeout(20000)});check('anonymous cannot read photo',!raw.ok);
  for(const f of cfg.companies){const p=f.staff.find(p=>p.role==='employee'),c=clients.get(p.label),m=await upload(c,f,p,'support');report.media.push({...m,bucket:'attend-support'});const ticket=await command(c,f.id,{type:'support.send',subject:'Disposable QA support attachment',body:'Fictional QA message; please ignore.',attachmentId:m.id});check('support attachment linked '+f.plan,!!ticket.id);const own=await c.storage.from('attend-support').download(m.path);check('creator reads support attachment '+f.plan,!own.error&&own.data.size===bytes.length);}
 }
 if(phase==='expired-media'){
  for(const m of cfg.media){const f=cfg.companies.find(f=>m.path.startsWith(f.id+'/')),c=clients.get(f.short+'-owner'),r=await c.storage.from(m.bucket).download(m.path);check('expired media denied '+m.id,!!r.error);}
 }
 if(phase==='expiry'){
  const f=cfg.companies.find(f=>f.plan==='premium'),c=clients.get('pre-owner'),s=await workspace(c,f.id);check('expired trial workspace marked blocked',s.company.billingStatus==='trial'&&Date.parse(s.company.expiresAt)<Date.now());
  const images=JSON.parse(await readFile(new URL('../tests/helpers/image-fixtures.json',import.meta.url),'utf8')),form=new FormData();form.set('tenantId',f.id);form.set('kind','in');form.set('employeeId',s.me.employeeId);form.set('file',new Blob([Buffer.from(images.jpeg,'base64')],{type:'image/jpeg'}),'qa-expired.jpg');const r=await c.functions.invoke('attendance-media',{body:form});let body={};try{body=await r.error.context.json()}catch{}report.mediaBlock={status:r.error?.context?.status,error:body.error};check('expired trial photo rejected before storage',r.error?.context?.status===403&&body.error==='SUBSCRIPTION_BLOCKED');
 }
 if(phase==='realtime'){
  const f=cfg.companies.find(f=>f.plan==='premium'),owner=clients.get('pre-owner'),employee=clients.get('pre-employee'),foreign=clients.get('std-owner');await employee.realtime.setAuth(sessions.get('pre-employee').access_token);await foreign.realtime.setAuth(sessions.get('std-owner').access_token);
  let resolveChanged;const changed=new Promise(resolve=>resolveChanged=resolve);const own=employee.channel('hodoory:'+f.id,{config:{private:true}}).on('broadcast',{event:'changed'},()=>resolveChanged(true));
  const subscribe=channel=>new Promise(resolve=>{const timer=setTimeout(()=>resolve('TIMEOUT'),15000);channel.subscribe(status=>{if(['SUBSCRIBED','CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){clearTimeout(timer);resolve(status)}})});
  const ownStatus=await subscribe(own);report.realtime={ownStatus};check('private realtime subscription',ownStatus==='SUBSCRIBED');const deniedChannel=foreign.channel('hodoory:'+f.id,{config:{private:true}});const foreignStatus=await subscribe(deniedChannel);report.realtime.foreignStatus=foreignStatus;check('foreign realtime subscription denied',foreignStatus==='CHANNEL_ERROR');
  const s=await workspace(owner,f.id);await command(owner,f.id,{type:'company.save',name:s.company.name,theme:s.company.theme,logo:s.company.logo||''});const delivery=await Promise.race([changed,new Promise(resolve=>setTimeout(()=>resolve(false),15000))]);check('authenticated realtime broadcast delivered',delivery===true);await employee.removeAllChannels();await foreign.removeAllChannels();
 }
 if(phase==='revocation'){
  const f=cfg.companies.find(f=>f.plan==='premium'),owner=clients.get('pre-owner'),worker=clients.get('pre-employee'),hr=clients.get('pre-hr'),outsider=client();const wrong=await outsider.auth.signInWithPassword({email:cfg.users.find(u=>u.label==='outsider').email,password:crypto.randomUUID()});check('wrong password rejected',wrong.error?.code==='invalid_credentials');
  const original=await workspace(owner,f.id),employee=original.employees.find(e=>e.role==='employee'),hrEmployee=original.employees.find(e=>e.role==='hr'),manager=original.employees.find(e=>e.role==='manager');
  await command(owner,f.id,{type:'employee.save',...hrEmployee,canWaiveDeductions:true,expectedEmployee:hrEmployee});const managerRecord=original.records.find(r=>r.employeeId===manager.id);await command(hr,f.id,{type:'attendance.waive',id:managerRecord.id,reason:'QA temporary CEO-delegated permission'});check('delegated HR direct waiver works',(await workspace(owner,f.id)).records.find(r=>r.id===managerRecord.id).waived===true);
  const updatedHR=(await workspace(owner,f.id)).employees.find(e=>e.id===hrEmployee.id);await command(owner,f.id,{type:'employee.save',...updatedHR,canWaiveDeductions:false,expectedEmployee:updatedHR});await denied('revoked HR direct waiver rejected',()=>command(hr,f.id,{type:'attendance.waive',id:original.records.find(r=>r.employeeId===hrEmployee.id).id,reason:'QA revoked permission'}));
  check('employee has access before disable',(await workspace(worker,f.id)).me.employeeId===employee.id);await command(owner,f.id,{type:'employee.save',...employee,active:false,expectedEmployee:employee});await denied('existing signed session loses disabled employee access',()=>workspace(worker,f.id));
  const current=(await workspace(owner,f.id)).employees.find(e=>e.id===employee.id);await command(owner,f.id,{type:'employee.save',...current,active:true,expectedEmployee:current});check('reactivated employee regains own scope',(await workspace(worker,f.id)).employees.length===1);
 }
 if(phase==='clock'){
  const f=cfg.companies.find(f=>f.plan==='premium'),c=clients.get('pre-owner'),s=await workspace(c,f.id),branch=s.branches.find(b=>b.id===s.employees.find(e=>e.id===s.me.employeeId).branchId),images=JSON.parse(await readFile(new URL('../tests/helpers/image-fixtures.json',import.meta.url),'utf8'));report.media=[];
  const photo=async kind=>{const form=new FormData();form.set('tenantId',f.id);form.set('kind',kind);form.set('employeeId',s.me.employeeId);form.set('file',new Blob([Buffer.from(images.jpeg,'base64')],{type:'image/jpeg'}),'qa-synthetic.jpg');const r=await c.functions.invoke('attendance-media',{body:form});if(r.error)throw Error('CLOCK_MEDIA_UPLOAD');report.media.push({...r.data,bucket:'attend-attendance'});return r.data};
  const inside=()=>({latitude:branch.lat,longitude:branch.lng,accuracy:5,timestamp:Date.now()}),first=await photo('in');
  await denied('outside geofence rejected without consuming photo',()=>command(c,f.id,{type:'attendance.clock',employeeId:s.me.employeeId,action:'in',mediaId:first.id,position:{...inside(),latitude:branch.lat+1}}),/OUTSIDE_BRANCH/);
  await command(c,f.id,{type:'attendance.clock',employeeId:s.me.employeeId,action:'in',mediaId:first.id,position:inside()});check('authenticated photo check-in with synthetic in-range coordinates',true);
  await denied('used check-in photo cannot be reused',()=>command(c,f.id,{type:'attendance.clock',employeeId:s.me.employeeId,action:'in',mediaId:first.id,position:inside()}),/LIVE_PHOTO_REQUIRED|ALREADY_CHECKED_IN/);
  const second=await photo('out');await command(c,f.id,{type:'attendance.clock',employeeId:s.me.employeeId,action:'out',mediaId:second.id,position:inside()});const updated=await workspace(c,f.id),record=updated.records.find(r=>r.employeeId===s.me.employeeId&&r.day===new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));check('check-out stored on same attendance record',!!record.inTime&&!!record.outTime);report.syntheticLocation=true;report.cameraHardware=false;
 }
 if(phase==='refresh'){
  for(const f of cfg.companies){const label=f.short+'-owner',c=clients.get(label),r=await c.auth.refreshSession();check('refresh token '+label,!r.error&&r.data.user.id===cfg.users.find(u=>u.label===label).id);check('workspace after refresh '+label,(await workspace(c,f.id)).company.id===f.id);}
 }
 if(phase==='logout'){
  for(const u of cfg.users){const c=clients.get(u.label),r=await c.auth.signOut({scope:'global'});check('global logout '+u.label,!r.error);const current=await c.auth.getSession();check('local session cleared '+u.label,current.data.session===null);const token=sessions.get(u.label).refresh_token;const fresh=client(),attempt=await fresh.auth.refreshSession({refresh_token:token});check('signed out refresh token rejected '+u.label,!!attempt.error);}
 }
 report.passed=true;
}catch(e){report.passed=false;report.error=String(e.message).slice(0,400);process.exitCode=1}
finally{if(reportPath)await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));for(const c of clients.values())c.auth.stopAutoRefresh();process.exit(process.exitCode||0)}
