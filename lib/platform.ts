import type {SupabaseClient} from '@supabase/supabase-js';

// Always validate the current user and operator role with the server.
export async function requirePlatformOwner(client:SupabaseClient|null){
  if(!client)throw Error('NOT_CONNECTED');
  const {data:userData,error:userError}=await client.auth.getUser();
  if(userError||!userData.user?.email_confirmed_at)throw Error('UNAUTHENTICATED');
  const {data,error}=await client.rpc('hodoory_identity');
  if(error)throw error;
  if(data?.role!=='platform_owner')throw Error('FORBIDDEN');
  return userData.user.id;
}
