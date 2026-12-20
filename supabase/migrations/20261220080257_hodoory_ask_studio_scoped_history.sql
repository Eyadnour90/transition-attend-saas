-- No answer cache. Personal history is explicit opt-in, replays through live checks.
create table attend_private.ask_threads(
 tenant uuid references attend_private.tenants(id) on delete cascade,actor uuid not null,role_name text not null,
 thread uuid not null,questions jsonb not null,changed timestamptz not null default now(),
 primary key(tenant,actor,role_name,thread));
create table attend_private.ask_terms(
 tenant uuid references attend_private.tenants(id) on delete cascade,phrase text not null,
 target integer not null check(target between 1 and 10),actor uuid not null,primary key(tenant,phrase));
create table attend_private.ask_events(
 tenant uuid references attend_private.tenants(id) on delete cascade,actor uuid not null,
 at_time timestamptz not null default clock_timestamp(),event text not null,topic text not null);
create index ask_event_time on attend_private.ask_events(tenant,at_time desc);
alter table attend_private.ask_threads enable row level security;
alter table attend_private.ask_terms enable row level security;
alter table attend_private.ask_events enable row level security;
revoke all on attend_private.ask_threads,attend_private.ask_terms,attend_private.ask_events from public,anon,authenticated;

create function public.hodoory_ask_studio(t uuid,op text,p jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); r text:=attend_private.role_for(t); term text:=trim(p->>'term'); k text:=p->>'topic'; items jsonb:=p->'items';
begin
 if a is null or r is null or r not in ('owner','hr') or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) then raise exception 'FORBIDDEN'; end if;
 if op in ('miss','up','down','sensitive','draft') then
  if k is null or k not in ('financial','attendance','people','dates','names','other','leave','loans','compare','policy','negation') then raise exception 'INVALID_TOPIC';end if;
  if (select count(*) from attend_private.ask_events where tenant=t and actor=a and at_time>now()-interval '1 minute')>=100 then raise exception 'SLOW_DOWN';end if;
  insert into attend_private.ask_events(tenant,actor,event,topic) values(t,a,op,k);
  delete from attend_private.ask_events where tenant=t and at_time<now()-interval '90 days';
  return 'true';
 elsif op='save' then
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 40 or exists(select from jsonb_array_elements(items) v where jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 600) then raise exception 'INVALID_QUESTIONS';end if;
  insert into attend_private.ask_threads(tenant,actor,role_name,thread,questions) values(t,a,r,(p->>'thread')::uuid,items)
  on conflict(tenant,actor,role_name,thread)do update set questions=excluded.questions,changed=now();
  delete from attend_private.ask_threads where tenant=t and actor=a and role_name=r and thread in(select thread from attend_private.ask_threads where tenant=t and actor=a and role_name=r order by changed desc offset 30);
 elsif op='delete' then
  delete from attend_private.ask_threads where tenant=t and actor=a and role_name=r and thread=(p->>'thread')::uuid;
 elsif op in ('publish','remove') then
  if r<>'owner' or term is null or length(term) not between 4 and 80 or term!~'^[ء-ي ]+$' then raise exception 'FORBIDDEN';end if;
  if op='remove' then delete from attend_private.ask_terms where tenant=t and phrase=term;
  else
   if (select count(*) from attend_private.ask_terms where tenant=t)>=100 then raise exception 'LIMIT';end if;
   insert into attend_private.ask_terms(tenant,phrase,target,actor)values(t,term,(p->>'target')::integer,a) on conflict(tenant,phrase)do update set target=excluded.target,actor=a;
  end if;
 elsif op is distinct from 'list' then raise exception 'INVALID_OPERATION';end if;
 return jsonb_build_object(
 'threads',coalesce((select jsonb_agg(jsonb_build_object('id',thread,'items',questions,'at',changed) order by changed desc) from attend_private.ask_threads where tenant=t and actor=a and role_name=r),'[]'),
 'terms',coalesce((select jsonb_object_agg(phrase,target) from attend_private.ask_terms where tenant=t),'{}'),
 'counts',case when r='owner' then coalesce((select jsonb_agg(z) from (select event,topic,count(*) n from attend_private.ask_events where tenant=t and at_time>now()-interval '30 days' group by event,topic order by count(*) desc limit 50) z),'[]') else '[]'::jsonb end,
 'audit',case when r='owner' then coalesce((select jsonb_agg(z) from (select at_time,event,actor,topic from attend_private.ask_events where tenant=t and event in ('sensitive','draft') order by at_time desc limit 30) z),'[]')else '[]'::jsonb end);
end$$;
revoke all on function public.hodoory_ask_studio(uuid,text,jsonb) from public,anon;
grant execute on function public.hodoory_ask_studio(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
