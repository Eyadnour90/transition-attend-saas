-- «اسأل حضوري» بيتعلّم من الناس: الأسئلة اللي مااتفهمتش، واختيارات «تقصد إيه»، والتصحيحات، و«غير مفيد».
-- النص بيوصل من غير أسامي ولا أرقام (الواجهة بتشيلهم، والسيرفر بيشيل الأرقام والإيميلات وأسامي الموظفين تاني للأمان)، وبيتمسح بعد 180 يوم.
create table attend_private.ask_learn(
 id bigint generated always as identity primary key,
 at_time timestamptz not null default now(),
 tenant uuid not null references attend_private.tenants(id) on delete cascade,
 actor uuid not null,
 event text not null check(event in('miss','suggest','pick','fix','down','up')),
 question text not null check(length(question) between 1 and 300),
 understood text check(length(understood)<=300),
 picked text check(length(picked)<=300),
 reviewed_at timestamptz);
create index ask_learn_time on attend_private.ask_learn(at_time desc);
create index ask_learn_actor on attend_private.ask_learn(tenant,actor,at_time desc);
alter table attend_private.ask_learn enable row level security;
revoke all on attend_private.ask_learn from public,anon,authenticated;

create function attend_private.ask_mask(t uuid,v text)returns text language plpgsql stable security definer set search_path='' as $$
declare x text:=coalesce(v,'');nm text;w text;
begin
 x:=regexp_replace(x,'[[:alnum:]._%+-]+@[[:alnum:].-]+','«إيميل»','g');
 x:=translate(x,'٠١٢٣٤٥٦٧٨٩','0123456789');
 x:=regexp_replace(x,'[0-9]+([.,:/-][0-9]+)*','#','g');
 for nm in select coalesce(e.payload->>'name','') from attend_private.employees e where e.tenant_id=t order by length(coalesce(e.payload->>'name','')) desc loop
  if length(nm)>=3 then x:=replace(x,nm,'«اسم»');end if;
  foreach w in array regexp_split_to_array(nm,'\s+') loop if length(w)>=3 then x:=regexp_replace(x,'(^|\s|[لوب])'||regexp_replace(w,'([].*+?^${}()|[\\])','\\\1','g')||'(\s|$)','\1«اسم»\2','g');end if;end loop;
 end loop;
 return left(btrim(regexp_replace(x,'\s+',' ','g')),300);
end$$;
revoke all on function attend_private.ask_mask(uuid,text) from public,anon,authenticated;

create function public.hodoory_ask_learn(t uuid,p jsonb default '{}')returns boolean language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();r text:=attend_private.role_for(t);e text:=p->>'event';q text;
begin
 if a is null or r is null or r not in('owner','hr') or attend_private.preview_employee() is not null or not coalesce(attend_private.is_live(t),false) then raise exception 'FORBIDDEN';end if;
 if e is null or e not in('miss','suggest','pick','fix','down','up') then raise exception 'INVALID_EVENT';end if;
 if exists(select from attend_private.tenants where id=t and coalesce(payload->>'qa','')='true') then return false;end if;
 if (select count(*) from attend_private.ask_learn where tenant=t and actor=a and at_time>now()-interval '10 minutes')>=40 then return false;end if;
 q:=attend_private.ask_mask(t,p->>'question');
 if length(q)<2 then return false;end if;
 insert into attend_private.ask_learn(tenant,actor,event,question,understood,picked)
 values(t,a,e,q,nullif(attend_private.ask_mask(t,left(p->>'understood',300)),''),nullif(attend_private.ask_mask(t,left(p->>'picked',300)),''));
 delete from attend_private.ask_learn where at_time<now()-interval '180 days';
 return true;
end$$;
revoke all on function public.hodoory_ask_learn(uuid,jsonb) from public,anon;
grant execute on function public.hodoory_ask_learn(uuid,jsonb) to authenticated;

-- لوحة الدعم (صاحب المنصة بس): الأسئلة متجمّعة، و«اتراجع»
create function public.hodoory_ask_learning(p_action text default 'list',p_body jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare d int:=least(greatest(coalesce((p_body->>'days')::int,30),1),180);
begin
 if attend_private.desk_role() is distinct from 'owner' then raise exception 'FORBIDDEN';end if;
 if p_action='review' then
  update attend_private.ask_learn set reviewed_at=now() where reviewed_at is null and (nullif(p_body->>'question','') is null or question=p_body->>'question');
 elsif p_action<>'list' then raise exception 'UNKNOWN_ACTION';end if;
 return jsonb_build_object('items',coalesce((select jsonb_agg(z order by z.open desc,z.n desc,z.last desc) from(
  select l.question,count(*) n,count(distinct l.tenant) companies,max(l.at_time) last,
   count(*) filter(where l.reviewed_at is null)>0 open,
   (select jsonb_object_agg(event,c) from(select event,count(*) c from attend_private.ask_learn x where x.question=l.question and x.at_time>now()-make_interval(days=>d) group by event)ev) events,
   (array_agg(l.understood order by l.at_time desc) filter(where l.understood is not null))[1] understood,
   (array_agg(l.picked order by l.at_time desc) filter(where l.picked is not null))[1] picked
  from attend_private.ask_learn l where l.at_time>now()-make_interval(days=>d) group by l.question order by count(*) filter(where l.reviewed_at is null)>0 desc,count(*) desc limit 300)z),'[]'),
  'open',(select count(distinct question) from attend_private.ask_learn where reviewed_at is null and at_time>now()-make_interval(days=>d)));
end$$;
revoke all on function public.hodoory_ask_learning(text,jsonb) from public,anon;
grant execute on function public.hodoory_ask_learning(text,jsonb) to authenticated;
notify pgrst,'reload schema';
