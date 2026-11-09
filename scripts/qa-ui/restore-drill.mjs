// A restore rehearsal on the disposable real Supabase stack only. Never accepts
// hosted credentials. Raw backups and random encryption keys are never uploaded.
import{readFile,writeFile}from'node:fs/promises';import{join,resolve}from'node:path';import{execFileSync}from'node:child_process';import{createHash,randomBytes,createCipheriv,createDecipheriv}from'node:crypto';import assert from'node:assert/strict';
import pg from'pg';import{createClient}from'@supabase/supabase-js';
const work=process.env.HODOORY_UI_WORKDIR;
if(!process.env.RUNNER_TEMP||!work||!resolve(work).startsWith(resolve(process.env.RUNNER_TEMP)+'/'))throw Error('DISPOSABLE_RUNNER_ONLY');
const cfg=JSON.parse(await readFile(join(work,'status.json'),'utf8')),dbUrl=cfg.DB_URL||cfg.db_url,url=cfg.API_URL||cfg.api_url,key=cfg.SERVICE_ROLE_KEY||cfg.service_role_key;
if(new URL(dbUrl).hostname!=='127.0.0.1'||new URL(dbUrl).port!=='54322'||new URL(url).origin!=='http://127.0.0.1:54321')throw Error('LOOPBACK_ONLY');
const container='supabase_db_hodoory-ui-ci',target='hodoory_restore_drill',source=new pg.Client({connectionString:dbUrl}),admin=createClient(url,key,{auth:{persistSession:false}}),digest=b=>createHash('sha256').update(b).digest('hex');
const docker=(args,input)=>{try{return execFileSync('docker',['exec',...(input?['-i']:[]),container,...args],{input,maxBuffer:128*1024*1024,stdio:['pipe','pipe','pipe']})}catch(e){throw Error('LOCAL_BACKUP_TOOL_FAILED '+args[0]+': '+String(e.stderr||'').slice(0,3000))}};
const report={scope:'Disposable Supabase PostgreSQL dump/restore into a separate database in the same cluster (existing roles/extensions), plus Storage object byte recovery. NOT a production/offsite backup or region-loss recovery.',passed:false};let restored,created=false;
await source.connect();
try{
 // A genuine stored object ensures the drill cannot pass with an empty bucket.
 const fixture=Buffer.from('%PDF-1.4\nFictional backup recovery sentinel\n%%EOF\n');
 let r=await admin.storage.from('attend-employee-documents').upload('qa-restore/sentinel.pdf',fixture,{contentType:'application/pdf'});assert.ifError(r.error);
 const objects=[];
 const buckets=await admin.storage.listBuckets();assert.ifError(buckets.error);
 for(const bucket of buckets.data){
  async function walk(prefix=''){
   for(let offset=0;;offset+=100){const listed=await admin.storage.from(bucket.id).list(prefix,{limit:100,offset,sortBy:{column:'name',order:'asc'}});assert.ifError(listed.error);
    for(const object of listed.data){const path=prefix?prefix+'/'+object.name:object.name;if(!object.id){await walk(path);continue}const downloaded=await admin.storage.from(bucket.id).download(path);assert.ifError(downloaded.error);const bytes=Buffer.from(await downloaded.data.arrayBuffer());objects.push({bucket:bucket.id,path,sha256:digest(bytes),bytes});}
    if(listed.data.length<100)break;
   }
  }await walk();
 }
 assert(objects.length>0);
 // pg_dump also captures private business tables and Supabase Auth/Storage metadata.
 const raw=docker(['pg_dump','-U','postgres','-d','postgres','--format=custom','--no-owner']);
 const randomKey=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',randomKey,iv);
 const plain=Buffer.from(JSON.stringify({dump:raw.toString('base64'),objects:objects.map(o=>({...o,bytes:o.bytes.toString('base64')}))}));
 const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]),tag=cipher.getAuthTag();
 const open=(bytes)=>{const d=createDecipheriv('aes-256-gcm',randomKey,iv);d.setAuthTag(tag);return Buffer.concat([d.update(bytes),d.final()])};
 const broken=Buffer.from(encrypted);broken[Math.floor(broken.length/2)]^=1;assert.throws(()=>open(broken));
 await writeFile(join(work,'restore-drill-backup.aes-gcm'),Buffer.concat([iv,tag,encrypted]),{mode:0o600});
 const recovered=JSON.parse(open(encrypted).toString());assert.equal(digest(Buffer.from(recovered.dump,'base64')),digest(raw));
 await source.query('create database '+target+' template template0');created=true;
 const emptyUrl=new URL(dbUrl);emptyUrl.pathname='/'+target;const empty=new pg.Client({connectionString:emptyUrl.href});await empty.connect();try{await empty.query('drop schema public')}finally{await empty.end()}
 docker(['pg_restore','-U','postgres','-d',target,'--no-owner','--exit-on-error'],Buffer.from(recovered.dump,'base64'));
 const targetUrl=new URL(dbUrl);targetUrl.pathname='/'+target;restored=new pg.Client({connectionString:targetUrl.href});await restored.connect();
 const tables=(await source.query("select schemaname,tablename from pg_tables where schemaname in('attend_private','auth','storage') order by 1,2")).rows;
 for(const t of tables){const q='"'+t.schemaname+'"."'+t.tablename+'"';const fingerprint=async db=>(await db.query('select count(*)::int n,md5(coalesce(string_agg(row_to_json(t)::text,E\'\\n\' order by row_to_json(t)::text),\'\')) hash from '+q+' t')).rows[0];assert.deepEqual(await fingerprint(restored),await fingerprint(source),'RESTORED_TABLE '+q);}
 const security=async db=>(await db.query("select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='attend_private' and c.relkind='r' order by c.relname")).rows;
 assert.deepEqual(await security(restored),await security(source));assert((await security(restored)).every(r=>r.relrowsecurity));
 const privileges=async db=>(await db.query("select routine_name,grantee,privilege_type from information_schema.routine_privileges where routine_schema='public' order by 1,2,3")).rows;
 assert.deepEqual(await privileges(restored),await privileges(source));
 // Delete the disposable sentinel, restore actual bytes from the encrypted
 // package, and prove absence before restore and exact SHA-256 after restore.
 r=await admin.storage.from('attend-employee-documents').remove(['qa-restore/sentinel.pdf']);assert.ifError(r.error);
 assert((await admin.storage.from('attend-employee-documents').download('qa-restore/sentinel.pdf')).error);
 const item=recovered.objects.find(o=>o.path==='qa-restore/sentinel.pdf');assert(item);
 r=await admin.storage.from(item.bucket).upload(item.path,Buffer.from(item.bytes,'base64'),{contentType:'application/pdf'});assert.ifError(r.error);
 const downloaded=await admin.storage.from(item.bucket).download(item.path);assert.ifError(downloaded.error);assert.equal(digest(Buffer.from(await downloaded.data.arrayBuffer())),item.sha256);
 report.passed=true;report.tablesVerified=tables.length;report.storageObjects=objects.length;report.databaseDumpBytes=raw.length;report.encryptedArchiveBytes=encrypted.length;report.corruptionRejected=true;report.rlsPreserved=true;report.publicRoutineGrantsPreserved=true;report.storageBytesRecovered=true;
 console.log(JSON.stringify(report));
}finally{
 await restored?.end();if(created)await source.query('drop database '+target);await source.end();
 await writeFile(resolve('ui-test-results/restore-drill.json'),JSON.stringify(report,null,2));
}
