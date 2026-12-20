// Sends every browser error (with message, place in the code, page, release, company and role)
// to public.hodoory_log_error. Same errors are grouped on the server; noise is dropped here and there.
import{getClient}from'./client';
type Kind='runtime'|'promise'|'react'|'resource';
type Ctx=Window&{__hdTenant?:string;__hdRelease?:string;__hdErrorsInstalled?:boolean};
const NOISE=/^(uncaught )?script error\.?$|ResizeObserver loop|failed to fetch|load failed|networkerror when attempting|network request failed|internet connection appears to be offline|aborterror|the operation was aborted/i;
const EXTENSION=/^(chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i;
// The first file named in the stack is where the error came from.
const firstFrame=(stack?:string)=>((stack||'').match(/([a-z-]+:\/\/[^\s)]+)/i)?.[1]||'');
const sent=new Set<string>();let count=0;
export function reportError(kind:Kind,message:string,extra:{source?:string;line?:number;col?:number;stack?:string}={}){
 try{
  const msg=String(message||'').trim().slice(0,500),bare=msg.replace(/^uncaught\s+(\w*error:\s*)?/i,'');if(!msg||NOISE.test(bare)||EXTENSION.test(extra.source||'')||EXTENSION.test(firstFrame(extra.stack)))return;
  if(typeof navigator!=='undefined'&&!navigator.onLine)return;
  const key=kind+'|'+msg.replace(/[0-9]+/g,'#')+'|'+(extra.source||'')+'|'+(extra.line||0);if(sent.has(key)||count>=20)return;sent.add(key);count++;
  const w=window as Ctx,c=getClient();if(!c)return;
  void Promise.resolve(c.rpc('hodoory_log_error',{p:{kind,message:msg,source:(extra.source||'').slice(0,300),line:extra.line,col:extra.col,stack:(extra.stack||'').slice(0,2000),page:location.pathname,release:w.__hdRelease||'',tenant:w.__hdTenant||'',agent:navigator.userAgent.slice(0,300)}})).catch(()=>{});
 }catch{/* never let reporting break the page */}
}
export function installErrorReporter(){
 const w=window as Ctx;if(w.__hdErrorsInstalled)return;w.__hdErrorsInstalled=true;
 window.addEventListener('error',e=>{
  const t=e.target as (HTMLElement&{src?:string;href?:string})|null;
  // A script or stylesheet of the app failed to load (capture phase).
  if(t&&t!==(window as unknown)&&(t.tagName==='SCRIPT'||t.tagName==='LINK')){const src=t.src||t.href||'';if(src.includes('/_next/'))reportError('resource','Failed to load '+t.tagName.toLowerCase(),{source:src});return}
  const err=e.error as Error|undefined;reportError('runtime',e.message||err?.message||'',{source:e.filename,line:e.lineno,col:e.colno,stack:err?.stack});
 },true);
 window.addEventListener('unhandledrejection',e=>{const r=e.reason as Error|string|undefined;const msg=typeof r==='string'?r:r?.message||String(r||'');reportError('promise',msg,{stack:typeof r==='object'?r?.stack:undefined})});
}
export function setErrorContext(tenant:string){(window as Ctx).__hdTenant=tenant}
export function setErrorRelease(release:string){(window as Ctx).__hdRelease=release}
