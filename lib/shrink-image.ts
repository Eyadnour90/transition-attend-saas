// Shrink an image in the browser before upload, so files stay small (less storage, faster pages).
// Logos keep PNG/WebP transparency; everything else becomes JPEG. Images that are already small
// and within the size limit are sent as they are. Fails closed: the server still checks every file.
export async function shrinkImage(file:File,opts:{maxSide:number;maxBytes:number;keepType?:boolean}):Promise<File>{
 if(!/^image\/(png|jpeg|webp)$/.test(file.type))return file;
 let bitmap:ImageBitmap;try{bitmap=await createImageBitmap(file)}catch{return file}
 const scale=Math.min(1,opts.maxSide/Math.max(bitmap.width,bitmap.height));
 if(scale===1&&file.size<=opts.maxBytes){bitmap.close?.();return file}
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext('2d');if(!ctx){bitmap.close?.();return file}
 const type=opts.keepType&&file.type!=='image/jpeg'?file.type:'image/jpeg';
 if(type==='image/jpeg'){ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height)}
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
 for(const q of type==='image/png'?[1]:[0.85,0.72,0.6,0.48]){
  const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,type,q));
  if(blob&&blob.size<=opts.maxBytes)return new File([blob],file.name.replace(/\.[a-z0-9]+$/i,'')+(type==='image/png'?'.png':type==='image/webp'?'.webp':'.jpg'),{type});
 }
 return file;
}
