-- While staff still clock in on the source, its daily transfer owns absence
-- records and reminders too. Resume native reconciliation when sync is disabled.
do $source_authority$declare def text;begin
select pg_get_functiondef('attend_private.reconcile()'::regprocedure)into def;
def:=replace(def,'for co in select *from attend_private.tenants for update skip locked loop',$a$for co in select *from attend_private.tenants for update skip locked loop
if co.id=(select(payload->>'tenantId')::uuid from attend_private.worker_config where key='transition-migration')and exists(select from attend_private.worker_config where key='transition-sync'and payload->'enabled'='true'::jsonb)then continue;end if;$a$);execute def;
end$source_authority$;
