export function attendanceLocation(signal:AbortSignal,afterTimestamp=0):Promise<GeolocationPosition>{
 return new Promise((resolve,reject)=>{
  const geo=navigator.geolocation;
  if(!geo||signal.aborted){reject(Error('INVALID_LOCATION'));return}
  let watcher:number|undefined,interval:ReturnType<typeof setTimeout>,done=false,version=0;
  function stop(){version++;clearTimeout(interval);if(watcher!==undefined)geo.clearWatch(watcher);watcher=undefined}
  function finish(p?:GeolocationPosition){
   if(done)return;done=true;stop();clearTimeout(deadline);signal.removeEventListener('abort',abort);
   if(p)resolve(p);else reject(Error('INVALID_LOCATION'));
  }
  const abort=()=>finish(),deadline=setTimeout(abort,35000);
  signal.addEventListener('abort',abort,{once:true});
  function start(){
   if(done)return;stop();const current=version;
   interval=setTimeout(start,10000);
   try{
    const id=geo.watchPosition(p=>{
     if(version!==current||done)return;
     const {latitude,longitude,accuracy}=p.coords;
     if([latitude,longitude,accuracy,p.timestamp].every(Number.isFinite)&&p.timestamp>afterTimestamp&&accuracy>0&&accuracy<=50&&Math.abs(Date.now()-p.timestamp)<=30000)finish(p);
    },e=>{if(version!==current||done)return;if(e.code===1)finish();else{stop();interval=setTimeout(start,1000)}},{enableHighAccuracy:true,maximumAge:0,timeout:9000});
    if(done||version!==current)geo.clearWatch(id);else watcher=id;
   }catch{finish()}
  }
  start();
 });
}
