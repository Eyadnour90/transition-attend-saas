-- Realtime contains only invalidation events. Full data remains behind checked RPCs.
create function attend_private.can_listen(topic text)returns boolean language plpgsql stable security definer set search_path='' as $$declare id uuid;begin
if auth.uid()is null then return false;end if;if topic='hodoory:platform'then return coalesce(attend_private.platform_role()in('platform_owner','support'),false);end if;
if topic!~'^hodoory:[0-9a-f-]{36}$'then return false;end if;id:=substring(topic from 9)::uuid;
return attend_private.role_for(id)is not null or attend_private.platform_role()='support'and exists(select from attend_private.tickets where tenant_id=id and(assigned_to is null or assigned_to=auth.uid()));end$$;
revoke all on function attend_private.can_listen(text)from public,anon;
grant execute on function attend_private.can_listen(text)to authenticated;
create policy hodoory_broadcast_receive on realtime.messages for select to authenticated using(extension='broadcast'and attend_private.can_listen(realtime.topic()));
create function attend_private.broadcast_change()returns trigger language plpgsql security definer set search_path='' as $$declare t uuid;begin
if tg_table_name='tenants'then t:=new.id;else t:=new.tenant_id;end if;
perform realtime.send('{}'::jsonb,'changed','hodoory:'||t::text,true);
if tg_table_name='tenants'then perform realtime.send('{}'::jsonb,'changed','hodoory:platform',true);end if;return new;end$$;
revoke all on function attend_private.broadcast_change()from public,anon,authenticated;
create trigger hodoory_tenant_changes after insert or update on attend_private.tenants for each row execute function attend_private.broadcast_change();
