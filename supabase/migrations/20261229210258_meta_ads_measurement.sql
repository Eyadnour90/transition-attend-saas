-- Eyad 2026-12-29: Meta Pixel + Conversions API for Hodoory ads. Browser events go through the `meta-events` edge
-- function; StartTrial (EGP 10 signup) and Purchase (renewal/upgrade) come from confirmed live payments only.
create table attend_private.meta_ctx(eh text primary key check(eh~'^[0-9a-f]{16}$'),fbp text,fbc text,ip text,ua text,url text,created_at timestamptz not null default now());
create table attend_private.meta_queue(id bigint generated always as identity primary key,event_id text not null unique,event_name text not null,event_time bigint not null,event_source_url text not null,
 user_data jsonb not null,custom_data jsonb not null,created_at timestamptz not null default now(),sent_at timestamptz,attempts integer not null default 0,next_at timestamptz not null default now(),last_error text);
alter table attend_private.meta_ctx enable row level security;alter table attend_private.meta_queue enable row level security;
revoke all on attend_private.meta_ctx,attend_private.meta_queue from public,anon,authenticated;
insert into attend_private.worker_config(key,payload)values('meta','{"pixel":null,"test":null}')on conflict(key)do nothing;

create function attend_private.meta_hash(p text)returns text language sql immutable set search_path='' as $f$
 select case when btrim(coalesce(p,''))='' then null else encode(sha256(convert_to(lower(btrim(p)),'UTF8')),'hex')end$f$;
create function attend_private.meta_phone(p text)returns text language sql immutable set search_path='' as $f$
 select case when d~'^01[0-9]{9}$' then '2'||d when d~'^00[0-9]{10,15}$' then substr(d,3) when d~'^[0-9]{10,15}$' then d end
 from(select regexp_replace(coalesce(p,''),'[^0-9]','','g')d)x$f$;

create function attend_private.meta_on_payment()returns trigger language plpgsql security definer set search_path='' as $f$
declare s attend_private.signups%rowtype;c attend_private.meta_ctx%rowtype;v_email text;v_phone text;u jsonb;d jsonb;
begin
 if new.state<>'confirmed' or old.state='confirmed' or attend_private.paymob_mode()<>'live' then return new;end if;
 select * into s from attend_private.signups x where x.id=new.signup_id or(new.signup_id is null and x.tenant_id=new.tenant_id)order by x.created_at desc limit 1;
 v_email:=s.email;v_phone:=attend_private.meta_phone(s.profile->>'phone');
 if v_email is null or v_email like '%@hodoory.test' then return new;end if;
 select * into c from attend_private.meta_ctx x where x.eh=left(s.token_hash,16);
 u:=jsonb_strip_nulls(jsonb_build_object('em',case when v_email is not null then jsonb_build_array(attend_private.meta_hash(v_email))end,'ph',case when v_phone is not null then jsonb_build_array(attend_private.meta_hash(v_phone))end,
  'external_id',jsonb_build_array(attend_private.meta_hash(s.id::text)),'client_ip_address',c.ip,'client_user_agent',c.ua,'fbp',c.fbp,'fbc',c.fbc));
 d:=jsonb_build_object('value',new.amount_minor/100.0,'currency','EGP','content_name',new.plan)
  ||case when new.purpose='setup' then jsonb_build_object('predicted_ltv',case new.plan when 'premium' then 999 else 699 end*12)else '{}'::jsonb end;
 insert into attend_private.meta_queue(event_id,event_name,event_time,event_source_url,user_data,custom_data)
 values('pay-'||new.id,case when new.purpose='setup' then 'StartTrial' else 'Purchase' end,extract(epoch from now())::bigint,'https://app.hodoory.com/',u,d)on conflict(event_id)do nothing;
 return new;
exception when others then return new; -- ads measurement never blocks a payment
end$f$;
create trigger meta_on_payment after update of state on attend_private.billing_attempts for each row execute function attend_private.meta_on_payment();

create function public.hodoory_meta_service(p_action text,p_body jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $f$
declare cfg jsonb;r jsonb;q attend_private.meta_queue%rowtype;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN';end if;
 select payload into cfg from attend_private.worker_config where key='meta';
 cfg:=jsonb_build_object('pixel',cfg->>'pixel','test',cfg->>'test');
 if p_action='config' then return cfg;
 elsif p_action='web' then
  if attend_private.rate_hit('meta:'||left(coalesce(p_body->>'ip',''),60),interval '1 hour')>600 then return jsonb_build_object('ok',false);end if;
  if p_body->>'eh'~'^[0-9a-f]{16}$' then
   insert into attend_private.meta_ctx(eh,fbp,fbc,ip,ua,url)values(p_body->>'eh',p_body->>'fbp',p_body->>'fbc',p_body->>'ip',p_body->>'ua',p_body->>'url')on conflict(eh)do nothing;
  end if;
  return cfg||jsonb_build_object('ok',true);
 elsif p_action='claim' then
  with k as(select id from attend_private.meta_queue where sent_at is null and attempts<8 and next_at<=now()and created_at>now()-interval '6 days' order by id limit 20 for update skip locked),
  z as(update attend_private.meta_queue m set next_at=now()+interval '3 minutes' from k where m.id=k.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'event_id',event_id,'event_name',event_name,'event_time',event_time,'event_source_url',event_source_url,'user_data',user_data,'custom_data',custom_data)),'[]')into r from z;return r;
 elsif p_action='done' then
  update attend_private.meta_queue set sent_at=case when(p_body->>'ok')::boolean then now()end,attempts=attempts+1,last_error=left(p_body->>'error',400),next_at=now()+interval '5 minutes'*power(2,attempts)
  where id=(p_body->>'id')::bigint returning * into q;
  if q.sent_at is null and q.attempts=3 then perform attend_private.ops_alert('meta:capi','أحداث ميتا مش بتوصل / Meta events failing',left(coalesce(q.last_error,''),200),interval '24 hours','warn');end if;
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'INVALID_ACTION';
end$f$;
revoke all on function public.hodoory_meta_service(text,jsonb)from public,anon,authenticated;
grant execute on function public.hodoory_meta_service(text,jsonb)to service_role;

create function attend_private.meta_dispatch()returns void language plpgsql security definer set search_path='' as $f$
begin
 delete from attend_private.meta_ctx where created_at<now()-interval '30 days';
 delete from attend_private.meta_queue where created_at<now()-interval '30 days';
 if exists(select from attend_private.meta_queue where sent_at is null and attempts<8 and next_at<=now())then
  perform net.http_post(url:='https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/meta-events?a=flush',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='hodoory_worker_secret')),body:='{}'::jsonb,timeout_milliseconds:=20000);
 end if;
end$f$;
revoke all on function attend_private.meta_hash(text),attend_private.meta_phone(text),attend_private.meta_on_payment(),attend_private.meta_dispatch()from public,anon,authenticated;
select cron.schedule('hodoory-meta','*/5 * * * *','select attend_private.meta_dispatch()');
