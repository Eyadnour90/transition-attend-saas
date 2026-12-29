// Creates the owner account and the company for a signup whose 10 EGP activation is paid.
// Safe to call many times (webhook, return page, maintenance): the database decides.
import type{SupabaseClient}from'npm:@supabase/supabase-js@2.118.0';
type Claim={state:'done'|'conflict'|'user'|'create';tenantId?:string;userId?:string;email?:string;pwHash?:string;name?:string};
export async function provisionSignup(db:SupabaseClient,id:string):Promise<'done'|'conflict'>{
 const call=async(action:string,body:unknown)=>{const r=await db.rpc('hodoory_enrollment_service',{p_action:action,p_body:body});if(r.error)throw Error(r.error.message);return r.data};
 for(let round=0;round<2;round++){
  const claim=await call('provision_claim',{id})as Claim;
  if(claim.state==='done')return 'done';
  if(claim.state==='conflict')return 'conflict';
  let userId=claim.userId||'';
  if(claim.state==='create'){
   // Only the bcrypt hash chosen at signup is used; the password itself never reached the database.
   const created=await db.auth.admin.createUser({email:claim.email!,password_hash:claim.pwHash!,email_confirm:true,user_metadata:{display_name:claim.name||''},app_metadata:{enrollment:'paymob_paid',email_ownership_verified:false,signup_id:id}});
   if(created.error||!created.data.user){if(round===0)continue;throw Error('SIGNUP_ACCOUNT_FAILED')}
   userId=created.data.user.id;
  }
  const done=await call('provision',{id,userId});
  if(done.state==='conflict')return 'conflict';
  // Welcome email, once per company (the database ignores repeats).
  if(done.tenantId){const w=await db.rpc('hodoory_mail_service',{p_action:'welcome',p_body:{tenant:done.tenantId}});if(w.error)console.error('welcome mail',w.error.message)}
  return 'done';
 }
 throw Error('SIGNUP_ACCOUNT_FAILED');
}
