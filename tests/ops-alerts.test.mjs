// Problem alerts for the platform owner: triggers (browser errors, payments, failed renewals), the 15-minute watch
// (background jobs, cron, queues, storage, uptime), the push throttle, and the desk page (owner only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {rebuild} from '../scripts/db-rebuild.mjs';

test('ops alerts on the rebuilt database', {timeout: 600000}, async () => {
  const {db} = await rebuild({keepOpen: true});
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const claims = async c => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const as = async (c, sql, args = []) => { await claims(c); try { return (await db.query(sql, args)).rows[0]?.r; } finally { await claims(null); } };
  const user = async email => { const u = randomUUID(); await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`, [u, email]); await db.query('insert into auth.sessions(id,user_id) values($1,$1) on conflict do nothing', [u]); return {u, c: {sub: u, session_id: u, role: 'authenticated'}}; };
  const pushes = async u => Number((await one(`select count(*) n from attend_private.push_jobs where user_id=$1 and path='/desk/?alerts=1'`, [u])).n);
  const alert = key => one(`select * from attend_private.ops_alerts where key like $1`, [key]);
  try {
    const owner = await user('owner@hodoory.example'), agent = await user('agent@hodoory.example');
    await db.query(`insert into attend_private.platform_staff(user_id,role,active) values($1,'platform_owner',true)`, [owner.u]);
    await db.query(`insert into attend_private.support_agents(user_id,name) values($1,'منى')`, [agent.u]);

    // A new browser error pushes once; the same error again only counts.
    const err = {day: new Date().toISOString().slice(0, 10), kind: 'runtime', message: 'TypeError: x is null', page: '/'};
    for (const fp of ['f1', 'f2']) await db.query(`insert into attend_private.client_errors(day,fingerprint,kind,message,page,role) values($1,$2,$3,$4,$5,'employee')`, [err.day, fp, err.kind, err.message, err.page]);
    const e = await alert('error:%');
    assert.equal(e.hits, 2); assert.equal(e.severity, 'warn');
    assert.equal(await pushes(owner.u), 1, 'one push for the same error within 6 hours');
    assert.equal(await pushes(agent.u), 0, 'alerts go to the platform owner only');

    // Payment sent to review → critical alert.
    const t = randomUUID();
    await db.query(`insert into attend_private.tenants(id,payload) values($1,'{"name":"شركة النور"}')`, [t]);
    const a = (await one(`insert into attend_private.billing_attempts(tenant_id,plan,purpose,amount_minor,integration_id,state) values($1,'standard','renew',69900,1,'pending') returning id`, [t])).id;
    await db.query(`update attend_private.billing_attempts set state='review' where id=$1`, [a]);
    const p = await alert('payment:%');
    assert.equal(p.severity, 'critical'); assert.match(p.body, /شركة النور/);
    assert.equal(await pushes(owner.u), 2);

    // Failed auto-renewal email → alert.
    await db.query(`insert into attend_private.mail_outbox(tenant_id,to_email,kind,payload) values($1,'boss@example.invalid','card_failed','{}')`, [t]);
    assert.ok(await alert('renew:%'));

    // The watch: no maintenance/push runs → critical; uptime probe is sent, then a bad answer alerts.
    let w = (await one(`select attend_private.ops_watch() r`)).r;
    assert.ok(w.alerts >= 2);
    assert.ok(await alert('worker:maintenance')); assert.ok(await alert('worker:push'));
    assert.equal(await alert('uptime:app'), undefined, 'first run only sends the probe');
    await db.query(`update attend_private.ops_probes set sent_at=now()-interval '5 minutes'`);
    await db.query(`insert into net._http_response(id,status_code) values(1,503)`);
    await db.query(`insert into attend_private.worker_runs(job,ok,detail) values('maintenance',true,'{}'),('push',true,'{}'),('transition-sync',false,'{}')`);
    await db.query(`insert into cron.job(jobname,schedule,command) values('hodoory-x','* * * * *','select 1') on conflict do nothing`);
    await db.query(`insert into cron.job_run_details(jobid,status,return_message,start_time) select jobid,'failed','boom',now() from cron.job where jobname='hodoory-x'`);
    await db.query(`insert into attend_private.r2_objects(bucket,path,size_bytes) values('attend-support','x/a.jpg',9000000000)`);
    w = (await one(`select attend_private.ops_watch() r`)).r;
    assert.equal((await alert('uptime:app')).severity, 'critical');
    assert.ok(await alert('worker-failed:transition-sync'));
    assert.match((await alert('cron:hodoory-x')).body, /boom/);
    assert.ok(await alert('storage:r2'));

    // Desk page: owner only, list → review → test.
    await assert.rejects(as(agent.c, `select public.hodoory_ops('list') r`), /FORBIDDEN/);
    let list = await as(owner.c, `select public.hodoory_ops('list') r`);
    assert.ok(list.open >= 8); assert.ok(list.alerts.every(x => x.new));
    list = await as(owner.c, `select public.hodoory_ops('review',$1) r`, [{key: 'uptime:app'}]);
    assert.equal(list.alerts.find(x => x.key === 'uptime:app').new, false);
    list = await as(owner.c, `select public.hodoory_ops('review') r`);
    assert.equal(list.open, 0);
    const before = await pushes(owner.u);
    list = await as(owner.c, `select public.hodoory_ops('test') r`);
    assert.equal(await pushes(owner.u), before + 1, 'test alert reaches the phone');
    assert.equal(list.open, 1);
  } finally {
    await db.close();
  }
});
