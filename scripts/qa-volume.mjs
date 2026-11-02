// Local data-volume stages. For hosted operator runs, use the same BEGIN/ROLLBACK SQL directly.
import{currentDatabase}from'../tests/helpers/current-database.mjs';import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const path=process.argv[2];if(!path)throw Error('Pass a report path');
const stages=(process.argv[3]||'200,500').split(',').map(Number),days=Number(process.argv[4]||22);
assert(stages.length<=5&&stages.every(n=>Number.isInteger(n)&&n>=2&&n<=2000&&n%2===0));assert(Number.isInteger(days)&&days>=1&&days<=22);
const db=await currentDatabase(),reports=[];try{
 const source=await readFile(new URL('../tests/qa-volume.sql',import.meta.url),'utf8');
 for(const count of stages){
  const sql=source.replace('begin;',`begin;select set_config('hodoory.qa_volume_count','${count}',true);select set_config('hodoory.qa_history_days','${days}',true);`).replace("statement_timeout='55s'","statement_timeout='180s'");
  const result=await db.exec(sql),report=result.flatMap(r=>r.rows).find(r=>r.report)?.report;
  assert.equal(report.companies,count);assert.equal(report.employees,count*65);assert.equal(report.historyRows,count*12*days+2816);
  assert.equal((await db.query('select count(*)::int n from attend_private.tenants')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,0);
  reports.push(report);await writeFile(path,JSON.stringify({scope:'Local bulk-volume SQL with role simulation only; no HTTP/Auth/devices',stages:reports},null,2)+'\n');console.log(JSON.stringify(report));
 }
}finally{await db.close()}
