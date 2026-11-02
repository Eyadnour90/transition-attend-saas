// Local PostgreSQL/WASM query-plan comparison. No actual push sends or hosted rows.
import{currentDatabase}from'../tests/helpers/current-database.mjs';import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const path=process.argv[2];if(!path)throw Error('Pass a report path');
const db=await currentDatabase({skip:['queue-performance.sql']});
try{
 await db.exec(`begin;insert into attend_private.push_jobs(user_id,title,body,path,sent_at,attempts)select gen_random_uuid(),'Fictional QA','Not sent by this test','/',case when i<=100000 then now()else null end,case when i<=100000 then 1 else 0 end from generate_series(1,100020)i;analyze attend_private.push_jobs;`);
 const sql='select * from attend_private.push_jobs where sent_at is null and attempts<5 order by id limit 50';
 async function measure(){const plans=[];for(let i=0;i<5;i++){const row=(await db.query('explain (analyze,buffers,format json) '+sql)).rows[0];plans.push(row['QUERY PLAN'][0]);}const plan=plans.at(-1);return{executionMs:plans.map(x=>x['Execution Time']),plan:plan.Plan}}
 const before=await measure();await db.exec(await readFile(new URL('../supabase/queue-performance.sql',import.meta.url),'utf8'));const after=await measure();
 const rows=(await db.query(sql)).rows;assert.equal(rows.length,20);assert(rows.every(r=>r.sent_at===null&&r.attempts<5));
 assert(JSON.stringify(after.plan).includes('attend_push_jobs_pending'),'Expected partial queue index in plan');
 await db.exec('rollback');assert.equal((await db.query('select count(*)::int n from attend_private.push_jobs')).rows[0].n,0);
 const result={scope:'Local SQL only; not notification transport or mobile delivery',deliveredRows:100000,pendingRows:20,before,after};await writeFile(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await db.close()}
