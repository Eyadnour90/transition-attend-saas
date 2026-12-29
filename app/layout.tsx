import {Runtime} from '../components/account-health';
import type {Metadata} from 'next';
import './globals.css';
import './legal-nav.css';
import './readability.css';
import './owner.css';
import './company.css';
import './actions.css';
import './branding.css';
import './payment.css';
import './subscription.css';
import './employee-files.css';
import './features.css';
import './schedules.css';
import './permissions.css';
import './reports.css';
import './chat.css';
import {AppDeviceProvider} from '../components/app-actions';
export const metadata:Metadata={metadataBase:new URL('https://app.hodoory.com'),title:'Hodoory | حضوري',description:'حضوري: الحضور والإجازات والمرتبات لشركتك · Attendance, payroll and people — built around your company.',openGraph:{type:'website',siteName:'حضوري Hodoory',title:'حضوري | Hodoory',description:'الحضور والإجازات والمرتبات لشركتك في مكان واحد.',locale:'ar_EG',images:[{url:'/og-hodoory.jpg?v=1',width:1200,height:630,alt:'حضوري Hodoory'}]},twitter:{card:'summary_large_image',title:'حضوري | Hodoory',description:'الحضور والإجازات والمرتبات لشركتك في مكان واحد.',images:['/og-hodoory.jpg?v=1']},manifest:'/hodoory-install-v2.webmanifest',icons:{icon:[{url:'/favicon.ico?v=hodoory-brand-1',sizes:'any'},{url:'/favicon.png?v=hodoory-brand-1',type:'image/png',sizes:'48x48'}],apple:'/brand/hodoory-install-apple-v2.png'},appleWebApp:{capable:true,statusBarStyle:'default',title:'حضوري'}};
// Rescue: if the app code fails to load or the app has not started within 12s,
// reload once with a fresh copy; if that happens again within 90s, show a clear screen.
const RESCUE=`(function(){var W=window,K='hodoory-rescue',done=false;
function show(){if(done)return;done=true;var d=document.createElement('div');d.id='hodoory-rescue';d.setAttribute('role','alertdialog');
d.dir='rtl';d.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;width:100vw;height:100vh;box-sizing:border-box;z-index:2147483647;background:#f5f5f1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;color:#24282d';
d.innerHTML='<img src="/brand/hodoory-install-192-v2.png" width="72" height="72" alt="" style="border-radius:18px"><h2 style="margin:0;font-size:22px">في تحديث جديد لحضوري</h2><p style="margin:0;max-width:320px;line-height:1.7">التطبيق محتاج يحمّل النسخة الجديدة.</p><p dir="ltr" style="margin:0;color:#6b6352;font-size:14px">A new version of Hodoory is ready.</p><button type="button" style="background:#a8822b;color:#fff;border:0;border-radius:12px;padding:12px 28px;font:inherit;font-size:17px;cursor:pointer">تحديث الآن · Update now</button>';
d.querySelector('button').onclick=function(){hard(true)};(document.body||document.documentElement).appendChild(d);try{document.documentElement.style.overflow='hidden';scrollTo(0,0)}catch(e){}}
function hard(force){try{sessionStorage.setItem(K,String(Date.now()))}catch(e){}
var go=function(){var u=new URL(location.href);u.searchParams.set('r',Date.now());location.replace(u.toString())};
if(W.caches&&caches.keys){caches.keys().then(function(k){return Promise.all(k.map(function(x){return caches.delete(x)}))}).then(go,go)}else go()}
function fail(){if(W.__hdAlive)return;var last=0;try{last=+sessionStorage.getItem(K)||0}catch(e){}
if(Date.now()-last>90000)hard(false);else show()}
W.addEventListener('error',function(e){var t=e&&e.target;if(t&&t.tagName==='SCRIPT'&&String(t.src||'').indexOf('/_next/')>=0)fail()},true);
setTimeout(fail,12000)})();`;
// An installed app (standalone) opened on the public front page goes to the company link the user signed in from.
const HOME=`(function(){try{if(location.pathname!=='/'||location.search||location.hash)return;var s=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;if(!s)return;var h=localStorage.getItem('hodoory-company-home')||'';if(h.length>2&&h.length<80&&h.charAt(0)==='/'&&h.charAt(1)!=='/'&&!/[^a-zA-Z0-9?=/-]/.test(h))location.replace(h)}catch(e){}})()`;
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl"><head><script dangerouslySetInnerHTML={{__html:RESCUE}}/><script dangerouslySetInnerHTML={{__html:HOME}}/></head><body><Runtime/><AppDeviceProvider>{children}</AppDeviceProvider></body></html>}



