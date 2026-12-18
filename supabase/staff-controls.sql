do $patch$
declare f text:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);a text;start0 int;stop0 int;
begin
 a:=$x$then if kind='adjustment.add'and role='hr'$x$;
 if strpos(f,a)=0 then raise exception 'STAFF_AUTH_ANCHOR';end if;
 f:=replace(f,a,$x$then if role='hr' and kind in('company.save','policy.save','branch.save','regulations.save','attendance.manual','overtime.approve','month.close','month.reopen')
 and exists(select from attend_private.members mm join attend_private.employees ee on ee.tenant_id=t and ee.id=mm.employee_id where mm.tenant_id=t and mm.user_id=auth.uid() and ee.payload->'adminActions'?kind)
 then null;elsif kind='adjustment.add'and role='hr'$x$);
 start0:=strpos(f,$x$elsif kind in('attendance.manual','attendance.clock')then$x$);
 stop0:=strpos(substr(f,start0),$x$if role not in('owner','platform_owner')and not exists$x$);
 if start0=0 or stop0 not between 1 and 430 then raise exception 'ATTENDANCE_AUTH_ANCHOR';end if;
 f:=overlay(f placing $x$if kind='attendance.manual' and role='hr' and exists(select from attend_private.members where tenant_id=t and user_id=auth.uid() and employee_id=eid)then raise exception 'FORBIDDEN';end if; if not (kind='attendance.manual' and role='hr') and $x$ from start0+stop0-1 for 3);
 a:=$x$val:=jsonb_build_object('canManageHrDesk',$x$;
 if strpos(f,a)=0 then raise exception 'STAFF_ACTION_ANCHOR';end if;
 f:=replace(f,a,$x$if c?'adminActions' and (role not in('owner','platform_owner') or jsonb_typeof(c->'adminActions') is distinct from 'array' or exists(select from jsonb_array_elements_text(c->'adminActions') x where x is null or x not in('company.save','policy.save','branch.save','regulations.save','attendance.manual','overtime.approve','month.close','month.reopen')))then raise exception 'INVALID_PERMISSION';end if;
 val:=jsonb_build_object('adminActions',case when c->>'role'='hr' then coalesce(c->'adminActions',old->'adminActions','[]') else '[]'::jsonb end,'canManageHrDesk',$x$);
 a:=$x$elsif kind='notice.read'then update attend_private.notices set read_at=now()where user_id=auth.uid()and(tenant_id=t or tenant_id is null);$x$;
 if strpos(f,a)=0 then raise exception 'NOTICE_ANCHOR';end if;
 f:=replace(f,a,replace(a,'where user_id','where (not c?''id'' or id=(c->>''id'')::uuid)and user_id'));
 a:=$x$(emp->>'salary')::numeric,rr.payload->>'inTime'$x$;
 if strpos(f,a)=0 then raise exception 'ARRIVAL_ANCHOR';end if;
 f:=replace(f,a,$x$coalesce((rr.payload->>'calculationSalary')::numeric,(emp->>'salary')::numeric),rr.payload->>'inTime'$x$);
 a:=$x$'طلب جديد / New request',emp->>'name'from attend_private.viewer_members$x$;
 if strpos(f,a)=0 then raise exception 'NOTIFY_ANCHOR';end if;
 start0:=strpos(f,a);stop0:=strpos(substr(f,start0),';');
 f:=overlay(f placing $x$ and not exists(select from attend_private.requests where id=rid and tenant_id=t and payload?'flowStage')$x$ from start0+stop0-1 for 0);
 execute f;
end $patch$;
do $patch$
declare f text:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);a text;
begin
 a:=$x$cutoff:=attend_private.minute(pol->>'end')+case when pol->'overnight'='true'::jsonb then 1440 else 0 end;$x$;
 if strpos(f,a)=0 then raise exception 'REMINDER_ANCHOR';end if;
 f:=replace(f,a,$x$if localnow between dd::timestamp+(cutoff+16)*interval '1 minute' and dd::timestamp+(cutoff+45)*interval '1 minute'
 and not exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>'')
 and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='لم يُسجل الحضور / Missing check-in' and body like dd::text||'%')
 then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'لم يُسجل الحضور / Missing check-in',dd::text||' · راجع سجل اليوم / Check your attendance.');end if;
 $x$||a);
 a:=$x$end loop;end loop;
-- Renewal reminders$x$;
 if strpos(f,a)=0 then raise exception 'FOLLOWUP_ANCHOR';end if;
 f:=replace(f,a,$x$if localnow between dd::timestamp+(cutoff+16)*interval '1 minute' and dd::timestamp+(cutoff+45)*interval '1 minute'
 and exists(select from attend_private.records where tenant_id=co.id and employee_id=recipients.employee_id and day=dd and coalesce(payload->>'inTime','')<>'' and coalesce(payload->>'outTime','')='')
 and not exists(select from attend_private.notices where tenant_id=co.id and user_id=recipients.user_id and title='لم يُسجل الانصراف / Missing check-out' and body like dd::text||'%')
 then insert into attend_private.notices(tenant_id,user_id,title,body)values(co.id,recipients.user_id,'لم يُسجل الانصراف / Missing check-out',dd::text||' · راجع سجل اليوم / Check your attendance.');end if;
 $x$||a);
 execute f;
end $patch$;
