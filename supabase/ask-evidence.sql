-- Add-only read receipts. No text, employee identifiers or monetary values.
create table attend_private.ask_receipts(
 tenant uuid references attend_private.tenants(id) on delete cascade,
 actor uuid not null, at_time timestamptz not null default clock_timestamp(), source text not null, since_day date, until_day date);
create index ask_receipts_time on attend_private.ask_receipts(tenant,at_time desc);
create table attend_private.ask_catalog(slot int primary key check(slot between 1 and 10),actor uuid not null);
create table attend_private.ask_units(tenant uuid references attend_private.tenants(id) on delete cascade, phrase text not null, unit_name text not null, primary key(tenant,phrase));
alter table attend_private.ask_receipts enable row level security;
alter table attend_private.ask_catalog enable row level security;
alter table attend_private.ask_units enable row level security;
revoke all on attend_private.ask_receipts,attend_private.ask_catalog,attend_private.ask_units from public,anon,authenticated;

create function public.hodoory_ask_read(p_tenant uuid,src text,p_from date default null,p_to date default null,p_branch uuid default null,p_employee uuid default null,p_topic text default null,p_day date default null)returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); r text:=attend_private.role_for(p_tenant); payload jsonb;
begin
 if a is null or r is null or r not in ('owner','hr') or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(p_tenant),false) then raise exception 'FORBIDDEN';end if;
 case src
 when 'reports' then payload:=public.hodoory_reports(p_tenant,p_from,p_to);
 when 'policy' then payload:=public.hodoory_ask_policy(p_tenant,p_day,p_branch,p_employee);
 when 'operations' then payload:=public.hodoory_ask_operational(p_tenant,p_from,p_to,p_topic,p_branch,p_employee);
 when 'payroll' then payload:=public.hodoory_ask_payroll(p_tenant,p_from,p_to,p_branch,p_employee);
 when 'forecast' then
 if r<>'owner' or p_from is null then raise exception 'FORBIDDEN';end if;
 payload:=public.payroll_four(p_tenant,to_char(p_from,'YYYY-MM'),'view','{}'::jsonb);
 else raise exception 'INVALID_SOURCE';
 end case;
 insert into attend_private.ask_receipts(tenant,actor,source,since_day,until_day) values(p_tenant,a,src,case when src='policy' then p_day else p_from end,case when src='policy' then p_day when src='forecast' then p_from else p_to end);
 delete from attend_private.ask_receipts where tenant=p_tenant and at_time<now()-interval '90 days';
 return payload;
end$$;
revoke all on function public.hodoory_ask_read(uuid,text,date,date,uuid,uuid,text,date) from public,anon;
grant execute on function public.hodoory_ask_read(uuid,text,date,date,uuid,uuid,text,date) to authenticated;

-- Only fixed reviewed catalog indices can cross a tenant boundary.
create function public.hodoory_ask_catalog(t uuid,slot_id int default null,active boolean default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or attend_private.role_for(t) is distinct from 'platform_owner' or attend_private.preview_employee() is not null then raise exception 'FORBIDDEN';end if;
 if active then insert into attend_private.ask_catalog values(slot_id,auth.uid()) on conflict do nothing;
 elsif active is false then delete from attend_private.ask_catalog where slot=slot_id;end if;
 return coalesce((select jsonb_agg(slot) from attend_private.ask_catalog),'[]');
end$$;
revoke all on function public.hodoory_ask_catalog(uuid,int,boolean) from public,anon;
grant execute on function public.hodoory_ask_catalog(uuid,int,boolean) to authenticated;
create or replace function public.hodoory_ask_studio(t uuid,op text,p jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); r text:=attend_private.role_for(t); term text:=trim(p->>'term'); k text:=p->>'topic'; items jsonb:=p->'items';
begin
 if a is null or r is null or r not in ('owner','hr') or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) then raise exception 'FORBIDDEN'; end if;
 if op in ('miss','up','down','sensitive','draft') then
  if k is null or (k !~ '^(attendance|leave|loans|people|financial|other|policy|compare)[.](dates|names|negation|period|branch|person|general)$' and k not in ('financial','attendance','people','dates','names','other','leave','loans','compare','policy','negation')) then raise exception 'INVALID_TOPIC';end if;
  if (select count(*) from attend_private.ask_events where tenant=t and actor=a and at_time>now()-interval '1 minute')>=100 then raise exception 'SLOW_DOWN';end if;
  insert into attend_private.ask_events(tenant,actor,event,topic) values(t,a,op,k);
  delete from attend_private.ask_events where tenant=t and at_time<now()-interval '90 days';
  return 'true';
 elsif op='save' then
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 40 or exists(select from jsonb_array_elements(items) v where jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 4096) then raise exception 'INVALID_QUESTIONS';end if;
  insert into attend_private.ask_threads(tenant,actor,role_name,thread,questions) values(t,a,r,(p->>'thread')::uuid,items)
  on conflict(tenant,actor,role_name,thread)do update set questions=excluded.questions,changed=now();
  delete from attend_private.ask_threads where tenant=t and actor=a and role_name=r and thread in(select thread from attend_private.ask_threads where tenant=t and actor=a and role_name=r order by changed desc offset 30);
 elsif op='delete' then
  delete from attend_private.ask_threads where tenant=t and actor=a and role_name=r and thread=(p->>'thread')::uuid;
 elsif op in ('unit','forget_unit') then
 if r<>'owner' or term is null or length(term) not between 2 and 60 or term!~'^[ء-ي ]+$' then raise exception 'FORBIDDEN';end if;
 if op='unit' then
 if length(coalesce(p->>'unit','')) not between 2 and 60 or (select count(*) from attend_private.ask_units where tenant=t)>=100 then raise exception 'INVALID_UNIT';end if;
 insert into attend_private.ask_units values(t,term,p->>'unit') on conflict(tenant,phrase) do update set unit_name=excluded.unit_name;
 else delete from attend_private.ask_units where tenant=t and phrase=term;end if;
 elsif op in ('publish','remove') then
  if r<>'owner' or term is null or length(term) not between 4 and 80 or term!~'^[ء-ي ]+$' then raise exception 'FORBIDDEN';end if;
  if op='remove' then delete from attend_private.ask_terms where tenant=t and phrase=term;
  else
   if (select count(*) from attend_private.ask_terms where tenant=t)>=100 then raise exception 'LIMIT';end if;
   insert into attend_private.ask_terms(tenant,phrase,target,actor)values(t,term,(p->>'target')::integer,a) on conflict(tenant,phrase)do update set target=excluded.target,actor=a;
  end if;
 elsif op is distinct from 'list' then raise exception 'INVALID_OPERATION';end if;
 return jsonb_build_object(
 'units',case when r='owner' then coalesce((select jsonb_object_agg(phrase,unit_name) from attend_private.ask_units where tenant=t),'{}') else '{}'::jsonb end,
 'receipts',case when r='owner' then coalesce((select jsonb_agg(z) from (select actor,source,at_time,since_day,until_day from attend_private.ask_receipts where tenant=t order by at_time desc limit 50) z),'[]') else '[]'::jsonb end,
 'catalog',coalesce((select jsonb_agg(slot) from attend_private.ask_catalog),'[]'),
 'threads',coalesce((select jsonb_agg(jsonb_build_object('id',thread,'items',questions,'at',changed) order by changed desc) from attend_private.ask_threads where tenant=t and actor=a and role_name=r),'[]'),
 'terms',coalesce((select jsonb_object_agg(phrase,target) from attend_private.ask_terms where tenant=t),'{}'),
 'counts',case when r='owner' then coalesce((select jsonb_agg(z) from (select event,topic,count(*) n from attend_private.ask_events where tenant=t and at_time>now()-interval '30 days' group by event,topic order by count(*) desc limit 50) z),'[]') else '[]'::jsonb end,
 'audit',case when r='owner' then coalesce((select jsonb_agg(z) from (select at_time,event,actor,topic from attend_private.ask_events where tenant=t and event in ('sensitive','draft') order by at_time desc limit 30) z),'[]')else '[]'::jsonb end);
end$$;
revoke all on function public.hodoory_ask_studio(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_ask_studio(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
