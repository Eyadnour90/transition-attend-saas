-- Effective monthly Egyptian payroll schedules. Keep previous versions for audit.
create table attend_private.pay4_rules(
 tenant uuid not null references attend_private.tenants(id) on delete cascade,
 starts text not null, version bigint generated always as identity primary key,
 settings jsonb not null, actor uuid not null, stamp timestamptz not null default now()
);
create index on attend_private.pay4_rules(tenant,starts desc,version desc);
alter table attend_private.pay4_rules enable row level security;
revoke all on attend_private.pay4_rules from public,anon,authenticated;

create function attend_private.pay4_schedule(t uuid,m text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select settings||jsonb_build_object('starts',starts,'version',version)
 from attend_private.pay4_rules where tenant=t and starts<=m order by starts desc,version desc limit 1),
 '{"starts":"2026-01","version":0,"minimum":2700,"maximum":16700,"employee":11,"employer":18.75,"fund":0.05,"exemption":20000,"cuts":[40000,55000,70000,200000,400000,1200000],"rates":[0,10,15,20,22.5,25,27.5],"skip":[600000,700000,800000,900000,1200000]}'::jsonb)
$$;

create function attend_private.pay4_tax(annual numeric,cfg jsonb) returns numeric
language plpgsql immutable set search_path='' as $$
declare income numeric:=greatest(0,floor(annual/10)*10);lo numeric:=0;hi numeric;due numeric:=0;first_band int:=0;
begin
 select count(*) into first_band from jsonb_array_elements_text(cfg->'skip') s(amount) where income>amount::numeric;
 for i in first_band..jsonb_array_length(cfg->'cuts') loop
  hi:=least(income,coalesce((cfg->'cuts'->>i)::numeric,income));
  due:=due+(hi-lo)*(cfg->'rates'->>i)::numeric/100;
  exit when hi=income;
  lo:=hi;
 end loop;
 return round(due,2);
end$$;

create function attend_private.pay4_set_schedule(t uuid,m text,args jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare cfg jsonb:=args->'settings';k text;x jsonb;prev numeric;until_m text;
begin
 if m<to_char(now() at time zone 'Africa/Cairo','YYYY-MM') then raise exception 'PAST_RULE';end if;
 if args->'version' is distinct from (attend_private.pay4_schedule(t,m)->'version') then raise exception 'STALE_PAY';end if;
 if jsonb_typeof(cfg) is distinct from 'object' or length(cfg::text)>5000 then raise exception 'INVALID_RULE';end if;
 if cfg-array['minimum','maximum','employee','employer','fund','exemption','rates','cuts','skip']<>'{}'::jsonb then raise exception 'INVALID_RULE';end if;
 foreach k in array array['minimum','maximum','employee','employer','fund','exemption'] loop
  if jsonb_typeof(cfg->k) is distinct from 'number' or (cfg->>k)::numeric not between 0 and (case when k in ('employee','employer','fund') then 100 else 1000000000 end) then raise exception 'INVALID_RULE';end if;
 end loop;
 if (cfg->>'maximum')::numeric<(cfg->>'minimum')::numeric then raise exception 'INVALID_RULE';end if;
 foreach k in array array['cuts','rates','skip'] loop
  if jsonb_typeof(cfg->k) is distinct from 'array' or jsonb_array_length(cfg->k)>31 then raise exception 'INVALID_RULE';end if;
  prev:=0;
  for x in select value from jsonb_array_elements(cfg->k) loop
   if jsonb_typeof(x)<>'number' or (x::text)::numeric not between 0 and (case when k='rates' then 100 else 1000000000 end)
    or (k<>'rates' and (x::text)::numeric<=prev) then raise exception 'INVALID_RULE';end if;
   prev:=(x::text)::numeric;
  end loop;
 end loop;
 if jsonb_array_length(cfg->'rates')<>1+jsonb_array_length(cfg->'cuts') or jsonb_array_length(cfg->'skip')>jsonb_array_length(cfg->'cuts') then raise exception 'INVALID_RULE';end if;
 select min(starts) into until_m from attend_private.pay4_rules where tenant=t and starts>m;
 if exists(select from attend_private.month_locks where tenant_id=t and month>=m and (until_m is null or month<until_m)) then raise exception 'MONTH_CLOSED';end if;
 if exists(select from attend_private.pay4_inputs where tenant=t and period>=m and (until_m is null or period<until_m)
 and (items->>'insured')::numeric not between (cfg->>'minimum')::numeric and (cfg->>'maximum')::numeric) then raise exception 'INSURANCE_CONFLICT';end if;
 insert into attend_private.pay4_rules(tenant,starts,settings,actor) values(t,m,cfg,auth.uid());
 update attend_private.pay4_runs set signature=null where tenant=t and period>=m and (until_m is null or period<until_m);
end$$;
revoke all on function attend_private.pay4_schedule(uuid,text),attend_private.pay4_tax(numeric,jsonb),attend_private.pay4_set_schedule(uuid,text,jsonb) from public,anon,authenticated;
do $patch$
declare d text;pair text[];
begin
 d:=pg_get_functiondef('attend_private.pay4_line(uuid,uuid,text)'::regprocedure);
 foreach pair slice 1 in array array[
 [$a$insbase numeric;$a$,$a$insbase numeric;cfg jsonb;$a$],
 [$a$if v?'insured' then$a$,$a$if v?'insured' or v->>'tax'='true' then cfg:=attend_private.pay4_schedule(t,m);end if;
 if v?'insured' then$a$],
 [$a$insbase*.11$a$,$a$insbase*(cfg->>'employee')::numeric/100$a$],
 [$a$insbase*.1875$a$,$a$insbase*(cfg->>'employer')::numeric/100$a$],
 [$a$attend_private.eg_salary_tax($a$,$a$attend_private.pay4_tax($a$],
 [$a$*12-20000)/12$a$,$a$*12-(cfg->>'exemption')::numeric,cfg)/12$a$],
 [$a$gross*.0005$a$,$a$gross*(cfg->>'fund')::numeric/100$a$]
 ] loop
 if position(pair[1] in d)=0 then raise exception 'Unexpected payroll formula %',pair[1];end if;
 d:=replace(d,pair[1],pair[2]);
 end loop;
 execute d;
 d:=pg_get_functiondef('public.payroll_four(uuid,text,text,jsonb)'::regprocedure);
 foreach pair slice 1 in array array[
 [$a$return result;$a$,$a$if (select upper(payload->'policy'->>'currency') from attend_private.tenants where id=t)='EGP' then
 result:=result||jsonb_build_object('schedule',attend_private.pay4_schedule(t,m),'currentMonth',to_char(now() at time zone 'Africa/Cairo','YYYY-MM'));
 end if;
 return result;$a$],
 [$a$if locked then raise exception 'MONTH_CLOSED';end if;$a$,$a$if locked then raise exception 'MONTH_CLOSED';end if;
 if op='schedule' then
 if not own or (select upper(payload->'policy'->>'currency') from attend_private.tenants where id=t) is distinct from 'EGP' then raise exception 'FORBIDDEN';end if;
 perform attend_private.pay4_set_schedule(t,m,args);
 return jsonb_build_object('saved',true);
 end if;
 if op='save' and args?'scheduleVersion' and args->'scheduleVersion' is distinct from (attend_private.pay4_schedule(t,m)->'version') then raise exception 'STALE_PAY';end if;$a$],
 [$a$left(m,4)<>'2026' or $a$,$a$$a$],
 [$a$REVIEW_TAX_YEAR$a$,$a$EGP_REQUIRED$a$],
 [$a$not between 2700 and 16700$a$,$a$not between (attend_private.pay4_schedule(t,m)->>'minimum')::numeric and (attend_private.pay4_schedule(t,m)->>'maximum')::numeric$a$]
 ] loop
 if position(pair[1] in d)=0 then raise exception 'Unexpected payroll RPC %',pair[1];end if;
 d:=replace(d,pair[1],pair[2]);
 end loop;
 execute d;
end $patch$;
