-- Apply after schema.sql and storage.sql. No card numbers or CVC are stored here.
create table attend_private.billing_profiles(tenant_id uuid primary key references attend_private.tenants(id),user_id uuid not null references auth.users(id),payload jsonb not null,created_at timestamptz not null default now());
create table attend_private.trial_claims(user_id uuid primary key references auth.users(id),tenant_id uuid not null unique references attend_private.tenants(id),started_at timestamptz not null default now(),ends_at timestamptz not null,provider_reference text not null);
create table attend_private.worker_config(key text primary key,payload jsonb not null);
create table attend_private.tour_claims(ip_hash text primary key,token_hash text unique not null,started_at timestamptz not null default now(),expires_at timestamptz not null);
create table attend_private.worker_runs(id bigint generated always as identity primary key,job text not null,ok boolean not null,detail jsonb,at timestamptz not null default now());
create index hodoory_billing_user on attend_private.billing_profiles(user_id);
create index hodoory_worker_runs_at on attend_private.worker_runs(at);
alter table attend_private.media alter column employee_id drop not null;
alter table attend_private.messages add column attachment_id uuid references attend_private.media(id) on delete set null;
create index hodoory_message_attachment on attend_private.messages(attachment_id);
do $$declare tab text;begin foreach tab in array array['billing_profiles','trial_claims','worker_config','tour_claims','worker_runs']loop execute format('alter table attend_private.%I enable row level security',tab);execute format('revoke all on attend_private.%I from public,anon,authenticated',tab);end loop;end$$;
-- Platform owner assignment is a separate operator action after verified email ownership.
create function attend_private.identity()returns jsonb language plpgsql security definer set search_path='' as $$declare pr text;begin
if auth.uid()is null then raise exception 'UNAUTHENTICATED';end if;pr:=attend_private.platform_role();return jsonb_build_object('role',coalesce(pr,'customer'),'companies',case when pr='platform_owner'then(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',payload->>'name','plan',payload->>'plan')order by created_at desc),'[]')from attend_private.tenants)else'[]'::jsonb end);end$$;
create function public.hodoory_identity()returns jsonb language sql security invoker set search_path='' as $$select attend_private.identity()$$;
revoke all on function attend_private.identity(),public.hodoory_identity()from public,anon;
grant execute on function attend_private.identity(),public.hodoory_identity()to authenticated;
create function attend_private.start(p jsonb)returns uuid language plpgsql security definer set search_path='' as $$declare t uuid;begin
if auth.uid()is null or not exists(select from auth.users where id=auth.uid()and email_confirmed_at is not null)then raise exception 'VERIFY_EMAIL_FIRST';end if;
if not(p ?& array['name','company','address','city','postalCode','phone','country','plan','paymentMethod','consent'])or p->>'plan'not in('standard','premium')or p->>'paymentMethod'not in('card','apple_pay')or p->>'consent'<>'true'then raise exception 'INVALID_PROFILE';end if;
if length(trim(p->>'name'))not between 2 and 100 or length(trim(p->>'company'))not between 1 and 80 or length(trim(p->>'address'))not between 3 and 300 or length(trim(p->>'city'))not between 2 and 100 or length(trim(p->>'postalCode'))not between 2 and 20 or length(trim(p->>'phone'))not between 7 and 30 or p->>'country'not in('EG','SA','AE')then raise exception 'INVALID_PROFILE';end if;
p:=jsonb_build_object('name',p->>'name','company',p->>'company','address',p->>'address','city',p->>'city','postalCode',p->>'postalCode','phone',p->>'phone','country',p->>'country','plan',p->>'plan','paymentMethod',p->>'paymentMethod','consent',true);
perform pg_advisory_xact_lock(hashtext(auth.uid()::text));select tenant_id into t from attend_private.members where user_id=auth.uid()and role='owner';
if t is null then t:=attend_private.onboard(p->>'company',p->>'plan');update attend_private.tenants set payload=payload||jsonb_build_object('billingStatus','pending_verification')where id=t;end if;
update attend_private.employees e set payload=jsonb_set(e.payload,'{name}',to_jsonb(p->>'name'))from attend_private.members m where m.tenant_id=t and m.user_id=auth.uid()and m.role='owner'and e.id=m.employee_id;
insert into attend_private.billing_profiles(tenant_id,user_id,payload)values(t,auth.uid(),p||jsonb_build_object('consentedAt',now(),'monthlyPriceMinor',case when p->>'plan'='premium'then 99900 else 69900 end,'currency','EGP','trialDays',15))on conflict(tenant_id)do update set payload=excluded.payload;
return t;end$$;
create function public.hodoory_start(p_profile jsonb)returns uuid language sql security invoker set search_path='' as $$select attend_private.start(p_profile)$$;
revoke all on function attend_private.start(jsonb),public.hodoory_start(jsonb)from public,anon;
grant execute on function attend_private.start(jsonb),public.hodoory_start(jsonb)to authenticated;
-- Trial activation is service-only, after provider-verified card setup. It never renews a trial.
create function attend_private.activate_trial(t uuid,reference text)returns jsonb language plpgsql security definer set search_path='' as $$declare profile attend_private.billing_profiles;finish timestamptz;begin
perform 1 from attend_private.tenants where id=t for update;select *into profile from attend_private.billing_profiles where tenant_id=t;
if profile.tenant_id is null or length(reference)<5 then raise exception 'VERIFIED_PAYMENT_METHOD_REQUIRED';end if;
if exists(select from attend_private.trial_claims where user_id=profile.user_id or tenant_id=t)then return '{"ok":true,"replayed":true}';end if;
finish:=now()+interval '15 days';insert into attend_private.trial_claims values(profile.user_id,t,now(),finish,reference);
update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',finish,'trialEndsAt',finish,'billingStatus','trial','paymentMethod',profile.payload->>'paymentMethod','plan',profile.payload->>'plan')where id=t;
insert into attend_private.audit(tenant_id,event,after_value)values(t,'subscription.trial.started',jsonb_build_object('endsAt',finish));return jsonb_build_object('ok',true,'endsAt',finish);end$$;
revoke all on function attend_private.activate_trial(uuid,text)from public,anon,authenticated;
create or replace function attend_private.is_live(t uuid)returns boolean language sql stable security definer set search_path='' as $$select (payload->>'expiresAt')::timestamptz+case when payload->>'billingStatus'='trial'then interval '0 days'else interval '3 days'end>now()from attend_private.tenants where id=t$$;
-- A short, checked service-only operator surface. Secrets remain in Vault/private tables.
create function attend_private.worker(action text,body jsonb)returns jsonb language plpgsql security definer set search_path='' as $$declare ip text;hash text;token text;tok text;pepper text;row attend_private.tour_claims;cfg jsonb;begin
if action='config.public'then return jsonb_build_object('vapidPublicKey',(select payload->>'publicKey'from attend_private.worker_config where key='vapid'),'standardPrice',699,'premiumPrice',999,'trialDays',15);
elsif action='authorize'then return to_jsonb(exists(select from vault.decrypted_secrets where name='hodoory_worker_secret'and decrypted_secret=body->>'token'));
elsif action='vapid.get'then return(select payload from attend_private.worker_config where key='vapid');
elsif action='vapid.put'then insert into attend_private.worker_config values('vapid',body)on conflict do nothing;return(select payload from attend_private.worker_config where key='vapid');
elsif action='run.log'then insert into attend_private.worker_runs(job,ok,detail)values(body->>'job',coalesce((body->>'ok')::boolean,false),body->'detail');delete from attend_private.worker_runs where at<now()-interval '7 days';return '{"ok":true}';
elsif action='owner.exists'then return jsonb_build_object('exists',exists(select from auth.users where lower(email)='eyad.nour.1@gmail.com'));
elsif action='trial.activate'then return attend_private.activate_trial((body->>'tenantId')::uuid,body->>'providerReference');
elsif action='tour.start'then
ip:=body->>'ip';if ip is null or ip!~'^[0-9a-fA-F:.]+$'or length(ip)>64 then raise exception 'IP_UNAVAILABLE';end if;
-- Cast normalizes equivalent IPv6 representations; secret pepper never leaves Vault.
ip:=host(ip::inet);select decrypted_secret into pepper from vault.decrypted_secrets where name='hodoory_tour_pepper';if pepper is null then raise exception 'TOUR_NOT_CONFIGURED';end if;
hash:=encode(extensions.hmac(ip,pepper,'sha256'),'hex');token:=encode(extensions.gen_random_bytes(32),'hex');tok:=encode(extensions.digest(token,'sha256'),'hex');
insert into attend_private.tour_claims(ip_hash,token_hash,expires_at)values(hash,tok,now()+interval '10 minutes')on conflict do nothing;if not found then raise exception 'TOUR_ALREADY_USED';end if;return jsonb_build_object('token',token,'expiresAt',now()+interval '10 minutes','remainingSeconds',600);
elsif action='tour.check'then
select *into row from attend_private.tour_claims where token_hash=encode(extensions.digest(coalesce(body->>'token',''),'sha256'),'hex');if row.ip_hash is null or row.expires_at<=now()then raise exception 'TOUR_EXPIRED';end if;
select decrypted_secret into pepper from vault.decrypted_secrets where name='hodoory_tour_pepper';ip:=host((body->>'ip')::inet);if row.ip_hash<>encode(extensions.hmac(ip,pepper,'sha256'),'hex')then raise exception 'TOUR_EXPIRED';end if;
return jsonb_build_object('expiresAt',row.expires_at,'remainingSeconds',greatest(0,extract(epoch from row.expires_at-now())));
else raise exception 'UNKNOWN_WORKER_ACTION';end if;end$$;
create function public.hodoory_worker(p_action text,p_body jsonb default '{}')returns jsonb language sql security invoker set search_path='' as $$select attend_private.worker(p_action,p_body)$$;
revoke all on function attend_private.worker(text,jsonb),public.hodoory_worker(text,jsonb)from public,anon,authenticated;
grant execute on function attend_private.worker(text,jsonb),public.hodoory_worker(text,jsonb)to service_role;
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
-- Realtime contains only invalidation events. Full data remains behind checked RPCs.
create function attend_private.can_listen(topic text)returns boolean language plpgsql stable security definer set search_path='' as $$declare target_tenant uuid;begin
if auth.uid()is null then return false;end if;if topic='hodoory:platform'then return coalesce(attend_private.platform_role()in('platform_owner','support'),false);end if;
if topic!~'^hodoory:[0-9a-f-]{36}$'then return false;end if;target_tenant:=substring(topic from 9)::uuid;
return attend_private.role_for(target_tenant)is not null or attend_private.platform_role()='support'and exists(select from attend_private.tickets where tenant_id=target_tenant and(assigned_to is null or assigned_to=auth.uid()));end$$;
revoke all on function attend_private.can_listen(text)from public,anon;
grant execute on function attend_private.can_listen(text)to authenticated;
create policy hodoory_broadcast_receive on realtime.messages for select to authenticated using(extension='broadcast'and attend_private.can_listen(realtime.topic()));
create function attend_private.broadcast_change()returns trigger language plpgsql security definer set search_path='' as $$declare t uuid;begin
if tg_table_name='tenants'then t:=new.id;else t:=new.tenant_id;end if;
perform realtime.send('{}'::jsonb,'changed','hodoory:'||t::text,true);
if tg_table_name='tenants'then perform realtime.send('{}'::jsonb,'changed','hodoory:platform',true);end if;return new;end$$;
revoke all on function attend_private.broadcast_change()from public,anon,authenticated;
create trigger hodoory_tenant_changes after insert or update on attend_private.tenants for each row execute function attend_private.broadcast_change();
-- Support images expire after 72h just like check-in images.
do $$declare def text;begin
select pg_get_functiondef('public.attend_service(text,jsonb)'::regprocedure)into def;
def:=replace(def,'''path'',object_path)', '''path'',object_path,''kind'',kind)');execute def;
select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;
def:=replace(def,'insert into attend_private.messages(ticket_id,user_id,author,name,body)values',E'if nullif(c->>''attachmentId'','''')is not null then\nselect *into media from attend_private.media where id=(c->>''attachmentId'')::uuid and tenant_id=t and user_id=auth.uid()and kind=''support''and used_at is null and expires_at>now()for update;if not found then raise exception ''INVALID_ATTACHMENT'';end if;update attend_private.media set used_at=now()where id=media.id;end if;\ninsert into attend_private.messages(ticket_id,user_id,author,name,body,attachment_id)values');
def:=replace(def,$find$trim(c->>'body'));$find$,$repl$trim(c->>'body'),nullif(c->>'attachmentId','')::uuid);$repl$);execute def;
select pg_get_functiondef('attend_private.workspace(uuid,text)'::regprocedure)into def;
def:=replace(def,'''at'',m.created_at)', '''at'',m.created_at,''attachmentPath'',(select object_path from attend_private.media where id=m.attachment_id and expires_at>now()))');execute def;
end$$;
create function attend_private.support_media(t uuid,u uuid,path text)returns jsonb language plpgsql security definer set search_path='' as $$declare target_tenant uuid;begin
if not exists(select from attend_private.members where tenant_id=t and user_id=u)and not exists(select from attend_private.platform_staff where user_id=u and active)then raise exception 'FORBIDDEN';end if;
if(select count(*)from attend_private.media where user_id=u and created_at>now()-interval '5 minutes')>=20 then raise exception 'MEDIA_RATE_LIMIT';end if;
insert into attend_private.media(tenant_id,user_id,employee_id,object_path,kind,expires_at)values(t,u,null,path,'support',now()+interval '72 hours')returning media.id into id;return jsonb_build_object('id',id);end$$;
create function public.hodoory_support_media(p_tenant uuid,p_user uuid,p_path text)returns jsonb language sql security invoker set search_path='' as $$select attend_private.support_media(p_tenant,p_user,p_path)$$;
revoke all on function attend_private.support_media(uuid,uuid,text),public.hodoory_support_media(uuid,uuid,text)from public,anon,authenticated;
grant execute on function attend_private.support_media(uuid,uuid,text),public.hodoory_support_media(uuid,uuid,text)to service_role;
create or replace function attend_private.media_read(path text)returns boolean language plpgsql stable security definer set search_path='' as $$declare m attend_private.media;r text;pr text;begin
if auth.uid()is null then return false;end if;select *into m from attend_private.media where object_path=path;if not found or(m.expires_at is not null and m.expires_at<=now())then return false;end if;r:=attend_private.role_for(m.tenant_id);pr:=attend_private.platform_role();if pr='platform_owner'then return true;end if;
if m.kind='support'then return exists(select from attend_private.messages msg join attend_private.tickets q on q.id=msg.ticket_id where msg.attachment_id=m.id and q.tenant_id=m.tenant_id and(r='owner'or q.creator_id=auth.uid()or pr='support'and(q.assigned_to=auth.uid()or q.assigned_to is null)));end if;
if not attend_private.is_live(m.tenant_id)then return false;end if;if m.kind='logo'then return r is not null;end if;
return r='owner'or m.user_id=auth.uid()or(r='manager'and exists(select from attend_private.members manager join attend_private.employees e on e.payload->>'branchId'=manager.branch_id::text where manager.tenant_id=m.tenant_id and manager.user_id=auth.uid()and e.tenant_id=m.tenant_id and e.id=m.employee_id));end$$;

-- Qualify media kind: PL/pgSQL command also has a kind variable.
do $$declare def text;begin select pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure)into def;def:=replace(def,'and kind=','and attend_private.media.kind=');execute def;end$$;
