create or replace function attend_private.transition_service(action text,body jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare row attend_private.transition_users;u auth.users;target uuid;t uuid;n int;k text;token uuid;begin
if action='authorize'then return to_jsonb(coalesce(length(body->>'key')>40 and body->>'key'=(select payload->>'key'from attend_private.worker_config where key='transition-migration'),false));
elsif action='pending'then return(select coalesce(jsonb_agg(jsonb_build_object('tenantId',x.tenant_id,'employeeId',x.employee_id,'email',x.email,'name',e.payload->>'name','existingUserId',(select au.id from auth.users au where lower(au.email)=x.email and au.email_confirmed_at is not null))),'[]')from(select *from attend_private.transition_users where target_user_id is null order by email limit 10)x join attend_private.employees e on e.id=x.employee_id and e.tenant_id=x.tenant_id);
elsif action='attach'then
 select *into row from attend_private.transition_users where employee_id=(body->>'employeeId')::uuid for update;if row.employee_id is null then raise exception 'NOT_FOUND';end if;
 select *into u from auth.users where id=(body->>'userId')::uuid and lower(email)=row.email and email_confirmed_at is not null;if u.id is null then raise exception 'INVALID_IDENTITY';end if;
 if row.target_user_id is not null and row.target_user_id<>u.id then raise exception 'ALREADY_LINKED';end if;
 update attend_private.transition_users set target_user_id=u.id,password_fingerprint=u.encrypted_password where employee_id=row.employee_id;
 update attend_private.employees set payload=payload||jsonb_build_object('userId',u.id)where id=row.employee_id and tenant_id=row.tenant_id;
 insert into attend_private.members(tenant_id,user_id,employee_id,role,branch_id)select row.tenant_id,u.id,e.id,e.payload->>'role',(e.payload->>'branchId')::uuid from attend_private.employees e where e.id=row.employee_id on conflict(tenant_id,user_id)do nothing;return '{"ok":true}';
elsif action='credentials'then
 foreach k in array array[body->>'emailKey',body->>'ipKey']loop
 if k!~'^[a-f0-9]{64}$'then raise exception 'INVALID_RATE_KEY';end if;
 insert into attend_private.portal_rate_limits values('migration:'||k,1,now()+interval '15 minutes')on conflict(key)do update set hits=case when attend_private.portal_rate_limits.expires_at<now()then 1 else attend_private.portal_rate_limits.hits+1 end,expires_at=case when attend_private.portal_rate_limits.expires_at<now()then now()+interval '15 minutes'else attend_private.portal_rate_limits.expires_at end returning hits into n;
 if n>(case when k=body->>'emailKey'then 10 else 100 end)then return '{"limited":true}';end if;
 end loop;
 select m.*into row from attend_private.transition_users m join attend_private.employees e on e.id=m.employee_id and e.tenant_id=m.tenant_id join auth.users au on au.id=m.target_user_id where m.email=lower(trim(body->>'email'))and m.migrated_at is null and m.password_hash is not null and coalesce((e.payload->>'active')::boolean,false)and au.encrypted_password is not distinct from m.password_fingerprint;
 if row.employee_id is null then return null;end if;
 return jsonb_build_object('tenantId',row.tenant_id,'employeeId',row.employee_id,'userId',row.target_user_id,'passwordHash',row.password_hash,'salt',row.salt);
elsif action='lease'then
 token:=gen_random_uuid();update attend_private.transition_users m set lease=token,leased_at=now()where employee_id=(body->>'employeeId')::uuid and migrated_at is null and(leased_at is null or leased_at<now()-interval '1 minute')and password_fingerprint is not distinct from(select encrypted_password from auth.users where id=m.target_user_id)returning *into row;
 if row.employee_id is null then return null;end if;return to_jsonb(token);
elsif action='complete'then
 update attend_private.transition_users set migrated_at=now(),password_hash=null,salt=null,password_fingerprint=null,lease=null,leased_at=null where employee_id=(body->>'employeeId')::uuid and lease=(body->>'lease')::uuid;return '{"ok":true}';
elsif action='release'then update attend_private.transition_users set lease=null,leased_at=null where employee_id=(body->>'employeeId')::uuid and lease=(body->>'lease')::uuid;return '{"ok":true}';
elsif action='photo.pending'then return(select coalesce(jsonb_agg(to_jsonb(x)),'[]')from(select *from attend_private.transition_photos where state='pending'order by source_id limit 12)x);
elsif action='photo.done'then
 update attend_private.transition_photos set state=body->>'state',object_path=body->>'path'where source_id=body->>'sourceId';
 if body->>'state'='copied'then
 insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at,used_at)select m.tenant_id,m.target_user_id,m.employee_id,body->>'path',body->>'kind',now()+interval '72 hours',now()from attend_private.transition_users m where m.tenant_id=(body->>'tenantId')::uuid and m.employee_id=(body->>'employeeId')::uuid on conflict(object_path)do nothing;
 end if;
 if body->>'state'='copied'and body->>'kind'='in'then update attend_private.records set payload=payload||jsonb_build_object('photoPath',body->>'path','photoExpiresAt',now()+interval '72 hours')where tenant_id=(body->>'tenantId')::uuid and employee_id=(body->>'employeeId')::uuid and day=(body->>'day')::date;end if;return '{"ok":true}';
elsif action='source.config'then return(select payload from attend_private.worker_config where key='transition-migration');
end if;raise exception 'UNKNOWN_ACTION';end$$;

update storage.buckets set file_size_limit=262144 where id='attend-attendance';
update attend_private.media set expires_at=created_at+interval '72 hours' where tenant_id='838090e4-7ece-4842-a112-607e9bd166d3'and object_path like '%/legacy/%';
update attend_private.records r set payload=jsonb_set(r.payload,'{photoExpiresAt}',to_jsonb(m.expires_at))from attend_private.media m where r.tenant_id='838090e4-7ece-4842-a112-607e9bd166d3'and m.tenant_id=r.tenant_id and r.payload->>'photoPath'=m.object_path;
