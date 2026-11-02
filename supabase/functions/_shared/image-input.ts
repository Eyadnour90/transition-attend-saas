// Structural validation before Storage upload. This is not identity/liveness verification.
export function validateImage(bytes:Uint8Array,kind:string){
 const invalid=():never=>{throw Error('INVALID_IMAGE')};
 if(!['in','out','logo','support'].includes(kind))return invalid();
 const max=kind==='support'?1048576:kind==='logo'?524288:262144;
 if(bytes.length>max||bytes.length<16)throw Error('INVALID_FILE_SIZE');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),text=(p:number,n:number)=>new TextDecoder().decode(bytes.subarray(p,p+n));
 const dimensions=(w:number,h:number)=>{if(w<1||h<1||w>4096||h>4096||w*h>16000000)invalid()};
 let ext='',width=0,height=0;
 if(bytes[0]===255&&bytes[1]===216){
  ext='jpg';if(bytes.at(-2)!==255||bytes.at(-1)!==217)invalid();let p=2,scan=false;
  while(p<bytes.length-2){if(bytes[p++]!==255)invalid();while(bytes[p]===255)p++;const marker=bytes[p++];if(marker===0||marker===216||marker===217)invalid();if(p+2>bytes.length)invalid();const size=view.getUint16(p);if(size<2||p+size>bytes.length-2)invalid();
   if([192,193,194].includes(marker)){if(size<8)invalid();height=view.getUint16(p+3);width=view.getUint16(p+5);dimensions(width,height)}
   if(marker===218){scan=true;break}p+=size;
  }if(!scan||!width||!height)invalid();
 }else if(bytes[0]===137&&text(1,3)==='PNG'){
  if(!['logo','support'].includes(kind)||bytes[4]!==13||bytes[5]!==10||bytes[6]!==26||bytes[7]!==10)invalid();ext='png';let p=8,data=false,ended=false;
  while(p+12<=bytes.length){const size=view.getUint32(p),tag=text(p+4,4);if(size>bytes.length-p-12)invalid();if(p===8){if(tag!=='IHDR'||size!==13)invalid();width=view.getUint32(p+8);height=view.getUint32(p+12);dimensions(width,height)}else if(tag==='IHDR')invalid();
   // Verify each chunk CRC; edited headers must not bypass the dimension checks.
   let crc=0xffffffff;for(let i=p+4;i<p+8+size;i++){crc^=bytes[i];for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}if(((crc^0xffffffff)>>>0)!==view.getUint32(p+8+size))invalid();
   if(tag==='IDAT'&&size>0)data=true;p+=size+12;if(tag==='IEND'){if(size!==0||p!==bytes.length)invalid();ended=true;break}
  }if(!width||!height||!data||!ended)invalid();
 }else if(text(0,4)==='RIFF'&&text(8,4)==='WEBP'){
  ext='webp';if(view.getUint32(4,true)!==bytes.length-8)invalid();let p=12,frame=false,canvasWidth=0,canvasHeight=0;const u24=(n:number)=>bytes[n]+bytes[n+1]*256+bytes[n+2]*65536;
  while(p+8<=bytes.length){const size=view.getUint32(p+4,true),tag=text(p,4),q=p+8;if(size>bytes.length-q)invalid();
   if(tag==='ANIM'||tag==='ANMF')invalid();
   if(tag==='VP8X'){if(size!==10||(bytes[q]&2))invalid();canvasWidth=1+u24(q+4);canvasHeight=1+u24(q+7);dimensions(canvasWidth,canvasHeight)}
   if(tag==='VP8 '){if(size<10||bytes[q+3]!==157||bytes[q+4]!==1||bytes[q+5]!==42)invalid();width=view.getUint16(q+6,true)&16383;height=view.getUint16(q+8,true)&16383;frame=true}
   if(tag==='VP8L'){if(size<5||bytes[q]!==47)invalid();const packed=view.getUint32(q+1,true);width=(packed&16383)+1;height=((packed>>>14)&16383)+1;frame=true}
   p=q+size+(size%2);
  }if(!frame||p!==bytes.length||(canvasWidth&&(width!==canvasWidth||height!==canvasHeight)))invalid();dimensions(width,height);
 }else return invalid();
 return{ext,contentType:ext==='jpg'?'image/jpeg':'image/'+ext,width,height};
}
