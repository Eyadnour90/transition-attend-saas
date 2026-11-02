import {currentDatabase} from './current-database.mjs';
export {currentDatabase};
export const uid=()=>crypto.randomUUID();
export function harness(db){
 const as=async(user,fn,role='authenticated')=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('set role '+role);try{return await fn()}finally{await db.exec('reset role')}};
 const rpc=async(name,args=[])=>(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')})result`,args)).rows[0].result;
 const command=(f,body,user=f.owner,key=uid())=>as(user,()=>rpc('attend_command',[f.tenant,key,body]));
 const snapshot=(f,user=f.owner,month=f.month)=>as(user,()=>rpc('attend_workspace',[f.tenant,month]));
 const identity=async()=>{const id=uid();await db.query('insert into auth.users(id,email,email_confirmed_at)values($1,$2,now())',[id,id+'@example.invalid']);return id};
 const fixture=async(plan='premium')=>{const owner=await identity(),tenant=await as(owner,()=>rpc('hodoory_start',[{name:'QA owner',company:'Isolated seven-round QA',address:'Fictional QA street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan,paymentMethod:'card',consent:true}]));await as(owner,()=>rpc('hodoory_worker',['trial.activate',{tenantId:tenant,providerReference:'qa-local-no-card'}]),'service_role');const today=(await db.query("select (now()at time zone 'Africa/Cairo')::date::text d")).rows[0].d,f={owner,tenant,today,month:today.slice(0,7)};const s=await snapshot(f);f.branch=s.branches[0].id;f.employee=s.employees[0].id;f.policy={...s.company.policy,effectiveFrom:today,weekdays:[0,1,2,3,4,5,6]};await command(f,{type:'policy.save',policy:f.policy});return f};
 const member=async(f,role='employee',branch=f.branch)=>{const user=await identity(),id=uid(),body={type:'employee.save',id,name:'QA '+role,email:user+'@example.invalid',role,branchId:branch,title:'QA',salary:12000,leaveBalance:21,permissionBalance:4,active:true};await command(f,body);await as(user,()=>rpc('hodoory_employee_claim',[f.tenant,'QA '+role]));return{user,id,body}};
 return{as,rpc,command,snapshot,identity,fixture,member};
}
