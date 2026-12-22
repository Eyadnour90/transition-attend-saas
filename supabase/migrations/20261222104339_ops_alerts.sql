-- Problem alerts for the platform owner (push on the phone + the desk's «التنبيهات» page), like Dwaami's ops_alert.
-- One row per problem key; a repeat only pushes again after p_every, and the desk marks problems as reviewed.

create table if not exists attend_private.ops_alerts(
  key text primary key,
  severity text not null default 'warn' check(severity in('info','warn','critical')),
  title text not null,
  body text not null default '',
  hits integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  last_sent_at timestamptz,
  reviewed_at timestamptz
);
create index if not exists ops_alerts_last_idx on attend_private.ops_alerts(last_at desc);
create table if not exists attend_private.ops_probes(
  id integer primary key,
  request_id bigint,
  sent_at timestamptz
);
alter table attend_private.ops_alerts enable row level security;
alter table attend_private.ops_probes enable row level security;

create or replace function attend_private.ops_alert(p_key text,p_title text,p_body text,p_every interval default interval '6 hours',p_severity text default 'warn')
returns void language plpgsql security definer set search_path to '' as $f$
declare a attend_private.ops_alerts%rowtype;
begin
  insert into attend_private.ops_alerts as o(key,severity,title,body) values(left(p_key,200),p_severity,left(p_title,120),left(coalesce(p_body,''),600))
  on conflict(key) do update set hits=o.hits+1,last_at=now(),title=excluded.title,body=excluded.body,severity=excluded.severity
  returning * into a;
  if a.last_sent_at is null or a.last_sent_at<now()-p_every then
    insert into attend_private.push_jobs(user_id,title,body,path)
    select ps.user_id,'⚠️ '||a.title,left(a.body,160),'/desk/?alerts=1' from attend_private.platform_staff ps where ps.active and ps.role='platform_owner';
    update attend_private.ops_alerts set last_sent_at=now() where key=a.key;
  end if;
end$f$;

-- A new browser error (first time today for that fingerprint).
create or replace function attend_private.ops_on_client_error()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  perform attend_private.ops_alert('error:'||left(md5(coalesce(new.message,'')),16),'خطأ عند مستخدم / User error',
    coalesce((select t.payload->>'name' from attend_private.tenants t where t.id=new.tenant_id)||' · ','')||coalesce(new.role||' · ','')||coalesce(new.page,'')||E'\n'||left(coalesce(new.message,''),300),
    interval '6 hours','warn');
  return new;
end$f$;
create or replace trigger ops_on_client_error after insert on attend_private.client_errors for each row execute function attend_private.ops_on_client_error();

-- Payments that need a human: a signup conflict or anything sent to review, and reversals.
create or replace function attend_private.ops_on_billing()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if new.state in('review','reversed') and new.state is distinct from old.state then
    perform attend_private.ops_alert('payment:'||new.id,case when new.state='review' then 'دفعة محتاجة مراجعة / Payment needs review' else 'دفعة اترجعت / Payment reversed' end,
      coalesce((select t.payload->>'name' from attend_private.tenants t where t.id=new.tenant_id),'تسجيل جديد')||' · '||new.purpose||' · '||(new.amount_minor/100.0)::text||' ج',interval '12 hours','critical');
  end if;
  return new;
end$f$;
create or replace trigger ops_on_billing after update of state on attend_private.billing_attempts for each row execute function attend_private.ops_on_billing();

-- Failed automatic renewals (the owner email is queued at the same time).
create or replace function attend_private.ops_on_mail()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if new.kind='card_failed' then
    perform attend_private.ops_alert('renew:'||coalesce(new.tenant_id::text,new.id::text),'تجديد تلقائي فشل / Auto-renewal failed',
      coalesce((select t.payload->>'name' from attend_private.tenants t where t.id=new.tenant_id),''),interval '12 hours','warn');
  end if;
  return new;
end$f$;
create or replace trigger ops_on_mail after insert on attend_private.mail_outbox for each row execute function attend_private.ops_on_mail();

-- Every 15 minutes: background jobs, failed cron runs, stuck email/push queues, storage, and the app itself (uptime).
create or replace function attend_private.ops_watch()
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare r record; n integer; st integer; gb numeric; pr attend_private.ops_probes%rowtype; found_alerts integer:=0;
begin
  -- maintenance runs every 5 minutes and push every minute.
  if not exists(select from attend_private.worker_runs w where w.job='maintenance' and w.ok and w.at>now()-interval '20 minutes') then
    perform attend_private.ops_alert('worker:maintenance','المهام الخلفية واقفة / Maintenance stopped','آخر تشغيل ناجح: '||coalesce((select max(w.at)::text from attend_private.worker_runs w where w.job='maintenance' and w.ok),'—'),interval '1 hour','critical'); found_alerts:=found_alerts+1;
  end if;
  if not exists(select from attend_private.worker_runs w where w.job='push' and w.at>now()-interval '10 minutes') then
    perform attend_private.ops_alert('worker:push','الإشعارات واقفة / Push stopped','مفيش تشغيل للإشعارات من 10 دقايق',interval '1 hour','critical'); found_alerts:=found_alerts+1;
  end if;
  for r in select w.job,count(*) c from attend_private.worker_runs w where not w.ok and w.at>now()-interval '15 minutes' group by 1 loop
    perform attend_private.ops_alert('worker-failed:'||split_part(r.job,':',1),'مهمة خلفية فشلت / Background job failed',r.job||' · '||r.c||' مرة',interval '6 hours','warn'); found_alerts:=found_alerts+1;
  end loop;
  for r in select j.jobname,count(*) c,max(d.return_message) msg from cron.job_run_details d join cron.job j on j.jobid=d.jobid
      where d.status='failed' and d.start_time>now()-interval '15 minutes' group by 1 loop
    perform attend_private.ops_alert('cron:'||r.jobname,'مهمة مجدولة فشلت / Scheduled job failed',r.jobname||' · '||left(coalesce(r.msg,''),200),interval '6 hours','warn'); found_alerts:=found_alerts+1;
  end loop;
  select count(*) into n from attend_private.mail_outbox m where m.sent_at is null and m.created_at<now()-interval '1 hour';
  if n>0 then perform attend_private.ops_alert('mail:stuck','إيميلات مااتبعتتش / Emails not sent',n||' إيميل مستني من أكتر من ساعة · '||coalesce((select left(m.last_error,150) from attend_private.mail_outbox m where m.sent_at is null and m.last_error is not null order by m.id desc limit 1),''),interval '6 hours','warn'); found_alerts:=found_alerts+1; end if;
  select count(*) into n from attend_private.push_jobs p where p.sent_at is null and p.created_at<now()-interval '15 minutes';
  if n>20 then perform attend_private.ops_alert('push:stuck','إشعارات متأخرة / Push backlog',n||' إشعار مستني من أكتر من 15 دقيقة',interval '6 hours','warn'); found_alerts:=found_alerts+1; end if;
  select round(coalesce(sum(o.size_bytes),0)/1073741824.0,2) into gb from attend_private.r2_objects o;
  if gb>=8 then perform attend_private.ops_alert('storage:r2','مساحة الملفات قربت تخلص / Storage almost full',gb||' جيجا من 10 (الخطة المجانية)',interval '24 hours','warn'); found_alerts:=found_alerts+1; end if;
  -- Uptime: read the previous probe, then send the next one.
  select * into pr from attend_private.ops_probes where id=1;
  if pr.request_id is not null and pr.sent_at<now()-interval '30 seconds' then
    select h.status_code into st from net._http_response h where h.id=pr.request_id;
    if st is null or st<>200 then
      perform attend_private.ops_alert('uptime:app','app.hodoory.com مش بيفتح / App is down','الرد: '||coalesce(st::text,'مفيش رد'),interval '1 hour','critical'); found_alerts:=found_alerts+1;
    end if;
  end if;
  insert into attend_private.ops_probes(id,request_id,sent_at) values(1,net.http_get('https://app.hodoory.com/hodoory-release.json?probe=1',timeout_milliseconds:=15000),now())
  on conflict(id) do update set request_id=excluded.request_id,sent_at=excluded.sent_at;
  return jsonb_build_object('alerts',found_alerts);
end$f$;
select cron.schedule('hodoory-ops-watch','*/15 * * * *','select attend_private.ops_watch()');

-- Desk «التنبيهات» page (platform owner only).
create or replace function public.hodoory_ops(p_action text,p_body jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  if attend_private.desk_role() is distinct from 'owner' then raise exception 'FORBIDDEN'; end if;
  if p_action='review' then
    update attend_private.ops_alerts set reviewed_at=now() where (nullif(p_body->>'key','') is null or key=p_body->>'key') and (reviewed_at is null or reviewed_at<last_at);
  elsif p_action='test' then
    perform attend_private.ops_alert('test:'||to_char(now(),'YYYYMMDDHH24MISS'),'تنبيه تجربة / Test alert','لو الإشعار ده وصلك على الموبايل، تنبيهات المشاكل شغّالة.',interval '1 minute','info');
  elsif p_action<>'list' then raise exception 'UNKNOWN_ACTION';
  end if;
  return jsonb_build_object('alerts',coalesce((select jsonb_agg(jsonb_build_object('key',a.key,'severity',a.severity,'title',a.title,'body',a.body,'hits',a.hits,'firstAt',a.first_at,'lastAt',a.last_at,
      'sentAt',a.last_sent_at,'new',a.reviewed_at is null or a.reviewed_at<a.last_at) order by (a.reviewed_at is null or a.reviewed_at<a.last_at) desc,a.last_at desc)
    from (select * from attend_private.ops_alerts order by last_at desc limit 200) a),'[]'::jsonb),
    'open',(select count(*) from attend_private.ops_alerts where reviewed_at is null or reviewed_at<last_at));
end$f$;
revoke all on function public.hodoory_ops(text,jsonb) from public,anon;
grant execute on function public.hodoory_ops(text,jsonb) to authenticated;