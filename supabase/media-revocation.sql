-- New Storage reads must require current membership, even when the user originally uploaded the file.
-- Preserve platform-owner access and checked support assignment. No new grants or public endpoints.
create or replace function attend_private.media_read(path text)returns boolean
language plpgsql stable security definer set search_path='' as $$
declare m attend_private.media;r text;pr text;begin
if auth.uid()is null then return false;end if;
select *into m from attend_private.media where object_path=path;
if not found or(m.expires_at is not null and m.expires_at<=now())then return false;end if;
r:=attend_private.role_for(m.tenant_id);pr:=attend_private.platform_role();
if pr='platform_owner'then return true;end if;
if m.kind='support'then
 return exists(select from attend_private.messages msg join attend_private.tickets q on q.id=msg.ticket_id
 where msg.attachment_id=m.id and q.tenant_id=m.tenant_id and
 ((r is not null and(r='owner'or q.creator_id=auth.uid()))or(pr='support'and(q.assigned_to=auth.uid()or q.assigned_to is null))));
end if;
if r is null or not attend_private.is_live(m.tenant_id)then return false;end if;
if m.kind='logo'then return true;end if;
return r='owner'or exists(select from attend_private.members own where own.tenant_id=m.tenant_id and own.user_id=auth.uid()and own.employee_id=m.employee_id)or(r='manager'and exists(
 select from attend_private.members manager join attend_private.employees e on e.payload->>'branchId'=manager.branch_id::text
 where manager.tenant_id=m.tenant_id and manager.user_id=auth.uid()and e.tenant_id=m.tenant_id and e.id=m.employee_id));
end$$;
revoke all on function attend_private.media_read(text)from public,anon;
grant execute on function attend_private.media_read(text)to authenticated;
