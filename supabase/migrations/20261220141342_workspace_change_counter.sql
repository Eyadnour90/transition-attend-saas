-- Incremental refresh ("nothing new, send nothing"), same idea as Dwaami's dwaami_sync.
-- attend_private.tenant_revs keeps one change counter per company. A deferred constraint trigger
-- on every company table bumps it once per transaction at commit time (the counter lock is taken
-- last, so it cannot deadlock with the row locks the transaction already holds).
-- public.hodoory_sync(tenant, rev) answers {unchanged:true} in a few bytes when the counter has
-- not moved, so the 30-second polling and Realtime invalidations stop re-reading the whole workspace.
create table if not exists attend_private.tenant_revs(
  tenant_id uuid primary key references attend_private.tenants(id) on delete cascade,
  rev bigint not null default 1,
  txid bigint,
  changed_at timestamptz not null default now());
alter table attend_private.tenant_revs enable row level security;
revoke all on attend_private.tenant_revs from public, anon, authenticated;

create or replace function attend_private.bump_tenant_rev() returns trigger language plpgsql security definer set search_path='' as $$
declare t uuid; rowdata jsonb := to_jsonb(case when tg_op='DELETE' then old else new end); key text := tg_argv[0];
begin
  if key='@ticket' then select k.tenant_id into t from attend_private.tickets k where k.id=(rowdata->>'ticket_id')::uuid;
  elsif key='@employee' then select e.tenant_id into t from attend_private.employees e where e.id=(rowdata->>'employee_id')::uuid;
  else t := (rowdata->>key)::uuid; end if;
  if t is null or not exists(select from attend_private.tenants where id=t) then return null; end if;
  insert into attend_private.tenant_revs as r(tenant_id,rev,txid,changed_at) values(t,1,txid_current(),now())
  on conflict(tenant_id) do update set rev=r.rev+1, txid=excluded.txid, changed_at=now()
  where r.txid is distinct from excluded.txid;
  return null;
end $$;
revoke all on function attend_private.bump_tenant_rev() from public, anon, authenticated;

do $$
declare r record; col text;
  skip text[] := array['tenant_revs','clock_codes','client_health','ask_events','billing_attempts','payment_events',
    'manager_days','hr5_events','transition_import_rows','transition_sync_items','trial_claims','terms_acceptances',
    'worker_runs','worker_config','push_jobs','portal_rate_limits','tour_claims','tour_visits','enrollment_limits'];
begin
  for r in select c.oid, c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='attend_private' and c.relkind='r' and not c.relname=any(skip) loop
    col := case when r.relname='tenants' then 'id'
                when r.relname='messages' then '@ticket'
                when r.relname='grants_chain' then '@employee' end;
    if col is null then
      select a.attname into col from pg_attribute a where a.attrelid=r.oid and a.attname in ('tenant_id','tenant') and not a.attisdropped limit 1;
    end if;
    if col is null then
      select a.attname into col from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1]
      where k.conrelid=r.oid and k.contype='f' and k.confrelid='attend_private.tenants'::regclass limit 1;
    end if;
    if col is not null then
      execute format('drop trigger if exists zz_tenant_rev on attend_private.%I', r.relname);
      execute format('create constraint trigger zz_tenant_rev after insert or update or delete on attend_private.%I deferrable initially deferred for each row execute function attend_private.bump_tenant_rev(%L)', r.relname, col);
    end if;
  end loop;
end $$;

insert into attend_private.tenant_revs(tenant_id) select id from attend_private.tenants on conflict do nothing;

create or replace function attend_private.sync(t uuid, known bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare current_rev bigint;
begin
  if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
  if t is null then raise exception 'TENANT_REQUIRED'; end if;
  if attend_private.role_for(t) is null and coalesce(attend_private.platform_role(),'')<>'support' then raise exception 'FORBIDDEN'; end if;
  select r.rev into current_rev from attend_private.tenant_revs r where r.tenant_id=t;
  current_rev := coalesce(current_rev, 0);
  return jsonb_build_object('rev', current_rev, 'unchanged', known is not null and known=current_rev);
end $$;
revoke all on function attend_private.sync(uuid,bigint) from public, anon, authenticated;
grant execute on function attend_private.sync(uuid,bigint) to authenticated;

create or replace function public.hodoory_sync(p_tenant uuid, p_rev bigint default null) returns jsonb
language sql stable set search_path='' as $$ select attend_private.sync(p_tenant, p_rev) $$;
revoke all on function public.hodoory_sync(uuid,bigint) from public, anon;
grant execute on function public.hodoory_sync(uuid,bigint) to authenticated;
