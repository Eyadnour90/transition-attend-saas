'use client';
// «استيراد من جهاز البصمة»: the owner uploads the attendance file exported from a fingerprint/face device
// (ZKTeco and similar: xlsx, csv, txt, or the raw attlog.dat), matches each device number to an employee once
// (remembered on this device), reviews the days, and imports them as manual records in batches of 80.
import{useMemo,useState}from'react';
import{Fingerprint,LoaderCircle,Upload}from'lucide-react';
import{autoMatch,plan,readGrid,textGrid,toDays,type DeviceDay}from'../lib/device-import';
import{sendCommand}from'../lib/transport';
import{errorText}from'../lib/i18n';
import type{Lang,Snapshot}from'../lib/types';

const pad=(n:number)=>String(n).padStart(2,'0');
function cellText(v:unknown):string{
 if(v==null)return'';
 if(v instanceof Date)return`${v.getUTCFullYear()}-${pad(v.getUTCMonth()+1)}-${pad(v.getUTCDate())} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`.replace(/ 00:00$/,'');
 if(typeof v==='number'){if(v>=0&&v<1){const m=Math.round(v*1440);return`${pad(Math.floor(m/60)%24)}:${pad(m%60)}`}return String(v)}
 if(typeof v==='object'){const o=v as{text?:string;richText?:{text:string}[];result?:unknown};if(o.richText)return o.richText.map(x=>x.text).join('');if(o.text!=null)return String(o.text);if(o.result!=null)return cellText(o.result)}
 return String(v);
}
async function fileGrid(file:File):Promise<string[][]>{
 const head=new Uint8Array(await file.slice(0,8).arrayBuffer());
 if(head[0]===0xD0&&head[1]===0xCF)throw Error('XLS');
 if(head[0]===0x50&&head[1]===0x4B){
  const{default:Excel}=await import('exceljs/dist/exceljs.bare.min.js');const wb=new Excel.Workbook();await wb.xlsx.load(await file.arrayBuffer());
  const ws=wb.worksheets.find(w=>w.actualRowCount>1)||wb.worksheets[0];if(!ws)throw Error('EMPTY');
  const grid:string[][]=[];ws.eachRow({includeEmpty:false},row=>{const cells:string[]=[];row.eachCell({includeEmpty:true},(c,i)=>{cells[i-1]=cellText(c.value)});grid.push(Array.from(cells,x=>x||''))});
  return grid;
 }
 const text=await file.text();
 if(/^\s*</.test(text)){const doc=new DOMParser().parseFromString(text,'text/html');return[...doc.querySelectorAll('tr')].map(tr=>[...tr.querySelectorAll('th,td')].map(td=>(td.textContent||'').trim()))}
 return textGrid(text);
}

export function DeviceImport({lang,state,today,onDone}:{lang:Lang;state:Snapshot;today:string;onDone:()=>Promise<void>|void}){
 const ar=lang==='ar',say=(a:string,b:string)=>ar?a:b,key='hodoory-device-map-'+state.company.id;
 const[days,setDays]=useState<DeviceDay[]>([]),[match,setMatch]=useState<Record<string,string>>({}),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[file,setFile]=useState('');
 const staff=state.employees.filter(e=>e.active);
 const devices=useMemo(()=>{const m=new Map<string,{dev:string;name:string;days:number}>();for(const d of days){const x=m.get(d.dev)||{dev:d.dev,name:d.name,days:0};x.days++;if(!x.name)x.name=d.name;m.set(d.dev,x)}return[...m.values()].sort((a,b)=>a.dev.localeCompare(b.dev,undefined,{numeric:true}))},[days]);
 const existing=useMemo(()=>new Set(state.records.filter(r=>r.inTime).map(r=>r.employeeId+'|'+r.day)),[state.records]);
 const result=useMemo(()=>plan(days,match,existing,today),[days,match,existing,today]);
 const why={unmatched:say('رقم مش مربوط بموظف','Number not matched'),single:say('بصمة واحدة بس في اليوم','Only one punch that day'),future:say('يوم لسه ماجاش','Future day'),exists:say('اليوم متسجّل قبل كده','Day already recorded'),duplicate:say('رقمين لنفس الموظف','Two numbers for one employee')};
 const counts=result.skipped.reduce<Record<string,number>>((a,s)=>{a[s.why]=(a[s.why]||0)+1;return a},{});

 async function load(f:File){
  setNote('');setDays([]);setFile(f.name);
  try{
   if(f.size>8*1024*1024)throw Error('SIZE');
   const d=toDays(readGrid(await fileGrid(f)));
   let saved:Record<string,string>={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
   setMatch(autoMatch(d,staff,saved));setDays(d);
  }catch(e){
   const code=(e as Error).message;
   setNote(({XLS:say('الملف بصيغة xls القديمة. افتحه في Excel واحفظه «xlsx» أو «CSV» وارفعه تاني.','This is an old .xls file. Open it in Excel, save as .xlsx or CSV and upload again.'),
    HEADER:say('مالقيناش أعمدة رقم الموظف والتاريخ/الوقت. لازم الملف يكون فيه عمود رقم (No. / AC-No. / ID) وعمود وقت البصمة (Time / Date).','Could not find the number and date/time columns (No. / AC-No. / ID and Time / Date).'),
    NO_PUNCHES:say('الملف مافيهوش بصمات بتواريخ ومواعيد مفهومة.','No punches with readable dates and times were found.'),EMPTY:say('الملف فاضي.','The file is empty.'),SIZE:say('الملف أكبر من 8 ميجا. قسّمه شهر بشهر.','The file is over 8 MB. Split it by month.')} as Record<string,string>)[code]||say('تعذّر قراءة الملف.','Could not read the file.'));
  }
 }
 function pick(dev:string,emp:string){const next={...match};if(emp)next[dev]=emp;else delete next[dev];setMatch(next);try{const saved=JSON.parse(localStorage.getItem(key)||'{}');if(emp)saved[dev]=emp;else delete saved[dev];localStorage.setItem(key,JSON.stringify(saved))}catch{}}
 async function importAll(){
  if(busy||!result.rows.length)return;setBusy(true);setNote('');let done=0,conflicts=0,failed='';
  try{try{const saved=JSON.parse(localStorage.getItem(key)||'{}');localStorage.setItem(key,JSON.stringify({...saved,...match}))}catch{}
   for(let i=0;i<result.rows.length;i+=80){
    const chunk=result.rows.slice(i,i+80);
    try{await sendCommand(state.company.id,{type:'shift.import',rows:chunk});done+=chunk.length}
    catch(e){
     if(!/IMPORT_CONFLICT/.test(String((e as Error)?.message||e))){failed=errorText(e,lang);break}
     for(const row of chunk){try{await sendCommand(state.company.id,{type:'shift.import',rows:[row]});done++}catch(x){if(/IMPORT_CONFLICT/.test(String((x as Error)?.message||x)))conflicts++;else{failed=errorText(x,lang);break}}}
     if(failed)break;
    }
    setNote(say(`جاري الاستيراد… ${done} من ${result.rows.length}`,`Importing… ${done} of ${result.rows.length}`));
   }
  }finally{
   setBusy(false);
   setNote(say(`اتسجّل ${done} يوم حضور من جهاز البصمة.`,`${done} attendance days imported.`)+(conflicts?say(` ${conflicts} يوم اتساب لأنه متسجّل قبل كده أو وقته لسه ماجاش.`,` ${conflicts} skipped (already recorded or in the future).`):'')+(failed?' '+failed:''));
   if(done){setDays([]);await onDone()}
  }
 }

 return <section className="panel device-import">
  <div className="panel-head"><div><h3><Fingerprint size={18}/> {say('استيراد من جهاز البصمة','Import from fingerprint device')}</h3><p className="hint">{say('نزّل ملف الحضور من جهاز البصمة أو برنامجه (ZKTeco وغيره) بصيغة xlsx أو CSV أو ملف attlog.dat من الفلاشة، وارفعه هنا. أول بصمة في اليوم بتتحسب حضور وآخر بصمة انصراف، والتأخير والخصومات بتتحسب عادي.','Export the attendance file from the device or its software (ZKTeco and others) as xlsx, CSV or the attlog.dat USB file and upload it. The first punch of a day is the check-in and the last one the check-out; lateness and deductions are calculated as usual.')}</p></div></div>
  <label className="button file-button"><Upload size={16}/>{say('اختار ملف البصمة','Choose device file')}<input type="file"accept=".xlsx,.csv,.txt,.dat,.tsv,.xls"onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f)}}/></label>
  {file&&!!days.length&&<p className="hint">{file} · {say(`${devices.length} رقم على الجهاز · ${days.length} يوم`,`${devices.length} device numbers · ${days.length} days`)}</p>}
  {!!devices.length&&<><h4>{say('اربط كل رقم على الجهاز بالموظف','Match each device number to an employee')}</h4><p className="hint">{say('الربط بيتحفظ على الجهاز ده، فالمرة الجاية مش هتحتاج تعمله تاني.','Matches are remembered on this device for next time.')}</p>
   <div className="table-scroll"><table><thead><tr><th>{say('الرقم على الجهاز','Device number')}</th><th>{say('الاسم في الملف','Name in file')}</th><th>{say('الأيام','Days')}</th><th>{say('الموظف في حضوري','Hodoory employee')}</th></tr></thead><tbody>
    {devices.map(d=><tr key={d.dev}><td><bdi>{d.dev}</bdi></td><td>{d.name||'—'}</td><td>{d.days}</td><td><select aria-label={say('الموظف','Employee')+' '+d.dev}value={match[d.dev]||''}onChange={e=>pick(d.dev,e.target.value)}><option value="">{say('— تجاهل الرقم ده —','— Ignore this number —')}</option>{staff.map(s=><option key={s.id}value={s.id}>{s.name}</option>)}</select></td></tr>)}
   </tbody></table></div>
   <div className="device-summary"><b>{say(`جاهز للاستيراد: ${result.rows.length} يوم`,`Ready to import: ${result.rows.length} days`)}</b>{Object.entries(counts).map(([k,v])=><span key={k}>{why[k as keyof typeof why]}: {v}</span>)}</div>
   {!!result.rows.length&&<details><summary>{say('مراجعة الأيام','Review days')}</summary><div className="table-scroll"><table><thead><tr><th>{say('الموظف','Employee')}</th><th>{say('اليوم','Day')}</th><th>{say('حضور','In')}</th><th>{say('انصراف','Out')}</th></tr></thead><tbody>{result.rows.slice(0,400).map(r=><tr key={r.employeeId+r.day}><td>{staff.find(s=>s.id===r.employeeId)?.name}</td><td><bdi>{r.day}</bdi></td><td><bdi>{r.inTime}</bdi></td><td><bdi>{r.outTime}</bdi></td></tr>)}</tbody></table></div></details>}
   <p className="hint">{say('الأيام اللي فيها بصمة واحدة بس، أو ورديات بتعدّي نص الليل، راجعها وسجّلها بإيدك من «إدخال حضور يدوي».','Days with a single punch, or shifts crossing midnight, should be reviewed and entered with «Manual attendance».')}</p>
   <button className="button primary"disabled={busy||!result.rows.length}onClick={()=>void importAll()}>{busy?<LoaderCircle className="spin"size={16}/>:<Fingerprint size={16}/>}{say(`استيراد ${result.rows.length} يوم`,`Import ${result.rows.length} days`)}</button>
  </>}
  {note&&<p role="status"className="notice-box">{note}</p>}
 </section>
}
