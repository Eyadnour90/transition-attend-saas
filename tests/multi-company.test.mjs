import test from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';
import{currentDatabase}from'./helpers/current-database.mjs';
test('20 company journeys use the complete current schema and enforce every tenant/role boundary',async()=>{
 const db=await currentDatabase();try{const result=await db.exec(await readFile(new URL('./qa-20-companies.sql',import.meta.url),'utf8'));const report=result.flatMap(x=>x.rows).find(x=>x.report)?.report;assert.equal(report.companies,20);assert.equal(report.employeeRows,1300);assert(report.checks>1900);console.log('QA20_RESULT '+JSON.stringify(report));const remaining=(await db.query('select count(*)::int n from attend_private.tenants')).rows[0].n;assert.equal(remaining,0)}finally{await db.close()}
});
