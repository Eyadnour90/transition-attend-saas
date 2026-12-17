import {useState,useRef,useEffect} from 'react';
import {openLiveCamera} from '../lib/live-camera';
import {attendanceLocation} from '../lib/attendance-location';
import {meters} from '../lib/device-distance';
import type {Lang,Branch} from '../lib/types';
export default function DeviceCheck({lang,branches}:{lang:Lang;branches:Branch[]}){
 const t=(a:string,b:string)=>lang==='ar'?a:b;
 const video=useRef<HTMLVideoElement>(null),stop=useRef(()=>{});
 const [camera,setCamera]=useState(''),[gps,setGps]=useState(''),[running,start]=useState(false);
 useEffect(()=>()=>stop.current(),[]);
 function check(){
 stop.current();start(true);setGps(t('جارٍ تحديد الموقع…','Finding location…'));
 const ctrl=new AbortController(),signal=ctrl.signal;
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){setCamera(t('افتح الرابط الآمن في متصفح يدعم الكاميرا','Open the secure site in a camera-enabled browser.'))}
 
 const cam=typeof navigator.mediaDevices?.getUserMedia==="function"&&window.isSecureContext?openLiveCamera(video.current!,v=>{
 if(signal.aborted)return;
 setCamera(v.phase==='ready'?t('الكاميرا جاهزة','Camera ready'):v.phase==='error'?(lang==='ar'?v.message:'Check camera permissions and close other camera apps.'):t('جارٍ تشغيل الكاميرا…','Starting camera…'));
 }):null;
 const timer=setTimeout(()=>{stop.current();start(false)},40000);
 stop.current=()=>{clearTimeout(timer);ctrl.abort();cam?.stop()};
 attendanceLocation(signal).then(({coords:c})=>{
 if(signal.aborted)return;
 const nearest=branches.map(b=>({b,d:meters(c.latitude,c.longitude,b)})).sort((a,b)=>Number(b.d<=b.b.radius)-Number(a.d<=a.b.radius)||a.d-b.d)[0];
 const accuracy=t('دقة الموقع ±','Accuracy ±')+Math.ceil(c.accuracy)+' m';
 if(!nearest){setGps(accuracy+t(' · لم يتم تعيين فرع',' · No assigned branch'));return}
 const {b,d}=nearest;
 setGps(accuracy+' · '+b.name+' · '+Math.round(d)+' m / '+b.radius+' m · '+(d<=b.radius?t('داخل النطاق','In range'):t('خارج النطاق. اقترب من الفرع وأعد الفحص.','Outside range. Move closer and retry.')));
 }).catch(()=>{if(!signal.aborted)setGps(t('تعذر تحديد الموقع بدقة. اسمح بالموقع الدقيق واقترب من نافذة وأعد الفحص.','Enable precise location, move near a window and retry.'))});
 }
 function end(){stop.current();start(false);setCamera('');setGps('')}
 return <details className="guide" onToggle={e=>{if(!e.currentTarget.open)end()}}>
 <summary>{t('فحص الكاميرا والموقع','Camera and location check')}</summary>
 <p>{t('اختبار على جهازك فقط. لا تُرفع صور ولا يُسجّل حضور. الدقة المطلوبة ٥٠ مترًا أو أفضل.','Local test only. No photo upload or clock-in. Required accuracy is 50 m or better.')}</p>
 <video ref={video} muted autoPlay playsInline hidden={!running}/>
 <p role="status">{camera}<br/>{gps}</p>
 <div className="guide-actions"><button className="button" onClick={check}>{t('بدء الفحص','Run check')}</button>{running&&<button className="button" onClick={end}>{t('إيقاف الفحص','Stop check')}</button>}</div>
 </details>
}
