import{generateKeyPairSync,privateDecrypt,createDecipheriv}from'node:crypto';import{writeFile,readFile,mkdir,rm}from'node:fs/promises';import{join}from'node:path';
const base=process.env.RUNNER_TEMP;if(!base||!process.env.GITHUB_RUN_ID)throw Error('RUNNER_ONLY');const dir=join(base,'hodoory-live-key');await mkdir(dir,{recursive:true});
if(process.argv[2]==='generate'){const{publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});await writeFile(join(dir,'public.pem'),publicKey);await writeFile(join(dir,'private.pem'),privateKey,{mode:0o600});console.log('Created ephemeral public-key envelope for run '+process.env.GITHUB_RUN_ID);}
else if(process.argv[2]==='receive'){
 const endpoint='https://api.github.com/repos/Eyadnour90/transition-attend-saas/contents/.github/live-qa-sealed.json?ref=qa%2Fhodoory-live-acceptance';let payload;
 for(let n=0;n<240;n++){try{const r=await fetch(endpoint,{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(10000)});if(r.ok){const d=await r.json(),p=JSON.parse(Buffer.from(d.content,'base64').toString());if(p.runId===process.env.GITHUB_RUN_ID){payload=p;break;}}}catch{}await new Promise(r=>setTimeout(r,5000));}
 if(!payload)throw Error('NO_CURRENT_RUN_ENVELOPE');
 const key=privateDecrypt({key:await readFile(join(dir,'private.pem')),oaepHash:'sha256'},Buffer.from(payload.key,'base64')),d=createDecipheriv('aes-256-gcm',key,Buffer.from(payload.iv,'base64'));d.setAuthTag(Buffer.from(payload.tag,'base64'));const cfg=JSON.parse(Buffer.concat([d.update(Buffer.from(payload.body,'base64')),d.final()]).toString());
 if(!/^qa-live-20261109-[a-f0-9]{8}$/.test(cfg.marker)||cfg.users?.length!==8||cfg.companies?.length!==2)throw Error('FIXTURE_SCOPE_INVALID');
 const mask=value=>{if(typeof value==='string')console.log('::add-mask::'+value)};mask(cfg.password);for(const m of Object.values(cfg.mailboxes||{})){mask(m.password);mask(m.token)}
 const path=join(base,'hodoory-live-config.json');await writeFile(path,JSON.stringify(cfg),{mode:0o600});await writeFile(process.env.GITHUB_ENV,'HODOORY_LIVE_CONFIG='+path+'\n',{flag:'a'});await rm(join(dir,'private.pem'));console.log('Opened current-run QA fixture envelope; private key removed.');
}
