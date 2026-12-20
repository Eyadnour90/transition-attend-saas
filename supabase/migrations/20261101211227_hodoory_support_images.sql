-- Support images expire after 72h just like check-in images.
do $$declare def text;begin
select pg_get_functiondef('public.attend_service(text,jsonb)'::regprocedure)into def;
def:=replace(def,'''path'',object_path)', '''path'',object_path,''kind'',kind)');execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,'insert into attend_private.messages(ticket_id,user_id,author,name,body)values',E'if nullif(c->>''attachmentId'','''')is not null then\nselect *into media from attend_private.media where id=(c->>''attachmentId'')::uuid and tenant_id=t and user_id=auth.uid()and kind=''support''and used_at is null and expires_at>now()for update;if not found then raise exception ''INVALID_ATTACHMENT'';end if;update attend_private.media set used_at=now()where id=media.id;end if;\ninsert into attend_private.messages(ticket_id,user_id,author,name,body,attachment_id)values');
def:=replace(def,$find$trim(c->>'body'));$find$,$repl$trim(c->>'body'),nullif(c->>'attachmentId','')::uuid);$repl$);execute def;
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'''at'',m.created_at)', '''at'',m.created_at,''attachmentPath'',(select object_path from attend_private.media where id=m.attachment_id and expires_at>now()))');execute def;
end$$;
create function attend_private.support_media(t uuid,u uuid,path text)returns jsonb language plpgsql security definer set search_path='' as $$declare id uuid;begin
if not exists(select from attend_private.members where tenant_id=t and user_id=u)and not exists(select from attend_private.platform_staff where user_id=u and active)then raise exception 'FORBIDDEN';end if;
if(select count(*)from attend_private.media where user_id=u and created_at>now()-interval '5 minutes')>=20 then raise exception 'MEDIA_RATE_LIMIT';end if;
insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at)values(t,u,null,path,'support',now()+interval '72 hours')returning media.id into id;return jsonb_build_object('id',id);end$$;
create function public.hodoory_support_media(p_tenant uuid,p_user uuid,p_path text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.support_media(p_tenant,p_user,p_path)$$;
revoke all on function attend_private.support_media(uuid,uuid,text),public.hodoory_support_media(uuid,uuid,text)from public,anon,authenticated;
grant execute on function attend_private.support_media(uuid,uuid,text),public.hodoory_support_media(uuid,uuid,text)to service_role;
create or replace function attend_private.media_read(path text)returns boolean language plpgsql stable security definer set search_path='' as $$declare m attend_private.media;r text;pr text;begin
if auth.uid()is null then return false;end if;select *into m from attend_private.media where object_path=path;if not found or(m.expires_at is not null and m.expires_at<=now())then return false;end if;r:=attend_private.role_for(m.tenant_id);pr:=attend_private.platform_role();if pr='platform_owner'then return true;end if;
if m.kind='support'then return exists(select from attend_private.messages msg join attend_private.tickets q on q.id=msg.ticket_id where msg.attachment_id=m.id and q.tenant_id=m.tenant_id and(r='owner'or q.creator_id=auth.uid()or pr='support'and(q.assigned_to=auth.uid()or q.assigned_to is null)));end if;
if not attend_private.is_live(m.tenant_id)then return false;end if;if m.kind='logo'then return r is not null;end if;
return r='owner'or m.user_id=auth.uid()or(r='manager'and exists(select from attend_private.members manager join attend_private.employees e on e.payload->>'branchId'=manager.branch_id::text where manager.tenant_id=m.tenant_id and manager.user_id=auth.uid()and e.tenant_id=m.tenant_id and e.id=m.employee_id));end$$;
