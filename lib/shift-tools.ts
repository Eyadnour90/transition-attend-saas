export function datePlus(day:string,n:number){
 const d=new Date(day+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day)throw Error('DATE');
 d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)
}
export function netMinutes(row:{netWorkMinutes?:number|null;policy?:{firstEnd?:string;secondStart?:string};intervals?:{kind:string}[];punchStart?:string;punchEnd?:string;inTime:string;outTime:string;pauseSeconds?:number;pauseAt?:string}){
 if(row.netWorkMinutes!==undefined)return row.netWorkMinutes;
 if(!row.inTime||!row.outTime||row.pauseAt)return null;
 const mins=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
 const p=row.policy,a=mins(row.inTime),b=mins(row.outTime);
 const gap=p?.firstEnd&&p.secondStart&&!row.intervals?.some(x=>x.kind==='split')?Math.max(0,Math.min(b<a?b+1440:b,mins(p.secondStart))-Math.max(a,mins(p.firstEnd))):0;
 if(row.punchStart&&row.punchEnd){
 const seconds=(Date.parse(row.punchEnd)-Date.parse(row.punchStart))/1000-gap*60-(row.pauseSeconds||0);
 return Number.isFinite(seconds)&&seconds>=0?Math.floor(seconds/60):null
 }
 const delta=mins(row.outTime)-mins(row.inTime);
 return Math.max(0,Math.floor(((delta<0?delta+1440:delta)*60-gap*60-(row.pauseSeconds||0))/60))
}
export function deviceRows(csv:string,staff:{id:string;email:string;active:boolean}[]){
 const lines=csv.trim().split(/\r?\n/);
 if(lines.shift()?.trim()!=='email,date,in,out'||!lines.length||lines.length>80)throw Error('CSV');
 const used=new Set<string>();
 return lines.map((line,i)=>{
 const parts=line.split(',').map(x=>x.trim()),[email,day,inTime,outTime]=parts;
 const users=staff.filter(x=>x.active&&email&&x.email.toLowerCase()===email.toLowerCase());
 const key=email.toLowerCase()+day;
 if(parts.length!==4||users.length!==1||used.has(key)||!/^\d{4}-\d\d-\d\d$/.test(day)||datePlus(day,0)!==day||inTime===outTime||![inTime,outTime].every(x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(x)))throw Error('CSV '+(i+2));
 used.add(key);return{employeeId:users[0].id,day,inTime,outTime}
 })
}
export function rotation(id:string,day:string,count:number,period:number,times:string[],weekdays:number[]){
 if(!id||!Number.isInteger(count)||count<1||count>31||!Number.isInteger(period)||period<1||period>31||!weekdays.length)throw Error('RANGE');
 const rows=[];
 for(let i=0;i<count;i+=period){
 const offset=(i/period%2)*2;
 rows.push({employeeIds:[id],effectiveFrom:datePlus(day,i),effectiveTo:datePlus(day,Math.min(count,i+period)-1),inherit:false,start:times[offset],end:times[offset+1],weekdays,label:offset?'B':'A'})
 }
 return rows
}
