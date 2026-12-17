function encode(canvas:HTMLCanvasElement,quality:number){
 return new Promise<Blob>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('تجهيز الصورة اتأخر. أعد التصوير.')),6000);
  try{canvas.toBlob(blob=>{
   clearTimeout(timer);
   if(blob&&blob.type==='image/jpeg'&&blob.size>=100)resolve(blob);
   else reject(Error('تعذّر تجهيز الصورة. أعد التصوير.'));
  },'image/jpeg',quality)}catch(error){clearTimeout(timer);reject(error)}
 });
}
export async function captureImage(video:HTMLVideoElement){
 const frame=document.createElement('canvas');
 const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
 frame.width=Math.round(video.videoWidth*scale);frame.height=Math.round(video.videoHeight*scale);
 const context=frame.getContext('2d');
 if(!context)throw Error('تعذّر تشغيل التصوير. اقفل التطبيقات المفتوحة وأعد المحاولة.');
 context.drawImage(video,0,0,frame.width,frame.height);
 for(const quality of [0.7,0.52,0.36]){
  const blob=await encode(frame,quality);
  if(blob.size<=262144)return blob;
 }
 throw Error('تعذّر ضغط الصورة. أعد التصوير.');
}
