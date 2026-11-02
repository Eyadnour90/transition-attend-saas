import{test}from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{currentDatabase}from'./helpers/current-database.mjs';
test('the dispatch worker returns only retryable pending jobs, ordered and bounded at fifty',async()=>{
 const db=await currentDatabase();try{
 await db.exec(`insert into attend_private.push_jobs(user_id,title,body,sent_at,attempts)select gen_random_uuid(),'QA','Fictional queue',case when i<=1000 then now()else null end,case when i>1060 then 5 else 0 end from generate_series(1,1070)i;set role service_role;`);
 const jobs=(await db.query("select public.attend_service('push.jobs','{}') result")).rows[0].result;
 assert.equal(jobs.length,50);assert.equal(jobs[0].id,1001);assert.equal(jobs.at(-1).id,1050);assert(jobs.every(j=>j.sent_at===null&&j.attempts<5));
 await db.exec('reset role;set role authenticated');await assert.rejects(db.query("select public.attend_service('push.jobs','{}')"),/permission denied/);await db.exec('reset role');
 const plan=(await db.query("explain(format json)select *from attend_private.push_jobs where sent_at is null and attempts<5 order by id limit 50")).rows[0]['QUERY PLAN'];assert(JSON.stringify(plan).includes('attend_push_jobs_pending'));
 }finally{await db.close()}
});
test('the data-volume SQL benchmark keeps months and tenant roles separate and rolls back its fixtures',async()=>{
 const db=await currentDatabase();try{
 const sql=(await readFile(new URL('./qa-volume.sql',import.meta.url),'utf8')).replace('begin;',"begin;select set_config('hodoory.qa_volume_count','2',true);");
 const result=await db.exec(sql),report=result.flatMap(r=>r.rows).find(r=>r.report)?.report;
 assert.equal(report.companies,2);assert.equal(report.employees,130);assert.equal(report.historyRows,3344);assert.equal(report.checks,12);assert.equal(report.historyMonths,12);
 assert.equal((await db.query('select count(*)::int n from attend_private.tenants')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,0);
 }finally{await db.close()}
});
