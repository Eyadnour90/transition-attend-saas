import type{SupabaseClient}from'@supabase/supabase-js';
async function authenticate(client:SupabaseClient,email:string,password:string){
 const credentials={email:email.trim().toLowerCase(),password};const first=await client.auth.signInWithPassword(credentials);
 if(!first.error)return first;
 if(first.error.code!=='invalid_credentials')return first;
 const migrated=await client.functions.invoke('transition-access',{body:{action:'login',...credentials}});
 if(migrated.error||migrated.data?.ok!==true)return first;
 return client.auth.signInWithPassword(credentials);
}

const attempts=new Map<string,number[]>();
export async function signInWithTransition(client:SupabaseClient,email:string,password:string){
 const key=email.trim().toLowerCase(),now=Date.now(),times=(attempts.get(key)||[]).filter(x=>now-x<60000);
 if(times.length>=6)throw Error('انتظر دقيقة قبل المحاولة مجددًا · Wait one minute');
 attempts.set(key,[...times,now]);const result=await authenticate(client,email,password);
 if(!result.error)attempts.delete(key);
 return result;
}
