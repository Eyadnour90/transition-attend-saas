// Creates a disposable QA company on PRODUCTION for the live click-through (qa-live.yml):
// an owner, HR, a branch manager and an employee with emails qa-live-<role>-<run>@hodoory.test.
// The company is marked exempt (no billing, no 90-day purge) and payload.qa=true. Remove it with cleanup.mjs
// only after Eyad approves. The password comes from the runner (QA_PASSWORD) and is never printed.
import pg from '../qa-ui/node_modules/pg/lib/index.js';
import {writeFile} from 'node:fs/promises';
const run=process.env.GITHUB_RUN_ID||String(Date.now()),password=process.env.QA_PASSWORD,out=process.env.QA_FIXTURE;
if(!password||!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/\d/.test(password)||!/[^A-Za-z0-9]/.test(password)||password.length<10)throw Error('QA_PASSWORD');
const db=new pg.Client({connectionString:process.env.SUPABASE_DB_URL});await db.connect();
const users={};
async function account(role,name){
 const email=`qa-live-${role}-${run}@hodoory.test`;
 const r=await db.query(`insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
  values('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated',$1,extensions.crypt($2,extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('display_name',$3::text,'qa',true),now(),now(),'','','','') returning id`,[email,password,name]);
 const id=r.rows[0].id;
 await db.query(`insert into auth.identities(id,user_id,provider_id,identity_data,provider,last_sign_in_at,created_at,updated_at) values(gen_random_uuid(),$1::uuid,$1::text,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now(),now())`,[id,email]);
 const s=(await db.query(`insert into auth.sessions(id,user_id,created_at,updated_at) values(gen_random_uuid(),$1::uuid,now(),now()) returning id`,[id])).rows[0].id;
 return users[role]={id,email,name,session:s};
}
async function as(u,sql,args=[]){
 await db.query('begin');
 try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:u.id,role:'authenticated',session_id:u.session,email:u.email})]);
  const r=await db.query(sql,args);await db.query('commit');return r.rows[0]?.r}
 catch(e){await db.query('rollback');throw e}
}
try{
 // Re-run on an existing QA company: give its qa-live accounts the new runner password.
 if(process.env.QA_TENANT){
  const t=process.env.QA_TENANT,c=(await db.query(`select payload->>'name' name,payload->>'qa' qa from attend_private.tenants where id=$1`,[t])).rows[0];
  if(!c||c.qa!=='true'||!/^QA Live /.test(c.name))throw Error('NOT_A_QA_COMPANY');
  const rows=(await db.query(`select m.role,u.id,u.email,coalesce(e.payload->>'name','') name from attend_private.members m join auth.users u on u.id=m.user_id left join attend_private.employees e on e.id=m.employee_id where m.tenant_id=$1`,[t])).rows;
  if(rows.some(r=>!/^qa-live-[a-z]+-\d+@hodoory\.test$/.test(r.email)))throw Error('UNEXPECTED_ACCOUNT');
  for(const r of rows)await db.query(`update auth.users set encrypted_password=extensions.crypt($2,extensions.gen_salt('bf')),updated_at=now() where id=$1`,[r.id,password]);
  const by=Object.fromEntries(rows.map(r=>[r.role,{email:r.email,name:r.name}]));
  await writeFile(out,JSON.stringify({tenant:t,run,base:process.env.QA_BASE||'https://app.hodoory.com',users:by}),{mode:0o600});
  console.log('QA company reused: '+t);process.exit(0);
 }
 const owner=await account('owner','QA Live Owner');
 const t=await as(owner,`select public.hodoory_start($1) r`,[{name:owner.name,company:'QA Live '+run,address:'QA test street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan:'premium',paymentMethod:'card',consent:true,termsAccepted:true,termsVersion:'2026-12-10.1',termsLanguage:'ar'}]);
 await db.query(`update attend_private.tenants set payload=payload||jsonb_build_object('billingStatus','exempt','expiresAt','2099-12-31T23:59:59Z','setupDone',true,'qa',true) where id=$1`,[t]);
 const w=await as(owner,`select public.attend_workspace($1,null) r`,[t]);
 const branch=w.branches[0].id;
 const command=body=>as(owner,`select public.attend_command($1,gen_random_uuid(),$2) r`,[t,body]);
 for(const [role,name,extra] of [['hr','QA Live HR',{canManageEmployeeFiles:true,canApproveRequests:true,canManageHrDesk:true,canManageSchedules:true,canManageEntitlements:true}],['manager','QA Live Manager',{}],['employee','QA Live Employee',{}]]){
  const u=await account(role,name),eid=(await db.query('select gen_random_uuid() id')).rows[0].id;
  await command({type:'employee.save',id:eid,name,email:u.email,role,branchId:branch,title:'QA '+role,salary:9000,leaveBalance:21,permissionBalance:4,active:true,...extra});
  await as(u,`select public.hodoory_employee_claim($1,$2) r`,[t,name]);u.employeeId=eid;
 }
 await writeFile(out,JSON.stringify({tenant:t,run,base:process.env.QA_BASE||'https://app.hodoory.com',users:Object.fromEntries(Object.entries(users).map(([k,v])=>[k,{email:v.email,name:v.name}]))}),{mode:0o600});
 console.log('QA company ready: '+t);
}finally{await db.end()}
