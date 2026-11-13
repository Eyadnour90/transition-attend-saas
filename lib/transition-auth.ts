import type{SupabaseClient}from'@supabase/supabase-js';
export async function signInWithTransition(client:SupabaseClient,email:string,password:string){
 const credentials={email:email.trim().toLowerCase(),password};const first=await client.auth.signInWithPassword(credentials);
 if(!first.error)return first;
 if(first.error.code!=='invalid_credentials')return first;
 const migrated=await client.functions.invoke('transition-access',{body:{action:'login',...credentials}});
 if(migrated.error||migrated.data?.ok!==true)return first;
 return client.auth.signInWithPassword(credentials);
}
