export function meters(lat:number,lng:number,b:{lat:number;lng:number}){
 const rad=Math.PI/180;
 const h=Math.sin((lat-b.lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(b.lat*rad)*Math.sin((lng-b.lng)*rad/2)**2;
 return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
