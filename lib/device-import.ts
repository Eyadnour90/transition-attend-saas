// Reads attendance files exported from fingerprint/face devices (ZKTeco and similar) and turns them into
// one check-in and one check-out per employee per day. Supported shapes:
//  1) Punch logs: a row per punch (device number, optional name, date+time in one or two columns).
//  2) Daily sheets: a row per person per day with in/out columns, or a single cell holding several times.
//  3) Raw USB downloads (attlog.dat): "<id>\t<yyyy-mm-dd hh:mm:ss>\t..." lines with no header.
export type Punch={dev:string;name:string;day:string;time:string};
export type DeviceDay={dev:string;name:string;day:string;inTime:string;outTime:string;punches:number};
export type Staff={id:string;name:string;active:boolean};

const norm=(v:unknown)=>String(v??'').replace(/[\u200e\u200f\u202a-\u202e]/g,'').trim();
const low=(v:string)=>v.toLowerCase().replace(/[\s_.\-/]+/g,'');
const ID=['acno','no','enno','enrollno','enrollnumber','userid','id','empno','employeeno','personid','badgenumber','pin','cardno','رقم','الرقم','رقمالموظف','كود','الكود','كودالموظف'];
const NAME=['name','username','employeename','firstname','الاسم','اسمالموظف'];
const STAMP=['time','datetime','checktime','punchtime','attendancetime','clocktime','recordtime','التاريخوالوقت','الوقت','وقتالبصمة'];
const DATE=['date','attendancedate','workdate','التاريخ'];
const IN=['clockin','checkin','onduty','in','timein','first','firstin','دخول','الحضور','وقتالحضور','حضور'];
const OUT=['clockout','checkout','offduty','out','timeout','last','lastout','خروج','الانصراف','وقتالانصراف','انصراف'];

export function nameKey(v:string){return norm(v).toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآا]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ')}

/** Parses "08:05", "8:05:33", "8:05 PM", "8:05 م" into "HH:MM"; null when not a time. */
export function parseTime(v:string):string|null{
 const m=norm(v).match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.|ص|م)?$/i);if(!m)return null;
 let h=+m[1];const min=+m[2],ap=(m[3]||'').toLowerCase();
 if(ap&&(h<1||h>12))return null;
 if(/^(pm|p\.m\.|م)$/.test(ap)&&h<12)h+=12;if(/^(am|a\.m\.|ص)$/.test(ap)&&h===12)h=0;
 if(h>23||min>59)return null;
 return String(h).padStart(2,'0')+':'+String(min).padStart(2,'0');
}
const pad=(n:number)=>String(n).padStart(2,'0');
function valid(y:number,m:number,d:number){const t=new Date(Date.UTC(y,m-1,d));return y>2000&&y<2100&&t.getUTCMonth()===m-1&&t.getUTCDate()===d}
/** Splits "2026-12-01 08:05:00", "01/12/2026 8:05 AM", "2026/12/01" into date parts; order decides d/m for slashes. */
function dateParts(v:string,order:'dmy'|'mdy'):{day:string;rest:string}|null{
 const s=norm(v);let m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(.*))?$/);
 if(m){const[y,mo,d]=[+m[1],+m[2],+m[3]];return valid(y,mo,d)?{day:`${y}-${pad(mo)}-${pad(d)}`,rest:(m[4]||'').replace(/Z$|[+-]\d\d:?\d\d$/,'').trim()}:null}
 m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s+(.*))?$/);
 if(m){const a=+m[1],b=+m[2],y=+m[3];const[d,mo]=order==='dmy'?[a,b]:[b,a];return valid(y,mo,d)?{day:`${y}-${pad(mo)}-${pad(d)}`,rest:(m[4]||'').trim()}:null}
 return null;
}
/** Guesses whether slash dates are day/month or month/day from the values themselves (Egypt defaults to day/month). */
export function slashOrder(values:string[]):'dmy'|'mdy'{
 let dmy=0,mdy=0;for(const v of values){const m=norm(v).match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/);if(!m)continue;if(+m[1]>12)dmy++;if(+m[2]>12)mdy++}
 return mdy>dmy?'mdy':'dmy';
}
/** Every time written in a cell ("08:05 17:30", "8:05 AM, 5:30 PM"). */
export function timesIn(cell:string){return(norm(cell).match(/\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:a\.m\.|p\.m\.|am|pm|ص|م)(?![\p{L}]))?/giu)||[]).map(parseTime).filter((x):x is string=>!!x)}
const find=(head:string[],keys:string[])=>head.findIndex(h=>keys.includes(low(h)));

/** Turns a sheet (rows of cells as text) into punches. Throws HEADER when no usable columns are found. */
export function readGrid(grid:string[][]):Punch[]{
 const rows=grid.map(r=>r.map(norm)).filter(r=>r.some(Boolean));
 if(!rows.length)throw Error('EMPTY');
 // Raw USB download (attlog.dat): no header, "<id> <date time> ..." on every line.
 if(rows.every(r=>/^\d+$/.test(r[0])&&dateParts(r[1]||'','dmy'))){
  return rows.flatMap(r=>{const p=dateParts(r[1],'dmy'),t=p&&parseTime(p.rest);return p&&t?[{dev:r[0],name:'',day:p.day,time:t}]:[]});
 }
 const hi=rows.slice(0,15).findIndex(r=>find(r,ID)>=0&&(find(r,STAMP)>=0||find(r,DATE)>=0));
 if(hi<0)throw Error('HEADER');
 const head=rows[hi],body=rows.slice(hi+1),id=find(head,ID),name=find(head,NAME),stamp=find(head,STAMP),date=find(head,DATE),ci=find(head,IN),co=find(head,OUT);
 const order=slashOrder(body.map(r=>r[stamp>=0&&date<0?stamp:date]||''));
 const out:Punch[]=[];
 for(const r of body){
  const dev=r[id];if(!dev)continue;const nm=name>=0?r[name]:'';
  let day='',times:string[]=[];
  if(date>=0){
   const p=dateParts(r[date],order);if(!p)continue;day=p.day;
   const cells=[...(ci>=0?[r[ci]]:[]),...(co>=0?[r[co]]:[]),...(stamp>=0?[r[stamp]]:[]),...(ci<0&&co<0&&stamp<0&&p.rest?[p.rest]:[])];
   times=cells.flatMap(timesIn);
  }else{
   const p=dateParts(r[stamp],order);if(!p)continue;day=p.day;times=timesIn(p.rest).slice(0,1);
  }
  for(const t of times)out.push({dev,name:nm,day,time:t});
 }
 if(!out.length)throw Error('NO_PUNCHES');
 return out;
}

/** First punch is the check-in and the last one the check-out, per device number per day. */
export function toDays(punches:Punch[]):DeviceDay[]{
 const map=new Map<string,DeviceDay&{list:string[]}>();
 for(const p of punches){const k=p.dev+'|'+p.day;const x=map.get(k)||{dev:p.dev,name:p.name,day:p.day,inTime:'',outTime:'',punches:0,list:[]};x.list.push(p.time);if(!x.name&&p.name)x.name=p.name;map.set(k,x)}
 return[...map.values()].map(({list,...x})=>{const s=[...new Set(list)].sort();return{...x,inTime:s[0],outTime:s.length>1?s[s.length-1]:'',punches:list.length}}).sort((a,b)=>a.day.localeCompare(b.day)||a.dev.localeCompare(b.dev,undefined,{numeric:true}));
}

/** Suggests an employee for every device number by exact (normalised) name, then by a unique name prefix. */
export function autoMatch(devices:{dev:string;name:string}[],staff:Staff[],saved:Record<string,string>={}){
 const active=staff.filter(s=>s.active),out:Record<string,string>={};
 for(const d of devices){
  if(saved[d.dev]&&active.some(s=>s.id===saved[d.dev])){out[d.dev]=saved[d.dev];continue}
  const k=nameKey(d.name);if(!k)continue;
  const exact=active.filter(s=>nameKey(s.name)===k);
  const loose=exact.length?exact:active.filter(s=>{const n=nameKey(s.name);return n.startsWith(k+' ')||k.startsWith(n+' ')});
  if(loose.length===1)out[d.dev]=loose[0].id;
 }
 return out;
}

export type Planned={employeeId:string;day:string;inTime:string;outTime:string};
export type Skipped={dev:string;day:string;why:'unmatched'|'single'|'future'|'exists'|'duplicate'};
/** Builds the rows to send. Single punches, future days, days that already have a record and unmatched numbers are skipped. */
export function plan(days:DeviceDay[],match:Record<string,string>,existing:Set<string>,today:string){
 const rows:Planned[]=[],skipped:Skipped[]=[],seen=new Set<string>();
 for(const d of days){
  const e=match[d.dev];
  if(!e){skipped.push({dev:d.dev,day:d.day,why:'unmatched'});continue}
  if(d.day>today){skipped.push({dev:d.dev,day:d.day,why:'future'});continue}
  if(!d.outTime||d.outTime===d.inTime){skipped.push({dev:d.dev,day:d.day,why:'single'});continue}
  const k=e+'|'+d.day;
  if(existing.has(k)){skipped.push({dev:d.dev,day:d.day,why:'exists'});continue}
  if(seen.has(k)){skipped.push({dev:d.dev,day:d.day,why:'duplicate'});continue}
  seen.add(k);rows.push({employeeId:e,day:d.day,inTime:d.inTime,outTime:d.outTime});
 }
 return{rows,skipped};
}

/** Plain-text files: CSV, TSV (most "xls" exports from device software) or attlog.dat. */
export function textGrid(text:string):string[][]{
 const t=text.replace(/^\uFEFF/,'');
 if(/^\s*</.test(t))throw Error('HTML');
 const lines=t.split(/\r?\n/).filter(l=>l.trim());
 const sep=lines.slice(0,5).some(l=>l.includes('\t'))?'\t':lines.slice(0,5).some(l=>l.includes(';'))&&!lines.slice(0,5).some(l=>l.includes(','))?';':',';
 return lines.map(l=>{const cells:string[]=[];let cur='',q=false;for(let i=0;i<l.length;i++){const ch=l[i];if(ch==='"'){if(q&&l[i+1]==='"'){cur+='"';i++}else q=!q}else if(ch===sep&&!q){cells.push(cur);cur=''}else cur+=ch}cells.push(cur);return cells.map(c=>c.trim())});
}
