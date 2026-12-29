import{readFile,writeFile,mkdir}from'node:fs/promises';import{resolve,join}from'node:path';import pg from'pg';import{createClient}from'@supabase/supabase-js';import{SCHEMA_FILES}from'../../tests/helpers/schema-bootstrap.mjs';
const work=process.env.HODOORY_UI_WORKDIR;if(!work)throw Error('LOCAL_STACK_REQUIRED');const cfg=JSON.parse(await readFile(join(work,'status.json'),'utf8')),url=cfg.API_URL||cfg.api_url,anon=cfg.ANON_KEY||cfg.anon_key||cfg.PUBLISHABLE_KEY,secret=cfg.SERVICE_ROLE_KEY||cfg.service_role_key||cfg.SECRET_KEY,dbUrl=cfg.DB_URL||cfg.db_url;
for(const address of[url,dbUrl])if(!address||!['127.0.0.1','localhost'].includes(new URL(address).hostname))throw Error('LOOPBACK_ONLY');if(new URL(url).port!=='54321'||new URL(dbUrl).port!=='54322'||!anon||!secret)throw Error('ISOLATED_CONFIG_INVALID');
for(const value of[anon,secret,dbUrl])console.log('::add-mask::'+value);
const db=new pg.Client({connectionString:dbUrl});await db.connect();
try{for(const file of [...SCHEMA_FILES,'device-policy.sql','delegated-review.sql','staff-controls.sql','phase-one.sql','phase-three.sql','attendance-completion.sql','payroll-v4.sql','ask-studio.sql']){try{await db.query(await readFile(new URL('../../supabase/'+file,import.meta.url),'utf8'))}catch(e){throw Error('REAL_SUPABASE_SCHEMA '+file+': '+e.message)}}await db.query("notify pgrst,'reload schema'");}catch(e){await db.end();throw e}
const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}}),client=()=>createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}}),password='QA-'+crypto.randomUUID()+'-aA9!';console.log('::add-mask::'+password);
const rpc=async(c,name,args)=>{for(let i=0;i<12;i++){const r=await c.rpc(name,args);if(!r.error)return r.data;if(r.error.code==='PGRST202'){await new Promise(r=>setTimeout(r,500));continue}throw Error(name+': '+r.error.message)}throw Error('REST_SCHEMA_CACHE_TIMEOUT')};
const command=(c,t,body)=>rpc(c,'attend_command',{p_tenant:t,p_request:crypto.randomUUID(),p_body:body}),login=async(email)=>{const c=client(),r=await c.auth.signInWithPassword({email,password});if(r.error)throw Error('LOCAL_AUTH_LOGIN '+r.error.message);return c};
const account=async(label)=>{const email=label+'@example.invalid',r=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:label}});if(r.error)throw Error('LOCAL_AUTH_CREATE '+r.error.message);return{email,id:r.data.user.id,name:label}};
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),companies=[];
try{
for(let i=0;i<20;i++){
 const plan=i%2?'premium':'standard',name='UI '+plan+' '+String(i+1).padStart(2,'0'),owner=await account('ui-'+i+'-owner'),oc=await login(owner.email),id=await rpc(oc,'hodoory_start',{p_profile:{name:owner.name,company:name,address:'Fictional test street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan,paymentMethod:'card',consent:true}});
 await rpc(admin,'hodoory_worker',{p_action:'trial.activate',p_body:{tenantId:id,providerReference:'local-ui-fixture-NOT-a-payment'}});
 let state=await rpc(oc,'attend_workspace',{p_tenant:id,p_month:null}),branch=state.branches[0].id;owner.employeeId=state.me.employeeId;
 await command(oc,id,{type:'policy.save',policy:{...state.company.policy,weekdays:[0,1,2,3,4,5,6],effectiveFrom:today}});
 const f={id,name,plan,branch,owner,people:{}};
 for(const role of['hr','manager','employee','peer','readonlyhr']){
  const u=await account('ui-'+i+'-'+role),eid=crypto.randomUUID(),access=role==='readonlyhr'?'hr':role==='peer'?'employee':role;
  await command(oc,id,{type:'employee.save',id:eid,name:u.name,email:u.email,role:access,branchId:branch,title:'UI QA '+access,salary:12000,leaveBalance:21,permissionBalance:4,active:true,...(role==='hr'?{canManageEmployeeFiles:true,canApproveRequests:true,canManageHrDesk:plan==='premium',canManageSchedules:true,canManageEntitlements:true,canApproveLoans:plan==='premium',canDisburseLoans:plan==='premium'}:{})});
  const uc=await login(u.email);await rpc(uc,'hodoory_employee_claim',{p_tenant:id,p_name:u.name});u.employeeId=eid;f.people[role]=u;
 }
 await command(oc,id,{type:'attendance.manual',employeeId:f.people.employee.employeeId,day:today,inTime:'09:35',outTime:'17:00',reason:'Fictional UI baseline'});
 companies.push(f);if((i+1)%5===0)console.log('Seeded fictional companies: '+(i+1));
}
const capacity=companies[2],capacityOwner=await login(capacity.owner.email);for(let i=6;i<30;i++)await command(capacityOwner,capacity.id,{type:'employee.save',name:'Seat QA '+i,email:'seat-'+i+'@example.invalid',role:'employee',branchId:capacity.branch,title:'Seat QA',salary:1000,leaveBalance:21,permissionBalance:4,active:true});
await db.query("update attend_private.tenants set payload=payload||jsonb_build_object('billingStatus','active','expiresAt','2000-01-01T00:00:00Z')where id=$1",[companies[3].id]);
const inactive=companies[5],inactiveOwner=await login(inactive.owner.email),old=(await rpc(inactiveOwner,'attend_workspace',{p_tenant:inactive.id,p_month:null})).employees.find(e=>e.id===inactive.people.employee.employeeId);await command(inactiveOwner,inactive.id,{type:'employee.save',...old,active:false});
const newSubscriber=await account('ui-new-subscriber');await admin.auth.admin.updateUserById(newSubscriber.id,{app_metadata:{enrollment:'paymob_paid'}});
await writeFile(join(work,'fixtures.json'),JSON.stringify({newSubscriber,baseURL:'http://127.0.0.1:4173',supabaseURL:url,anonKey:anon,password,today,month:today.slice(0,7),companies}),{mode:0o600});
await writeFile(join(work,'public-env.json'),JSON.stringify({NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:anon,NEXT_PUBLIC_APP_ORIGIN:'http://127.0.0.1:4173'}),{mode:0o600});
await mkdir(resolve('ui-test-results'),{recursive:true});await writeFile(resolve('ui-test-results/environment.json'),JSON.stringify({scope:'Disposable local Supabase Auth + PostgreSQL + REST + Storage and the actual static Next.js application. No external email, real payments or customer data. Portal gateway identity replaces Cloudflare metadata only.',companies:20,employees:144,authAccounts:121,plans:['standard','premium']},null,2));
// Extra production enrollment migrations are intentionally applied after seeding:
// existing baseline fixtures predate the mandatory terms wrapper.
for(const file of ['payment-enrollment.sql','payment-failure-recovery.sql','payment-enrollment-invites.sql','terms-acceptance.sql'])await db.query(await readFile(new URL('../../supabase/'+file,import.meta.url),'utf8'));
// Production billing lifecycle (signup after payment, receipts, upgrade, saved card, cancel, special).
for(const file of (await (await import('node:fs/promises')).readdir(new URL('../../supabase/migrations/',import.meta.url))).filter(f=>/_billing_(lifecycle_tables|signup_after_payment|ledger_and_owner)\.sql$/.test(f)).sort())await db.query(await readFile(new URL('../../supabase/migrations/'+file,import.meta.url),'utf8'));
{const mig=n=>readFile(new URL('../../supabase/migrations/'+n,import.meta.url),'utf8');const growth=await mig('20261221170256_growth_analytics_and_visitor_chat.sql');const rate=growth.match(/create or replace function attend_private\.rate_hit[\s\S]*?end\$f\$;/);if(!rate)throw Error('RATE_HIT_NOT_FOUND');await db.query(rate[0]);await db.query(await mig('20261228160758_password_reset_links.sql'));await db.query(await mig('20261229115536_trial_ten_pounds.sql'));}
await db.query("select vault.create_secret($1,$2)",[JSON.stringify({mode:'test',integrationId:12345,publicKey:'egy_pk_test_fixture',secretKey:'egy_sk_test_fixture',hmac:'fictional-HMAC-test-fixture-only'}),'hodoory_paymob_test_v1']);
await db.query(`create table attend_private.qa_gateway_requests(id uuid primary key,order_id bigint not null,body jsonb not null);
 alter table attend_private.qa_gateway_requests enable row level security;
 revoke all on attend_private.qa_gateway_requests from public,anon,authenticated;
 create function public.qa_provider_capture(p_body jsonb,p_order bigint)returns void language sql security definer set search_path='' as $$insert into attend_private.qa_gateway_requests values((p_body->>'special_reference')::uuid,p_order,p_body)$$;
 revoke all on function public.qa_provider_capture(jsonb,bigint)from public,anon,authenticated;
 grant execute on function public.qa_provider_capture(jsonb,bigint)to service_role;notify pgrst,'reload schema';`);
await (await import("./health-check.mjs")).verify({companies,login,rpc});
console.log('Local Auth fixtures ready: 20 companies / 144 employees / 121 accounts.');
}finally{await db.end()}

