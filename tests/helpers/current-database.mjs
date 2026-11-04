import{BOOTSTRAP_SQL,SCHEMA_FILES}from'./schema-bootstrap.mjs';
import{PGlite}from'@electric-sql/pglite';
import{readFile}from'node:fs/promises';
export async function currentDatabase({skip=[],extensions={}}={}){
 const db=new PGlite({extensions});
 try{
 await db.exec(BOOTSTRAP_SQL);
 for(const file of SCHEMA_FILES){
   if(skip.includes(file))continue;
   try{await db.exec(await readFile(new URL('../../supabase/'+file,import.meta.url),'utf8'))}catch(error){throw Error('SCHEMA_BOOTSTRAP '+file+': '+error.message)}
 }
 return db;
 }catch(error){await db.close();throw error}
}

