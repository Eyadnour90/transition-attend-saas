-- Finance visibility is role-based; financial writes still require an explicit
-- owner delegation. A read-only HR role must not gain adjustment authority.
do $patch$declare def text;begin
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,'if kind=''adjustment.add''and role=''hr''then null;elsif','if kind=''adjustment.add''and role=''hr''and attend_private.can_manage_employee_files(t)then null;elsif');
execute def;
end$patch$;
