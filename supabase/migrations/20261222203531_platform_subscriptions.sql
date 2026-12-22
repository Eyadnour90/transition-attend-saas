-- Subscriptions page for the platform owner (like Dawami's "الاشتراكات"): every company with its plan,
-- subscription state, expiry, owner contact, size and payments, plus extend / change plan / pause / note.
-- Platform owner only. Every change is written to the company's audit log.
create or replace function attend_private.platform_owner_ok()
returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce(auth.uid() is not null and exists(select from attend_private.platform_staff
    where user_id=auth.uid() and active and role='platform_owner'),false)
$f$;
revoke all on function attend_private.platform_owner_ok() from public,anon,authenticated;

create or replace function public.hodoory_platform_subscriptions(p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  b jsonb:=coalesce(p_body,'{}'::jsonb); t uuid; co attend_private.tenants; internal boolean; special boolean;
  exp timestamptz; nexp timestamptz; days integer; plan0 text; note0 text; left_s bigint; out jsonb;
begin
  if not attend_private.platform_owner_ok() then raise exception 'FORBIDDEN'; end if;
  if p_action='list' then
    with cc as (
      select x.id,x.created_at,x.payload p,attend_private.an_company_status(x.payload) st,
        exists(select from attend_private.internal_companies i where i.tenant_id=x.id) is_internal
      from attend_private.tenants x where coalesce(x.payload->>'qa','')<>'true'),
    rows as (
      select jsonb_build_object('id',cc.id,'name',cc.p->>'name','plan',coalesce(cc.p->>'plan','standard'),
        'status',case when cc.p ? 'pausedAt' then 'paused' when cc.is_internal then 'special' else cc.st end,
        'billingStatus',cc.p->>'billingStatus','expiresAt',cc.p->>'expiresAt','created',cc.created_at,
        'internal',cc.is_internal,'special',cc.is_internal or cc.st='special',
        'autoRenew',coalesce(cc.p->>'autoRenew','true')='true' and not cc.p ? 'cancelledAt',
        'card',(select c.masked_pan from attend_private.saved_cards c where c.tenant_id=cc.id and c.active order by c.created_at desc limit 1),
        'owner',coalesce(bp.payload->>'name',(select u.email from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=cc.id and m.role='owner' limit 1)),
        'email',(select u.email from attend_private.members m join auth.users u on u.id=m.user_id where m.tenant_id=cc.id and m.role='owner' limit 1),
        'phone',bp.payload->>'phone','city',bp.payload->>'city',
        'employees',(select count(*) from attend_private.employees e where e.tenant_id=cc.id and e.payload->>'active'='true'),
        'branches',(select count(*) from attend_private.branches r where r.tenant_id=cc.id),
        'paidTotal',(select coalesce(sum(a.amount_minor),0)/100.0 from attend_private.billing_attempts a where a.tenant_id=cc.id and a.state='confirmed'),
        'lastPaid',(select max(coalesce(a.applied_at,a.created_at)) from attend_private.billing_attempts a where a.tenant_id=cc.id and a.state='confirmed'),
        'payments',(select count(*) from attend_private.billing_attempts a where a.tenant_id=cc.id and a.state='confirmed'),
        'note',coalesce(cc.p->>'adminNote',''),'noteAt',cc.p->>'adminNoteAt',
        'pausedAt',cc.p->>'pausedAt','cancelledAt',cc.p->>'cancelledAt','cancelReason',cc.p->>'cancelReason') r,
        cc.is_internal,cc.st,cc.p
      from cc left join attend_private.billing_profiles bp on bp.tenant_id=cc.id)
    select jsonb_build_object('now',now(),
      'companies',coalesce((select jsonb_agg(r order by (r->>'created') desc) from rows),'[]'::jsonb),
      'totals',jsonb_build_object(
        'all',(select count(*) from rows),
        'active',(select count(*) from rows where r->>'status'='active'),
        'trial',(select count(*) from rows where r->>'status'='trial'),
        'cancelled',(select count(*) from rows where r->>'status'='cancelled'),
        'expired',(select count(*) from rows where r->>'status'='expired'),
        'paused',(select count(*) from rows where r->>'status'='paused'),
        'special',(select count(*) from rows where (r->>'special')::boolean),
        'expiring7',(select count(*) from rows where r->>'status' in('trial','active','cancelled') and (r->>'expiresAt')::timestamptz<now()+interval '7 days'),
        'mrr',(select coalesce(sum(attend_private.plan_price(r->>'plan')),0)/100.0 from rows where r->>'status'='active' and not is_internal),
        'paidAll',(select coalesce(sum(a.amount_minor),0)/100.0 from attend_private.billing_attempts a join attend_private.tenants x on x.id=a.tenant_id where a.state='confirmed' and coalesce(x.payload->>'qa','')<>'true')))
    into out;
    return out;
  end if;

  if p_action not in('extend','plan','pause','note') then raise exception 'INVALID_ACTION'; end if;
  begin t:=(b->>'tenant')::uuid; exception when others then raise exception 'NOT_FOUND'; end;
  select * into co from attend_private.tenants where id=t for update;
  if not found or coalesce(co.payload->>'qa','')='true' then raise exception 'NOT_FOUND'; end if;
  internal:=exists(select from attend_private.internal_companies where tenant_id=t);
  special:=internal or attend_private.is_special(t);
  exp:=(co.payload->>'expiresAt')::timestamptz;

  if p_action='note' then
    note0:=left(trim(coalesce(b->>'note','')),1000);
    update attend_private.tenants set payload=case when note0='' then payload-'adminNote'-'adminNoteAt'
      else payload||jsonb_build_object('adminNote',note0,'adminNoteAt',now()) end where id=t;
    insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.note',jsonb_build_object('length',length(note0)));
    return jsonb_build_object('ok',true);
  end if;

  if p_action='plan' then
    plan0:=b->>'plan';
    if plan0 not in('standard','premium') then raise exception 'INVALID_PLAN'; end if;
    if coalesce(co.payload->>'plan','standard')=plan0 then return jsonb_build_object('ok',true); end if;
    if plan0='standard' and ((select count(*) from attend_private.employees e where e.tenant_id=t and e.payload->>'active'='true')>30
       or (select count(*) from attend_private.branches r where r.tenant_id=t)>1) then raise exception 'PLAN_LIMIT'; end if;
    update attend_private.tenants set payload=payload||jsonb_build_object('plan',plan0) where id=t;
    insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)values(t,auth.uid(),'subscription.plan',
      jsonb_build_object('plan',co.payload->>'plan'),jsonb_build_object('plan',plan0));
    return jsonb_build_object('ok',true);
  end if;

  if special then raise exception 'SPECIAL_NO_PAYMENT'; end if;

  if p_action='extend' then
    if co.payload ? 'pausedAt' then raise exception 'PAUSED'; end if;
    if jsonb_typeof(b->'days') is distinct from 'number' then raise exception 'INVALID_DAYS'; end if;
    days:=(b->>'days')::numeric::integer;
    if days<1 or days>366 then raise exception 'INVALID_DAYS'; end if;
    nexp:=greatest(coalesce(exp,now()),now())+make_interval(days=>days);
    update attend_private.tenants set payload=payload||jsonb_build_object('expiresAt',to_char(nexp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')) where id=t;
    insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)values(t,auth.uid(),'subscription.extended',
      jsonb_build_object('expiresAt',co.payload->>'expiresAt'),jsonb_build_object('expiresAt',nexp,'days',days,'reason',left(coalesce(b->>'reason',''),300)));
    return jsonb_build_object('ok',true,'expiresAt',nexp);
  end if;

  -- pause: the company stops now (same lock as an expired subscription); resume gives back the time it had left.
  if jsonb_typeof(b->'on') is distinct from 'boolean' then raise exception 'INVALID_ACTION'; end if;
  if (b->>'on')::boolean then
    if co.payload ? 'pausedAt' then return jsonb_build_object('ok',true); end if;
    left_s:=greatest(0,floor(extract(epoch from coalesce(exp,now())-now())))::bigint;
    update attend_private.tenants set payload=payload||jsonb_build_object('pausedAt',now(),'pausedLeft',left_s,
      'pausedAutoRenew',coalesce(payload->>'autoRenew','true'),'autoRenew',false,
      'expiresAt',to_char((now()-interval '4 days') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')) where id=t;
    insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.paused',
      jsonb_build_object('leftSeconds',left_s,'reason',left(coalesce(b->>'reason',''),300)));
  else
    if not co.payload ? 'pausedAt' then return jsonb_build_object('ok',true); end if;
    -- At least one day so the owner can sign in and renew.
    nexp:=now()+make_interval(secs=>greatest(coalesce((co.payload->>'pausedLeft')::bigint,0),86400));
    update attend_private.tenants set payload=(payload-'pausedAt'-'pausedLeft'-'pausedAutoRenew')||jsonb_build_object(
      'autoRenew',coalesce(payload->>'pausedAutoRenew','true')='true',
      'expiresAt',to_char(nexp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')) where id=t;
    insert into attend_private.audit(tenant_id,actor_id,event,after_value)values(t,auth.uid(),'subscription.resumed_by_platform',jsonb_build_object('expiresAt',nexp));
  end if;
  return jsonb_build_object('ok',true);
end$f$;
revoke all on function public.hodoory_platform_subscriptions(text,jsonb) from public,anon;
grant execute on function public.hodoory_platform_subscriptions(text,jsonb) to authenticated;
