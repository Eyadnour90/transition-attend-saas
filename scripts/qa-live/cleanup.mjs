// Removes a QA company created by seed.mjs: every attend_private row of that tenant, its files records and
// the qa-live accounts. Refuses any company that is not payload.qa=true. Run only after Eyad approves.
import pg from '../qa-ui/node_modules/pg/lib/index.js';
const t=process.env.QA_TENANT;if(!/^[0-9a-f-]{36}$/.test(t||''))throw Error('QA_TENANT');
const db=new pg.Client({connectionString:process.env.SUPABASE_DB_URL});await db.connect();
try{
 const c=(await db.query(`select payload->>'name' name,payload->>'qa' qa from attend_private.tenants where id=$1`,[t])).rows[0];
 if(!c||c.qa!=='true'||!/^QA Live /.test(c.name))throw Error('NOT_A_QA_COMPANY');
 const users=(await db.query(`select user_id from attend_private.members where tenant_id=$1`,[t])).rows.map(r=>r.user_id);
 const emails=(await db.query(`select id,email from auth.users where id=any($1)`,[users])).rows;
 if(emails.some(u=>!/^qa-live-[a-z]+-\d+@hodoory\.test$/.test(u.email)))throw Error('UNEXPECTED_ACCOUNT');
 const tables=(await db.query(`select c.table_name tbl,c.column_name col from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name
  where c.table_schema='attend_private' and x.table_type='BASE TABLE' and c.column_name in('tenant_id','tenant') and c.table_name<>'tenants'`)).rows;
 await db.query(`delete from attend_private.messages where ticket_id in(select id from attend_private.tickets where tenant_id=$1)`,[t]);
 await db.query(`delete from attend_private.grants_chain where employee_id in(select id from attend_private.employees where tenant_id=$1)`,[t]).catch(()=>{});
 for(let round=0;round<8;round++){let left=0;
  for(const {tbl,col} of tables){try{await db.query(`delete from attend_private."${tbl}" where "${col}"=$1`,[t])}catch{left++}}
  if(!left)break;
 }
 await db.query(`delete from attend_private.tenants where id=$1`,[t]);
 await db.query(`delete from auth.users where id=any($1)`,[emails.map(u=>u.id)]);
 // qa-live accounts left without any company (a seed that stopped half way).
 const orphans=await db.query(`delete from auth.users u where u.email ~ '^qa-live-[a-z]+-[0-9]+@hodoory[.]test$' and not exists(select from attend_private.members m where m.user_id=u.id) returning email`);
 console.log(`Removed QA company ${c.name}, ${emails.length} accounts and ${orphans.rowCount} orphan QA accounts.`);
}finally{await db.end()}
