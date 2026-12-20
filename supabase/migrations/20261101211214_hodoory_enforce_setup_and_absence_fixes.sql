-- Patch checked functions without exposing helpers or changing historical payroll.
do $$declare def text;begin
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,'''setupDone'',true);','''setupDone'',coalesce((tenant->>''setupDone'')::boolean,false));');
def:=replace(def,'if kind=''attendance.clock''and c->>''action''=''in''and old is not null then','if kind=''attendance.clock''and c->>''action''=''in''and coalesce(old->>''inTime'','''')<>''''then');
def:=replace(def,'if kind in(''company.save''',E'if not coalesce((tenant->>''setupDone'')::boolean,false)and kind in(''attendance.clock'',''attendance.manual'',''request.add'',''month.close'',''adjustment.add'')then raise exception ''SETUP_REQUIRED'';end if;\nif kind in(''company.save''');
def:=replace(def,'''Transition''','''حضوري''');execute def;
select pg_get_functiondef('attend_private.reconcile()'::regprocedure)into def;
def:=replace(def,'pol:=co.payload->''policy'';',E'if not coalesce((co.payload->>''setupDone'')::boolean,false)then continue;end if;\npol:=co.payload->''policy'';');
def:=replace(def,'if(co.payload->>''expiresAt'')::timestamptz+interval ''3 days''<=now()then','if not attend_private.is_live(co.id)then');execute def;
end$$;
