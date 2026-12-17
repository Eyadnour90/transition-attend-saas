export type CameraState={phase:'permission'|'preview'|'ready'|'paused'|'error';message:string};
export type LiveCamera={retry:()=>void;canCapture:()=>boolean;stop:()=>void};

function cameraError(error:any){
 if(['NotAllowedError','SecurityError'].includes(error?.name))return 'الكاميرا غير مسموح بها هنا. اسمح بالكاميرا لهذا التطبيق أو الموقع، ثم اضغط إعادة تشغيل الكاميرا.';
 if(error?.name==='NotFoundError')return 'لم يتم العثور على كاميرا. استخدم جهازًا به كاميرا.';
 if(error?.name==='NotReadableError')return 'تعذّر تشغيل الكاميرا. اقفل أي تطبيق آخر يستخدمها ثم اضغط إعادة تشغيل الكاميرا.';
 return 'تعذّر تشغيل الكاميرا. اضغط إعادة تشغيل الكاميرا وحاول مرة أخرى.';
}

export function openLiveCamera(video:HTMLVideoElement,report:(state:CameraState)=>void):LiveCamera{
 let generation=0,stalled=false,stopped=false,requestPending=false,permissionBlocked=false,suspended=document.visibilityState==='hidden',stream:MediaStream|null=null;
 let timer:ReturnType<typeof setTimeout>|undefined,phase:CameraState['phase']='permission',lastError='',playAttempt=0;
 let armPermission=()=>{};
 let trackCleanup:(()=>void)[]=[];
 const clearTimer=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined};
 const emit=(next:CameraState['phase'],message:string)=>{if(stopped)return;phase=next;if(next==='error')lastError=message;report({phase:next,message})};
 const healthy=()=>!!stream?.getVideoTracks().some(track=>track.readyState==='live'&&!track.muted);
 const canCapture=()=>!stopped&&!suspended&&phase==='ready'&&healthy()&&!video.paused&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0;
 function release(){
  ++playAttempt;clearTimer();for(const remove of trackCleanup)remove();trackCleanup=[];
  stream?.getTracks().forEach(track=>track.stop());stream=null;
  video.pause();video.srcObject=null;
 }
 function previewReady(){
  if(stopped||suspended||!stream||!healthy()||video.paused||video.readyState<2||!video.videoWidth||!video.videoHeight)return;
  clearTimer();emit('ready','الكاميرا جاهزة للتصوير');
 }
 function startPreview(){
  if(stopped||suspended||!stream)return;
  clearTimer();const attempt=++playAttempt;
  emit('preview','تم السماح بالكاميرا؛ جاري تجهيز الصورة…');
  // This timeout starts only AFTER access is granted; permission prompts are never timed out.
  timer=setTimeout(()=>{if(stopped||suspended||attempt!==playAttempt)return;release();emit('error','الكاميرا اتفتحت لكن المعاينة لم تبدأ. اضغط إعادة تشغيل الكاميرا.');},15000);
  try{
   const playing=video.play();
   Promise.resolve(playing).then(()=>{if(attempt===playAttempt)previewReady()}).catch(()=>{
    if(stopped||suspended||attempt!==playAttempt)return;
    clearTimer();emit('error','المتصفح أوقف المعاينة. اضغط إعادة تشغيل الكاميرا لتشغيلها مباشرة.');
   });
  }catch{clearTimer();emit('error','تعذّر بدء المعاينة. اضغط إعادة تشغيل الكاميرا.');}
 }
 async function acquire(){
  if(stopped||suspended||requestPending)return;
  release();
  if(!navigator.mediaDevices?.getUserMedia){emit('error','التصوير المباشر غير مدعوم هنا. افتح الرابط في Safari أو Chrome.');return}
  const sequence=++generation;stalled=false;requestPending=true;emit('permission','وافق على طلب السماح بالكاميرا إذا ظهر على جهازك…');
  // A slow user response must not discard a subsequently granted camera stream.
  function permissionDeadline(){
   clearTimer();
   timer=setTimeout(()=>{
    if(stopped||suspended||!requestPending||sequence!==generation)return;
    stalled=true;emit('error','طلب الكاميرا لسه ما ردّش. لو نافذة الإذن مفتوحة وافق عليها، أو اضغط إعادة تشغيل الكاميرا.');
   },35000);
  }
  armPermission=permissionDeadline;
  permissionDeadline();
  try{
   const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(sequence!==generation){acquired.getTracks().forEach(t=>t.stop());return}
   requestPending=false;clearTimer();
   if(stopped||suspended){acquired.getTracks().forEach(track=>track.stop());return}
   stream=acquired;
   for(const track of acquired.getVideoTracks()){
    const ended=()=>{if(stopped||suspended||stream!==acquired)return;release();emit('error','توقفت الكاميرا. اضغط إعادة تشغيل الكاميرا.');};
    const muted=()=>{if(stopped||suspended||stream!==acquired)return;startPreview()};
    const unmuted=()=>{if(stopped||suspended||stream!==acquired)return;startPreview()};
    track.addEventListener('ended',ended);track.addEventListener('mute',muted);track.addEventListener('unmute',unmuted);
    trackCleanup.push(()=>{track.removeEventListener('ended',ended);track.removeEventListener('mute',muted);track.removeEventListener('unmute',unmuted)});
   }
   video.srcObject=acquired;startPreview();
  }catch(error){
   if(sequence!==generation)return;requestPending=false;clearTimer();if(stopped)return;
   permissionBlocked=['NotAllowedError','SecurityError'].includes((error as any)?.name);lastError=cameraError(error);if(!suspended)emit('error',lastError);
  }
 }
 function pause(){if(stopped)return;suspended=true;release();emit('paused','الكاميرا متوقفة أثناء وجود التطبيق في الخلفية. ارجع للتطبيق لاستكمال التصوير.');}
 function resume(){
  if(stopped||document.visibilityState==='hidden')return;
  const wasSuspended=suspended;suspended=false;
  if(requestPending){armPermission();emit('permission','بانتظار رد جهازك على طلب الكاميرا…');return}
  // Returning from a system permission dialog can emit visibility events as well.
  if(permissionBlocked){emit('error',lastError);return}
  if(wasSuspended||!healthy())void acquire();else if(!canCapture())startPreview();
 }
 function visibility(){if(document.visibilityState==='hidden')pause();else resume()}
 const pageHide=()=>pause(),pageShow=()=>resume();
 const interrupted=()=>{if(!stopped&&!suspended&&stream&&phase==='ready')startPreview()};
 video.addEventListener('pause',interrupted);video.addEventListener('stalled',interrupted);
 video.addEventListener('loadeddata',previewReady);video.addEventListener('playing',previewReady);video.addEventListener('canplay',previewReady);
 document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);
 if(suspended)emit('paused','ارجع للتطبيق لبدء التصوير');else void acquire();
 return {
  canCapture,
  retry(){if(stopped||suspended)return;if(requestPending&&stalled){generation++;requestPending=false;void acquire();return}if(requestPending){emit('permission','بانتظار موافقتك على طلب الكاميرا؛ لن نفتح طلبًا مكررًا.');return}lastError='';permissionBlocked=false;if(healthy())startPreview();else void acquire()},
  stop(){if(stopped)return;stopped=true;release();video.removeEventListener('pause',interrupted);video.removeEventListener('stalled',interrupted);video.removeEventListener('loadeddata',previewReady);video.removeEventListener('playing',previewReady);video.removeEventListener('canplay',previewReady);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow)}
 };
}
