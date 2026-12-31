-- Extend the existing leave flow in both plans; optional accrual/carry rules.
create table attend_private.leave_openings(tenant_id uuid not null,employee_id uuid not null,category text not null check(category in('annual','sick','casual','unpaid')),starts_on date not null,opening numeric not null,quota numeric not null,primary key(tenant_id,employee_id,category),foreign key(tenant_id,employee_id)references attend_private.employees(tenant_id,id));
create table attend_private.leave_adjustments(tenant_id uuid not null,employee_id uuid not null,category text not null,year integer not null,amount numeric not null,primary key(tenant_id,employee_id,category,year),foreign key(tenant_id,employee_id,category)references attend_private.leave_openings(tenant_id,employee_id,category));
create table attend_private.company_holidays(tenant_id uuid not null references attend_private.tenants(id),day date not null,name text not null check(length(name)between 1 and 100),revision integer not null default 1,primary key(tenant_id,day));
alter table attend_private.leave_openings enable row level security;alter table attend_private.leave_adjustments enable row level security;alter table attend_private.company_holidays enable row level security;
revoke all on attend_private.leave_openings,attend_private.leave_adjustments,attend_private.company_holidays from public,anon,authenticated;
create function attend_private.valid_leave_settings(v jsonb)returns void language plpgsql immutable set search_path='' as $$declare k text;n jsonb;begin
if v is null then return;end if;perform attend_private.require_json(v,array['carryover','carryLimit','monthlyAccrual','monthlyDays','sickDays','casualDays','unpaidDays'],array['boolean','number','boolean','number','number','number','number'],'INVALID_LEAVE_SETTINGS');
for k,n in select *from jsonb_each(v)loop if k in('carryover','monthlyAccrual')then continue;end if;if k not in('carryLimit','monthlyDays','sickDays','casualDays','unpaidDays')or jsonb_typeof(n)<>'number'then raise exception 'INVALID_LEAVE_SETTINGS';end if;if n::text::numeric<0 or n::text::numeric>(case when k='monthlyDays'then 31 else 366 end)then raise exception 'INVALID_LEAVE_SETTINGS';end if;end loop;
if v->'monthlyAccrual'='true'::jsonb and(v->>'monthlyDays')::numeric<=0 then raise exception 'INVALID_LEAVE_SETTINGS';end if;end$$;
revoke all on function attend_private.valid_leave_settings(jsonb)from public,anon,authenticated;
create function attend_private.leave_rules(t uuid,e uuid,d date)returns jsonb language sql stable security definer set search_path='' as $$select coalesce(p->'leaveSettings','{}')||jsonb_build_object('annual',coalesce(x.payload->'requestException'->'leaveDays',p->'leaveDays'),'sick',coalesce(x.payload->'requestException'->'sickDays',p->'leaveSettings'->'sickDays','0'),'casual',coalesce(x.payload->'requestException'->'casualDays',p->'leaveSettings'->'casualDays','0'),'unpaid',coalesce(x.payload->'requestException'->'unpaidDays',p->'leaveSettings'->'unpaidDays','0'))from attend_private.employees x cross join lateral(select coalesce(attend_private.policy_for(t,d),(select payload->'policy'from attend_private.tenants where id=t))p)v where x.tenant_id=t and x.id=e$$;
revoke all on function attend_private.leave_rules(uuid,uuid,date)from public,anon,authenticated;
-- Compute vested credit rather than inserting monthly rows for every employee.
create function attend_private.leave_available(t uuid,e uuid,cat text,d date,reserve boolean default false,exclude_id uuid default null)returns numeric language plpgsql stable security definer set search_path='' as $$
declare o attend_private.leave_openings;y integer;lasty integer;bal numeric:=0;credit numeric;used numeric;adj numeric;rules jsonb;quota numeric;atdate date;mm date;earned numeric;begin
select *into o from attend_private.leave_openings where tenant_id=t and employee_id=e and category=cat;if not found then return 0;end if;if d<o.starts_on then return 0;end if;
lasty:=extract(year from d)::int;if lasty>extract(year from o.starts_on)::int+100 then raise exception 'INVALID_DATES';end if;
for y in extract(year from o.starts_on)::int..lasty loop
 atdate:=least(d,make_date(y,12,31));rules:=attend_private.leave_rules(t,e,atdate);quota:=coalesce((rules->>cat)::numeric,0);
 if y=extract(year from o.starts_on)::int then
  if cat='annual'and rules->'monthlyAccrual'='true'::jsonb then
   earned:=0;for mm in select generate_series((date_trunc('month',o.starts_on)+interval '1 month')::date,date_trunc('month',atdate)::date,interval '1 month')::date loop
    rules:=attend_private.leave_rules(t,e,mm);if rules->'monthlyAccrual'='true'::jsonb then earned:=earned+coalesce((rules->>'monthlyDays')::numeric,0);end if;
   end loop;credit:=o.opening+least(greatest(0,quota-o.opening),earned);
  else credit:=o.opening+quota-o.quota;end if;
 else
  rules:=attend_private.leave_rules(t,e,make_date(y,1,1));if cat<>'annual'or rules->'carryover'is distinct from'true'::jsonb then bal:=0;elsif coalesce((rules->>'carryLimit')::numeric,0)>0 then bal:=least(bal,(rules->>'carryLimit')::numeric);end if;
  rules:=attend_private.leave_rules(t,e,atdate);quota:=coalesce((rules->>cat)::numeric,0);
  if cat='annual'and rules->'monthlyAccrual'='true'::jsonb then
   credit:=0;for mm in select generate_series(make_date(y,1,1),date_trunc('month',atdate)::date,interval '1 month')::date loop
    rules:=attend_private.leave_rules(t,e,mm);if rules->'monthlyAccrual'='true'::jsonb then credit:=least(coalesce((rules->>cat)::numeric,0),credit+coalesce((rules->>'monthlyDays')::numeric,0));else credit:=coalesce((rules->>cat)::numeric,0);end if;
   end loop;credit:=least(quota,credit);
  else credit:=quota;end if;
 end if;
 select coalesce(sum(z.qty),0)into used from attend_private.requests q cross join lateral attend_private.request_units(t,e,q.payload)z where q.tenant_id=t and q.employee_id=e and q.id is distinct from exclude_id and q.payload->>'kind'='leave'and coalesce(q.payload->>'leaveType','annual')=cat and(q.payload->>'status'='approved'or reserve and q.payload->>'status'='pending')and z.day>=greatest(o.starts_on,make_date(y,1,1))and z.day<=make_date(y,12,31);
 select coalesce(amount,0)into adj from attend_private.leave_adjustments where tenant_id=t and employee_id=e and category=cat and year=y;
 bal:=greatest(0,bal+credit+coalesce(adj,0)-used);
end loop;return round(bal,4);end$$;
revoke all on function attend_private.leave_available(uuid,uuid,text,date,boolean,uuid)from public,anon,authenticated;
create function attend_private.seed_leave(t uuid,e uuid default null)returns void language plpgsql security definer set search_path='' as $$
declare x record;p jsonb;r jsonb;v jsonb;d date;cat text;quota numeric;opening numeric;begin
d:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;p:=coalesce(attend_private.policy_for(t,d),(select payload->'policy'from attend_private.tenants where id=t));if p->'leaveSettings'is null then return;end if;
for x in select id,payload from attend_private.employees ee where tenant_id=t and(e is null or id=e)and(select count(*)from attend_private.leave_openings oo where oo.tenant_id=t and oo.employee_id=ee.id)<4 loop
 r:=attend_private.leave_rules(t,x.id,d);v:=attend_private.entitlement_employee(t,x.id);
 foreach cat in array array['annual','sick','casual','unpaid']loop quota:=(r->>cat)::numeric;opening:=case when cat='annual'then(v->>'leaveBalance')::numeric+coalesce((select sum(z.qty)from attend_private.requests q cross join lateral attend_private.request_units(t,x.id,q.payload)z where q.tenant_id=t and q.employee_id=x.id and q.payload->>'kind'='leave'and coalesce(q.payload->>'leaveType','annual')='annual'and q.payload->>'status'='approved'and z.day>=d and extract(year from z.day)=extract(year from d)),0)else quota end;
 insert into attend_private.leave_openings values(t,x.id,cat,d,opening,quota)on conflict do nothing;end loop;
end loop;end$$;
revoke all on function attend_private.seed_leave(uuid,uuid)from public,anon,authenticated;
create function attend_private.validate_typed_leave(t uuid,e uuid,v jsonb,exclude_id uuid)returns void language plpgsql security definer set search_path='' as $$
declare cat text:=coalesce(v->>'leaveType','annual');today date;row record;r jsonb;available numeric;begin
if cat not in('annual','sick','casual','unpaid')then raise exception 'INVALID_LEAVE_TYPE';end if;
if not exists(select from attend_private.leave_openings where tenant_id=t and employee_id=e and category=cat)then if cat<>'annual'then raise exception 'LEAVE_TYPE_DISABLED';end if;return;end if;
today:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;
for row in select extract(year from day)::int as yr,min(day)as first_day,sum(qty)as needed from attend_private.request_units(t,e,v)group by extract(year from day)loop
 if row.yr<extract(year from today)::int and exclude_id is null then raise exception 'LEAVE_YEAR_CLOSED';end if;
 if row.yr>extract(year from today)::int+1 then raise exception 'INVALID_DATES';end if;r:=attend_private.leave_rules(t,e,row.first_day);
 if coalesce((r->>cat)::numeric,0)<=0 then raise exception 'LEAVE_TYPE_DISABLED';end if;
 if row.yr>extract(year from today)::int and cat='annual'and r->'monthlyAccrual'='true'::jsonb then raise exception 'LEAVE_NOT_ACCRUED';end if;
 available:=attend_private.leave_available(t,e,cat,case when row.yr=extract(year from today)::int then today when row.yr<extract(year from today)::int then make_date(row.yr,12,31)else make_date(row.yr,1,1)end,true,exclude_id);
 if available<row.needed then raise exception 'REQUEST_BALANCE_RESERVED';end if;
end loop;end$$;
revoke all on function attend_private.validate_typed_leave(uuid,uuid,jsonb,uuid)from public,anon,authenticated;
create function attend_private.holiday_command(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare d date;f date;u date;today date;old attend_private.company_holidays;begin
if not attend_private.can_manage_entitlements(t)then raise exception 'FORBIDDEN';end if;
today:=(now()at time zone(select payload->'policy'->>'timezone'from attend_private.tenants where id=t))::date;
if c->>'type'='holiday.delete'then f:=(c->>'day')::date;u:=f;else perform attend_private.require_json(c,array['start','end','name'],array['string','string','string'],'INVALID_HOLIDAY');f:=(c->>'start')::date;u:=(c->>'end')::date;if length(trim(c->>'name'))not between 1 and 100 then raise exception 'INVALID_HOLIDAY';end if;end if;
if f<today or u<f or u-f>30 or u>today+730 then raise exception 'INVALID_HOLIDAY';end if;
for d in select generate_series(f,u,interval '1 day')::date loop
 perform attend_private.unlocked(t,d::text);select *into old from attend_private.company_holidays where tenant_id=t and day=d for update;
 if coalesce((c->'revisions'->>d::text)::int,0)<>coalesce(old.revision,0)then raise exception 'STALE_HOLIDAY';end if;
 -- Never silently rewrite attendance, approved leave or frozen pay snapshots.
 if exists(select from attend_private.records where tenant_id=t and day=d)or exists(select from attend_private.requests where tenant_id=t and payload->>'kind'='leave'and payload->>'status'='approved'and(payload->>'start')::date<=d and(payload->>'end')::date>=d)then raise exception 'HOLIDAY_HAS_ACTIVITY';end if;
 if c->>'type'='holiday.delete'then delete from attend_private.company_holidays where tenant_id=t and day=d;else insert into attend_private.company_holidays values(t,d,trim(c->>'name'),1)on conflict(tenant_id,day)do update set name=excluded.name,revision=company_holidays.revision+1;end if;
end loop;return '{"ok":true}';end$$;
revoke all on function attend_private.holiday_command(uuid,jsonb)from public,anon,authenticated;
-- Add holiday knowledge to effective employee working days; captured records are unchanged.
do $p$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.employee_policy(uuid,uuid,date)'::regprocedure);anchor:='select *into s from attend_private.employee_schedules';if position(anchor in def)=0 then raise exception 'LEAVE_SCHEDULE_ANCHOR';end if;
 def:=replace(def,anchor,$n$if exists(select from attend_private.company_holidays where tenant_id=t and day=d)then return p||jsonb_build_object('weekdays','[]'::jsonb,'holidayLabel',(select name from attend_private.company_holidays where tenant_id=t and day=d));end if;
select *into s from attend_private.employee_schedules$n$);execute def;
 def:=pg_get_functiondef('attend_private.valid_policy(jsonb)'::regprocedure);def:=replace(def,'-- POLICY_INPUT_INTEGRITY_V1',$n$perform attend_private.valid_leave_settings(p->'leaveSettings');
-- POLICY_INPUT_INTEGRITY_V1$n$);execute def;
 def:=pg_get_functiondef('attend_private.valid_request_limits(jsonb,boolean)'::regprocedure);def:=replace(def,$f$when exception and k='leaveDays'then 366$f$,$n$when exception and k in('leaveDays','sickDays','casualDays','unpaidDays')then 366$n$);execute def;
 def:=pg_get_functiondef('attend_private.entitlement_employee(uuid,uuid)'::regprocedure);
 anchor:='return v||jsonb_build_object(''leaveBalance''';if position(anchor in def)=0 then raise exception 'LEAVE_EMPLOYEE_ANCHOR';end if;
 def:=replace(def,anchor,$n$if exists(select from attend_private.leave_openings where tenant_id=t and employee_id=e and category='annual')then return v||jsonb_build_object('leaveBalance',attend_private.leave_available(t,e,'annual',today),'leaveConsumed',(p->>'leaveDays')::numeric-attend_private.leave_available(t,e,'annual',today),'leaveAllowanceBase',(p->>'leaveDays')::numeric,'permissionBalance',greatest(0,(p->>'permissionHours')::numeric-(v->>'permissionConsumed')::numeric),'permissionAllowanceBase',(p->>'permissionHours')::numeric);end if;
return v||jsonb_build_object('leaveBalance'$n$);execute def;
 def:=pg_get_functiondef('attend_private.validate_entitlement_request(uuid,uuid,jsonb,uuid,boolean)'::regprocedure);
 anchor:='-- Pending rows reserve balance;';if position(anchor in def)=0 then raise exception 'LEAVE_RESERVE_ANCHOR';end if;def:=replace(def,anchor,$n$if v->>'kind'='leave'then perform attend_private.validate_typed_leave(t,e,v,exclude_id);end if;
if v->>'kind'<>'leave'or not exists(select from attend_private.leave_openings where tenant_id=t and employee_id=e and category='annual')then
-- Pending rows reserve balance;$n$);
 def:=replace(def,'-- Reject conflicting reservations',$n$end if;
-- Reject conflicting reservations$n$);execute def;
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 def:=replace(def,$f$(c->>'leaveBalance')::numeric<>coalesce((attend_private.policy_for(t,(now()at time zone(tenant->'policy'->>'timezone'))::date)->>'leaveDays')::numeric,(tenant->'policy'->>'leaveDays')::numeric)$f$,$n$(c->>'leaveBalance')::numeric<>(case when tenant->'policy'->'leaveSettings'->'monthlyAccrual'='true'::jsonb then least((tenant->'policy'->>'leaveDays')::numeric,(tenant->'policy'->'leaveSettings'->>'monthlyDays')::numeric)else coalesce((attend_private.policy_for(t,(now()at time zone(tenant->'policy'->>'timezone'))::date)->>'leaveDays')::numeric,(tenant->'policy'->>'leaveDays')::numeric)end)$n$);
 def:=replace(def,'declare role text;','declare leave_before numeric;leave_delta numeric;leave_category text;leave_row record;role text;');
 anchor:=$f$if kind='company.save'then$f$;def:=replace(def,anchor,$n$if kind='employee.save'and nullif(c->>'id','')is not null then leave_before:=attend_private.leave_available(t,(c->>'id')::uuid,'annual',(now()at time zone(tenant->'policy'->>'timezone'))::date);end if;
if kind='company.save'then$n$);
 def:=replace(def,$f$'kind',c->>'kind','start',(c->>'start')::date$f$,$n$'leaveType',coalesce(c->>'leaveType','annual'),'kind',c->>'kind','start',(c->>'start')::date$n$);
 anchor:=$f$old:=tenant->'policy';$f$;if position(anchor in def)=0 then raise exception 'LEAVE_POLICY_SEED_ANCHOR';end if;def:=replace(def,anchor,anchor||$n$perform attend_private.seed_leave(t);$n$);
 anchor:=$f$update attend_private.members set role=c->>'role',branch_id=bid where tenant_id=t and employee_id=rid;$f$;
 def:=replace(def,anchor,anchor||$n$
if leave_before is not null and exists(select from attend_private.leave_openings where tenant_id=t and employee_id=rid and category='annual')then
 leave_delta:=(c->>'leaveBalance')::numeric-attend_private.leave_available(t,rid,'annual',(now()at time zone(tenant->'policy'->>'timezone'))::date);
 if leave_delta<>0 then insert into attend_private.leave_adjustments values(t,rid,'annual',extract(year from now()at time zone(tenant->'policy'->>'timezone'))::int,leave_delta)on conflict(tenant_id,employee_id,category,year)do update set amount=leave_adjustments.amount+excluded.amount;end if;
end if;perform attend_private.seed_leave(t,rid);$n$);
 anchor:=$f$update attend_private.employees set payload=jsonb_set(payload,'{leaveBalance}',to_jsonb((emp->>'leaveBalance')::numeric-n))||jsonb_build_object('leaveConsumed',(emp->>'leaveConsumed')::numeric+n)where id=req.employee_id;$f$;
 if position(anchor in def)=0 then raise exception 'LEAVE_DEBIT_ANCHOR';end if;def:=replace(def,anchor,$n$if not exists(select from attend_private.leave_openings where tenant_id=t and employee_id=req.employee_id and category='annual')then
$n$||anchor||$n$end if;
if coalesce(old->>'leaveType','annual')='unpaid'then
 for leave_row in select to_char(z.day,'YYYY-MM')as mon,sum(round((emp->>'salary')::numeric/(attend_private.employee_policy(t,req.employee_id,z.day)->>'dayDivisor')::numeric,2))as amount from attend_private.request_units(t,req.employee_id,old)z group by to_char(z.day,'YYYY-MM')loop
 insert into attend_private.adjustments(tenant_id,employee_id,month,payload)values(t,req.employee_id,leave_row.mon,jsonb_build_object('kind','deduction','mode','cash','value',leave_row.amount,'amount',leave_row.amount,'reason','إجازة بدون مرتب / Unpaid leave','leaveRequestId',req.id));end loop;
end if;$n$);
 def:=replace(def,$f$else raise exception 'UNKNOWN_COMMAND';end if;$f$,$n$elsif kind in('holiday.save','holiday.delete')then result:=attend_private.holiday_command(t,c);
else raise exception 'UNKNOWN_COMMAND';end if;$n$);execute def;
 def:=pg_get_functiondef('attend_private.reconcile()'::regprocedure);anchor:='localnow:=now()at time zone tz;';if position(anchor in def)=0 then raise exception 'LEAVE_RECONCILE_ANCHOR';end if;def:=replace(def,anchor,anchor||'perform attend_private.seed_leave(co.id);');execute def;
 def:=pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure);def:=replace(def,$f$'requestLimits',coalesce(p->'requestLimits','{}')$f$,$n$'requestLimits',coalesce(p->'requestLimits','{}'),'leaveSettings',p->'leaveSettings'$n$);def:=replace(def,'return outjson;end',$n$if r<>'support'and(attend_private.is_live(t)or pr='platform_owner')then
 perform attend_private.seed_leave(t);
 outjson:=outjson||jsonb_build_object('holidays',(select coalesce(jsonb_agg(jsonb_build_object('day',day,'name',name,'revision',revision)order by day),'[]')from attend_private.company_holidays where tenant_id=t and day between(current_date-366)and(current_date+730)),
 'leaveBalances',(select coalesce(jsonb_object_agg(x->>'id',(select jsonb_object_agg(cat,jsonb_build_object('remaining',attend_private.leave_available(t,(x->>'id')::uuid,cat,(now()at time zone(c->'policy'->>'timezone'))::date),'available',attend_private.leave_available(t,(x->>'id')::uuid,cat,(now()at time zone(c->'policy'->>'timezone'))::date,true)))from unnest(array['annual','sick','casual','unpaid'])cat)),'{}')from jsonb_array_elements(outjson->'employees')x where exists(select from attend_private.leave_openings where tenant_id=t and employee_id=(x->>'id')::uuid)and(r in('owner','platform_owner','hr')or x->>'id'=emp::text)),
 'leaveConflicts',(select coalesce(jsonb_object_agg(q->>'id',jsonb_build_object('count',(select count(*)from attend_private.requests other join attend_private.employees a on a.tenant_id=t and a.id=(q->>'employeeId')::uuid join attend_private.employees b on b.tenant_id=t and b.id=other.employee_id where other.tenant_id=t and other.employee_id<>a.id and a.payload->>'branchId'=b.payload->>'branchId'and other.payload->>'kind'='leave'and other.payload->>'status'in('pending','approved')and(other.payload->>'start')::date<=(q->>'end')::date and(other.payload->>'end')::date>=(q->>'start')::date and exists(select from attend_private.request_units(t,a.id,q)x join attend_private.request_units(t,b.id,other.payload)y on x.day=y.day)))),'{}')from jsonb_array_elements(outjson->'requests')q where q->>'kind'='leave'and q->>'status'='pending'));
end if;return outjson;end$n$);execute def;
end$p$;

-- The per-category ledger is validated before approval. Keep the legacy
-- balance check for annual leave and never skip workday/overlap checks.
do $migration$
declare
  def text := pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
  anchor text := $a$(emp->>'leaveBalance')::numeric<n$a$;
  guarded text := $g$(coalesce(old->>'leaveType','annual')='annual' and (emp->>'leaveBalance')::numeric<n)$g$;
begin
  if position(guarded in def)>0 then return; end if;
  if array_length(string_to_array(def,anchor),1)<>2 or
     position('validate_entitlement_request(t,req.employee_id,old,req.id,true)' in def)=0 or
     position('validate_typed_leave' in pg_get_functiondef('attend_private.validate_entitlement_request(uuid,uuid,jsonb,uuid,boolean)'::regprocedure))=0
  then raise exception 'Unexpected approval implementation'; end if;
  execute replace(def,anchor,guarded);
end $migration$;
