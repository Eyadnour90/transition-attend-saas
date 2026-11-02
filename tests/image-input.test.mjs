import{test}from'node:test';import assert from'node:assert/strict';import{readFile}from'node:fs/promises';import{validateImage}from'../supabase/functions/_shared/image-input.ts';
const images=JSON.parse(await readFile(new URL('./helpers/image-fixtures.json',import.meta.url),'utf8')),decode=x=>new Uint8Array(Buffer.from(x,'base64'));
test('round 2: genuine small JPEG, PNG and WebP fixtures retain the expected media types',()=>{for(const[fmt,b64]of Object.entries(images))assert.equal(validateImage(decode(b64),'support').contentType,'image/'+fmt);assert.throws(()=>validateImage(decode(images.png),'in'),/INVALID_IMAGE/)});
test('round 2: MIME labels cannot turn HTML, SVG, header-only or truncated content into a photo',()=>{
 const fakeJpeg=new Uint8Array(32);fakeJpeg.set([255,216,255]);const fakePng=new Uint8Array(32);fakePng.set([137,80,78,71]);const fakeWebp=new Uint8Array(32);fakeWebp.set(new TextEncoder().encode('RIFF'),0);fakeWebp.set(new TextEncoder().encode('WEBP'),8);
 for(const bytes of[fakeJpeg,fakePng,fakeWebp,new TextEncoder().encode('<svg onload="alert(1)"></svg>'),new TextEncoder().encode('<html><script>alert(1)</script></html>'),decode(images.jpeg).slice(0,30),decode(images.png).slice(0,32),decode(images.webp).slice(0,20)])assert.throws(()=>validateImage(bytes,'support'),/INVALID_IMAGE/);
});
test('round 2: compressed files cannot request unbounded pixel allocations and size caps remain enforced',()=>{
 const bytes=decode(images.jpeg);let offset=-1;for(let i=0;i<bytes.length-8;i++)if(bytes[i]===255&&[192,194].includes(bytes[i+1])){offset=i;break}assert(offset>0);bytes[offset+5]=255;bytes[offset+6]=255;bytes[offset+7]=255;bytes[offset+8]=255;assert.throws(()=>validateImage(bytes,'in'),/INVALID_IMAGE/);
 for(const kind of['in','out','logo','support'])assert.throws(()=>validateImage(new Uint8Array(1048577),kind),/INVALID_FILE_SIZE/);
});
