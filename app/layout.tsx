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
// Startup delays are not release signals. Never force navigation before hydration.
const RESCUE=`(function(W,D){
 // Older WebKit may lack these helpers when a dependency first runs.
 if(!Promise.withResolvers)Object.defineProperty(Promise,'withResolvers',{configurable:true,writable:true,value:function(){
   var resolve,reject,promise=new this(function(a,b){resolve=a;reject=b});
   return {promise:promise,resolve:resolve,reject:reject};
 }});
 if(!Array.prototype.toSorted)Object.defineProperty(Array.prototype,'toSorted',{configurable:true,writable:true,value:function(compare){return Array.from(this).sort(compare)}});
 var panel=null,failed=false,slow=false,timer,watch;
 function stop(){
   clearInterval(watch);clearTimeout(timer);
   W.removeEventListener('error',error,true);
   W.removeEventListener('online',check);W.removeEventListener('offline',check);
   D.removeEventListener('visibilitychange',check);
   if(panel&&panel.parentNode)panel.parentNode.removeChild(panel);
   panel=null;
 }
 function retry(){
   if(W.__hdAlive)return stop();
   if(navigator.onLine===false)return check();
   var u=new URL(location.href);
   u.searchParams.set('r',String(Date.now()));
   location.replace(u.toString());
 }
 function check(){
   if(W.__hdAlive)return stop();
   if(D.hidden||!D.body)return;
   var offline=navigator.onLine===false;
   if(!failed&&!slow&&!offline){
     if(panel&&panel.parentNode)panel.parentNode.removeChild(panel);
     panel=null;return;
   }
   if(!panel){
     panel=D.createElement('aside');panel.id='hodoory-rescue';panel.dir='rtl';panel.setAttribute('role','status');
     panel.style.cssText='position:fixed;bottom:16px;left:12px;right:12px;margin:auto;max-width:420px;box-sizing:border-box;z-index:2147483647;background:#fffdf7;color:#24282d;border:1px solid #dcc699;border-radius:16px;box-shadow:0 4px 22px #0002;padding:16px;text-align:center;font:16px/1.6 system-ui,sans-serif';
     panel.innerHTML='<p style="margin:0 0 10px"></p><button type="button" style="background:#806018;color:white;border:0;border-radius:10px;padding:10px 20px;font:inherit">إعادة المحاولة · Retry</button>';
     panel.querySelector('button').onclick=retry;D.body.appendChild(panel);
   }
   var msg=offline?'الاتصال بالإنترنت مقطوع. اتأكد من اتصالك.':failed?'تعذّر تحميل ملفات حضوري. جرّب إعادة المحاولة.':'تحميل حضوري أخد وقت أطول من المعتاد. ممكن تنتظر أو تعيد المحاولة.';
   var p=panel.querySelector('p');if(p.textContent!==msg)p.textContent=msg;
   panel.querySelector('button').disabled=offline;
 }
 function error(e){
   var t=e.target;
   if(t&&t.tagName==='SCRIPT'&&String(t.src||'').indexOf('/_next/')>=0){failed=true;check()}
 }
 W.addEventListener('error',error,true);
 W.addEventListener('online',check);W.addEventListener('offline',check);
 D.addEventListener('visibilitychange',check);
 timer=setTimeout(function(){slow=true;check()},30000);
 watch=setInterval(check,500);
})(window,document);`;
// An installed app (standalone) opened on the public front page goes to the company link the user signed in from.
const HOME=`(function(){try{if(location.pathname!=='/'||location.search||location.hash)return;var s=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone===true;if(!s)return;var h=localStorage.getItem('hodoory-company-home')||'';if(h.length>2&&h.length<80&&h.charAt(0)==='/'&&h.charAt(1)!=='/'&&!/[^a-zA-Z0-9?=/-]/.test(h))location.replace(h)}catch(e){}})()`;
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl"><head><script dangerouslySetInnerHTML={{__html:RESCUE}}/><script dangerouslySetInnerHTML={{__html:HOME}}/></head><body><Runtime/><AppDeviceProvider>{children}</AppDeviceProvider></body></html>}



