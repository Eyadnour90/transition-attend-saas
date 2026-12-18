// Only the ephemeral restored loopback clone. Never accept an external URL.
import pg from 'pg';
import assert from 'node:assert/strict';
export async function attendanceBurst(db,url){
 if(url.hostname!=='127.0.0.1'||url.port!=='54322'||url.pathname!=='/hodoory_restore_drill'||!process.env.RUNNER_TEMP)throw Error('CLONE_ONLY');
 assert.equal((await db.query('select current_database() db')).rows[0].db,'hodoory_restore_drill');
 await db.query(`
 create temp table firms as select i,gen_random_uuid() t,gen_random_uuid() b from generate_series(0,159)i;
 create temp table staff as select j,i,t,b,gen_random_uuid() u,gen_random_uuid() e,gen_random_uuid() s from firms cross join generate_series(1,100)j;
 insert into attend_private.tenants(id,payload)select t,base.payload||jsonb_build_object('name','Burst '||i,'revision',0,'setupDone',true) from firms cross join lateral(select payload from attend_private.tenants where payload->>'plan'='premium' and payload->>'setupDone'='true' limit 1)base;
 insert into attend_private.branches(id,tenant_id,payload)select b,t,'{"name":"Test","lat":30,"lng":31,"radius":150}' from firms;
 insert into attend_private.policy_versions(tenant_id,effective_from,payload)select t,current_date-7,(a.payload->'policy')||'{"weekdays":[0,1,2,3,4,5,6]}'::jsonb from firms join attend_private.tenants a on a.id=t;
 insert into auth.users(id,email,email_confirmed_at)select u,u||'@example.invalid',now() from staff;
 insert into auth.sessions(id,user_id,created_at,updated_at)select s,u,now(),now() from staff;
 insert into attend_private.employees(id,tenant_id,payload)select e,t,jsonb_build_object('name','Burst','role','employee','email',u||'@example.invalid','active',true,'salary',10000,'branchId',b,'leaveBalance',21,'permissionBalance',4)from staff;
 insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)select t,u,e,'employee',b from staff;
 create function public.qa_loopback_punch(co uuid,person uuid,who uuid,sess uuid)returns void language plpgsql as $$
 declare photo uuid:=gen_random_uuid();
 begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'session_id',sess,'role','authenticated','aal','aal1')::text,true);
 perform set_config('request.jwt.claim.sub',who::text,true);
 insert into attend_private.media(id,tenant_id,user_id,employee_id,object_path,kind,expires_at)values(photo,co,who,person,'synthetic/'||photo||'.jpg','in',now()+interval '72 hours');
 perform public.attend_command(co,gen_random_uuid(),jsonb_build_object('type','attendance.clock','employeeId',person,'action','in','mediaId',photo,'position',jsonb_build_object('latitude',30,'longitude',31,'accuracy',3,'timestamp',extract(epoch from now())*1000)));
 end$$;`);
 const pool=new pg.Pool({connectionString:url.href,max:20});
 try{
 let offset=0;
 for(const size of [1000,5000,10000]){
 const {rows}=await db.query('select * from staff where i>=$1 and i<$2 order by j,i',[offset,offset+size/100]);
 assert.equal(rows.length,size);const start=performance.now(),times=[];let index=0;
 await Promise.all(Array.from({length:20},async()=>{while(index<rows.length){
 const {t,e,u,s}=rows[index++],begin=performance.now();
 await pool.query('select public.qa_loopback_punch($1,$2,$3,$4)',[t,e,u,s]);times.push(performance.now()-begin);
 }}));
 const ms=performance.now()-start;times.sort((a,b)=>a-b);
 const result=(await db.query('select count(*) n,count(distinct employee_id) employees from attend_private.records r join firms on t=r.tenant_id where i>=$1 and i<$2 and r.payload->>\'inTime\'<>\'\'',[offset,offset+size/100])).rows[0];
 assert.equal(+result.n,size);assert.equal(+result.employees,size);
 console.log('BURST_VERIFIED',JSON.stringify({size,connections:20,seconds:ms/1000,perSecond:size*1000/ms,p95:times[Math.floor(size*.95)]}));offset+=size/100;
 }
 }finally{await pool.end()}
}
