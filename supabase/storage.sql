-- Provision buckets on the new project. Object uploads/deletes always use Storage API.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)values
('attend-attendance','attend-attendance',false,262144,array['image/jpeg','image/webp']),
('attend-branding','attend-branding',false,524288,array['image/jpeg','image/png','image/webp']),
('attend-support','attend-support',false,1048576,array['image/jpeg','image/png','image/webp'])on conflict(id)do nothing;
create function attend_private.media_read(path text)returns boolean language plpgsql stable security definer set search_path='' as $$declare m attend_private.media;role text;begin
if auth.uid()is null then return false;end if;select *into m from attend_private.media where object_path=path;if not found or(m.expires_at is not null and m.expires_at<=now())then return false;end if;role:=attend_private.role_for(m.tenant_id);if role='platform_owner'then return true;end if;
if not attend_private.is_live(m.tenant_id)then return false;end if;
if m.kind='logo'then return role is not null;end if;
return role='owner'or m.user_id=auth.uid()or(role='manager'and exists(select from attend_private.members manager join attend_private.employees e on e.payload->>'branchId'=manager.branch_id::text where manager.tenant_id=m.tenant_id and manager.user_id=auth.uid()and e.tenant_id=m.tenant_id and e.id=m.employee_id));end$$;
revoke all on function attend_private.media_read(text)from public,anon;
grant execute on function attend_private.media_read(text)to authenticated;
create policy attend_media_select on storage.objects for select to authenticated using(bucket_id in('attend-attendance','attend-branding','attend-support')and attend_private.media_read(name));
-- No authenticated INSERT/UPDATE/DELETE policies: signed-in uploads go through checked Edge Function.
