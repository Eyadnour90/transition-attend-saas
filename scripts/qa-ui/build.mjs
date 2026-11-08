import{readFile}from'node:fs/promises';import{join}from'node:path';import{spawnSync}from'node:child_process';
const cfg=JSON.parse(await readFile(join(process.env.HODOORY_UI_WORKDIR,'public-env.json'),'utf8'));
if(new URL(cfg.NEXT_PUBLIC_SUPABASE_URL).origin!=='http://127.0.0.1:54321'||cfg.NEXT_PUBLIC_APP_ORIGIN!=='http://127.0.0.1:4173')throw Error('TEST_BUILD_MUST_BE_LOOPBACK_ONLY');
const r=spawnSync('npm',['run','build'],{env:{...process.env,...cfg,NEXT_TELEMETRY_DISABLED:'1'},stdio:'inherit'});process.exit(r.status??1);
