// Complete-current-schema functional scale test. Local PostgreSQL/WASM, not hosted capacity.
import{currentDatabase}from'../tests/helpers/current-database.mjs';import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
const reportPath=process.argv[2];if(!reportPath)throw Error('Pass a report path');
const stages=(process.argv[3]||'20,50,100').split(',').map(Number);
assert(stages.length&&stages.length<=5&&stages.every(n=>Number.isInteger(n)&&n>=2&&n<=2000&&n%2===0),'Even company counts between 2 and 2000 required');
const db=await currentDatabase(),reports=[];try{
 const source=await readFile(new URL('../tests/qa-20-companies.sql',import.meta.url),'utf8');
 for(const count of stages){
  const mode=count>100?'neighbors':'full';
  const sql=source.replace('begin;',`begin;select set_config('hodoory.qa_company_count','${count}',true);select set_config('hodoory.qa_isolation_mode','${mode}',true);`).replace("statement_timeout='55s'","statement_timeout='600s'");
  const results=await db.exec(sql),report=results.flatMap(x=>x.rows).find(x=>x.report)?.report;
  assert.equal(report.companies,count);assert.equal(report.employeeRows,count*65);assert.equal(report.syntheticUsers,count*4+3);
  assert.equal((await db.query('select count(*)::int n from attend_private.tenants')).rows[0].n,0);
  reports.push(report);await writeFile(reportPath,JSON.stringify({scope:'Local functional scale only; no real Auth, HTTP, storage or multiple DB connections',stages:reports},null,2)+'\n');console.log('PROGRESSIVE_STAGE '+JSON.stringify(report));
 }
}finally{await db.close()}
