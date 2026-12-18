'use client';
import {useState,useRef,useEffect} from 'react';
import {FaceEnrollment,faceAvailable} from './face-check';
import {getClient} from '../lib/client';
import {datePlus,deviceRows,netMinutes,rotation} from '../lib/shift-tools';
import {schedulePolicy,canManageSchedules} from '../lib/schedules';
import type {Snapshot,Command} from '../lib/types';
type Rules={sites:string[];remote_days:number[];field_until?:string;qr:boolean};
type Props={state:Snapshot;day:string;month:string;ar:boolean;save:(c:Command)=>Promise<void>;scan:(s:string)=>void};
function Scanner({scan}:{scan:(s:string)=>void}){
 const video=useRef<HTMLVideoElement>(null);
 const [error,set]=useState(false);
 useEffect(()=>{
 let gone=false,stream:MediaStream|undefined,timer:number;
 function stop(){gone=true;clearInterval(timer);stream?.getTracks().forEach(x=>x.stop())}
 async function start(){
 const read=(await import('jsqr')).default;if(gone)return;
 stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
 if(gone){stop();return}
 const v=video.current!;v.srcObject=stream;await v.play();if(gone)return;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true})!;
 canvas.width=480;canvas.height=Math.round(480*v.videoHeight/v.videoWidth);
 timer=window.setInterval(()=>{
 if(v.readyState<2)return;
 ctx.drawImage(v,0,0,480,canvas.height);
 const code=read(ctx.getImageData(0,0,480,canvas.height).data,480,canvas.height);
 if(code&&/^[0-9a-f-]{36}$/.test(code.data)){stop();scan(code.data)}
 },300)
 }
 void start().catch(()=>{if(!gone)set(true);stop()});return stop
 },[]);
 return error?<p>تعذّر فتح الكاميرا · Camera unavailable</p>:<video ref={video} muted playsInline style={{width:240,maxWidth:'100%'}}/>
}
function Kiosk({tenant,branch}:{tenant:string;branch:string}){
 const [src,set]=useState('');
 useEffect(()=>{
 let gone=false,timer:number;
 async function load(){
 try{
 const {data,error}=await getClient()!.rpc('shift_info',{p_tenant:tenant,p_branch:branch});
 if(error)throw error;
 const url=await (await import('qrcode')).toDataURL(data.token,{width:256});
 if(!gone){set(url);timer=window.setTimeout(()=>{set('');void load()},Math.max(1000,Math.min(90000,Date.parse(data.expires)-Date.now()+300)))}
 }catch{if(!gone){set('');timer=window.setTimeout(load,5000)}}
 }
 void load();return()=>{gone=true;clearTimeout(timer)}
 },[tenant,branch]);
 return src?<img src={src} alt="Branch QR" style={{maxWidth:'100%'}}/>:<span>…</span>
}
export default function ShiftTools({state:s,day,month,ar,save,scan}:Props){
 const tr=(a:string,b:string)=>ar?a:b,owner=['owner','platform_owner'].includes(s.me.role),manage=canManageSchedules(s);
 const staff=s.employees.filter(e=>e.active&&(s.me.role!=='hr'||e.role!=='owner'));
 const [id,choose]=useState(s.me.employeeId||staff[0]?.id||''),[branch,site]=useState(''),[camera,show]=useState(false),[msg,report]=useState(''),[busy,lock]=useState(false),[rules,configure]=useState<Record<string,Rules>>(),[open,toggle]=useState(false);
 const sid=s.me.employeeId,active=s.activeAttendance||s.records.find(x=>x.employeeId===sid&&x.day===(s.attendanceDay||day));
 const [from,start]=useState(day);
 const cfg=rules?.[id];
 const personal=s.records.filter(x=>x.employeeId===id&&x.day.startsWith(month));
 const minutes=personal.reduce((a,b)=>a+(netMinutes(b)??0),0);
 const [rate,setRate]=useState('');
 const [rows,preview]=useState<ReturnType<typeof deviceRows>>([]);
 async function load(){
 const {data,error}=await getClient()!.rpc('shift_info',{p_tenant:s.company.id});
 if(error)throw error;configure(data)
 }
 async function act(fn:()=>Promise<void>){
 if(busy)return;lock(true);report('');
 try{await fn()}catch(e){report(tr('تعذر التنفيذ. راجع البيانات والتواريخ والصلاحيات.','Check input, dates and permissions.')+(/^(CSV|DATE)/.test((e as Error).message)?' '+(e as Error).message:''))}finally{lock(false)}
 }
 const button=(a:string,b:string,fn:()=>Promise<void>)=><button type="button" className="button" disabled={busy} onClick={()=>void act(fn)}>{tr(a,b)}</button>;
 const pause=(action:string)=>save({type:'shift.pause',action});
 return <section style={{padding:'12px 0',overflowWrap:'anywhere'}}>
 {active?.inTime&&!active.outTime&&(active.pauseAt?button('استئناف العمل','Resume',()=>pause('resume')):<>{button('بدء استراحة','Take break',()=>pause('break'))}{button('إنهاء الفترة الأولى','End first segment',()=>pause('split'))}</>)}
 <details onToggle={e=>{const v=e.currentTarget.open;toggle(v);if(v)void act(load);else{site('');show(false)}}}>
 <summary style={{cursor:'pointer',paddingBlock:10}}>{tr('الشيفتات وساعات العمل ومسح رمز الفرع','Shifts, hours and branch scanner')}</summary>
 {open&&<div style={{display:'grid',gap:12,maxWidth:680}}>
 <div><button className="button" onClick={()=>show(!camera)}>{camera?tr('إغلاق','Close'):tr('مسح رمز الفرع قبل التسجيل','Scan branch QR before punching')}</button>
 {camera&&<Scanner scan={v=>{scan(v);show(false);report(tr('تم المسح. سجّل الآن قبل انتهاء صلاحية الرمز.','Scanned. Punch before expiry.'))}}/>}</div>
 <select aria-label="Employee" value={id} onChange={e=>{choose(e.target.value);setRate('')}}>{staff.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 <strong>{month} · {tr('صافي الساعات المكتملة','Completed net hours')} {((s.hourly?.[id]?.minutes??minutes)/60).toFixed(2)}</strong>
 {faceAvailable&&s.me.role==='owner'&&s.company.plan==='premium'&&id&&<FaceEnrollment key={id} t={s.company.id} e={id} name={staff.find(x=>x.id===id)?.name||''}/>}
 {s.hourly?.[id]&&<p>{tr('سعر الساعة','Hourly rate')} {s.hourly[id].rate} · {s.hourly[id].minutes} min · {tr('الأجر الأساسي','Base pay')} {s.hourly[id].base} · {tr('تحتاج مراجعة','Pending')} {s.hourly[id].pending}</p>}
 {owner&&!s.closedMonths.includes(month)&&<details><summary>{tr('نظام الأجر لهذا الشهر','Pay basis for this month')}</summary>
 <p>{tr('الأجر بالساعة يحل محل المرتب الأساسي لهذا الشهر. كل دقيقة عمل مكتملة تُحسب مرة واحدة، بدون تكرار خصم التأخير أو إضافة ساعات العمل مرة تانية. تستمر المكافآت والتسويات اليدوية وأقساط القروض.','Hourly pay replaces salary for this month. Minutes count once. Manual adjustments and loan payments still apply.')}</p>
 <label>{tr('سعر الساعة','Hourly rate')} <input type="number" step="0.01" min="0.01" value={rate} onChange={e=>setRate(e.target.value)}/></label>
 {+rate>0&&button('اعتماد الأجر بالساعة','Apply hourly pay',async()=>{if(confirm([staff.find(x=>x.id===id)?.name,month,rate+' / h'].join(' · ')))await save({type:'hourly.set',employeeId:id,month,rate:Number(rate),previous:s.hourly?.[id]?.rate??null})})}
 {s.hourly?.[id]&&button('العودة للمرتب الشهري','Restore monthly salary',async()=>{if(confirm(tr('العودة للمرتب الشهري؟','Restore salary?')))await save({type:'hourly.set',employeeId:id,month,rate:null,previous:s.hourly?.[id]?.rate})})}
 </details>}
 {manage&&<details><summary>{tr('جدولة فترتين في اليوم','Schedule two daily periods')}</summary>
 <form key={id} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),effectiveFrom=String(f.get('from')),existing=s.workSchedules?.find(x=>x.employeeId===id&&x.effectiveFrom===effectiveFrom);
 if(existing&&!confirm(tr('استبدال الجدول في هذا التاريخ؟','Replace existing schedule?')))return;
 void act(()=>save({type:'schedule.save',employeeIds:[id],label:tr('فترتان','Split'),inherit:false,effectiveFrom,effectiveTo:f.get('until'),weekdays:f.getAll('weekday').map(Number),start:f.get('start'),firstEnd:f.get('firstEnd'),secondStart:f.get('secondStart'),end:f.get('end'),revisions:{[id]:existing?.revision||0}}))}}>
 <p>{tr('من','From')} <input type="date" name="from" min={day} defaultValue={day} required/> {tr('حتى','Through')} <input type="date" name="until" min={day}/></p>
 {Array.from({length:7},(_,i)=><label key={i}><input type="checkbox" name="weekday" value={i} defaultChecked={s.company.policy.weekdays.includes(i)}/>{new Date(Date.UTC(2026,0,4+i)).toLocaleDateString(ar?'ar-EG':'en',{weekday:'short',timeZone:'UTC'})} </label>)}
 {['start','firstEnd','secondStart','end'].map((k,i)=><p key={k}><label>{(ar?['بداية الأولى','نهاية الأولى','بداية الثانية','نهاية الثانية']:['First start','First end','Second start','Second end'])[i]} <input required name={k} type="time" defaultValue={['09:00','12:00','14:00','18:00'][i]}/></label></p>)}
 <button className="button" disabled={busy}>{tr('حفظ الفترتين','Save both periods')}</button></form></details>}
 <details><summary>{tr('الجدول الشهري','Monthly calendar')}</summary>
 {Array.from({length:new Date(month+'-01T00:00:00Z').getUTCMonth()>=0?new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate():0},(_,i)=>{
 const d=datePlus(month+'-01',i),record=personal.find(x=>x.day===d),pol=record?.policy||schedulePolicy(s,id,d),net=record&&netMinutes(record);
 return <p key={d} dir="ltr">{record?.reviewTravel&&tr("راجع المسافة بين الدخول والخروج · ","Review travel distance · ")}{d} · {d<day&&!record?.policy?'—':pol.weekdays.includes(new Date(d).getUTCDay())?pol.start+' – '+(pol.secondStart?pol.firstEnd+' / '+pol.secondStart+' – ':'')+pol.end:tr('راحة','Off')} · {net==null?'—':net+' min'}</p>
 })}
 </details>
 {manage&&<details><summary>{tr('تناوب الشيفتات','Rotating shifts')}</summary>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void act(async()=>{
 const batch=rotation(id,from,Number(f.get('days')),Number(f.get('period')),f.getAll('time').map(String),s.company.policy.weekdays);
 if(confirm(tr('تطبيق التناوب على أيام عمل الشركة؟','Apply rotation on company workdays?')))await save({type:'shift.batch',rows:batch})
 })}}>
 <input type="date" min={day} required value={from} onChange={e=>start(e.target.value)}/>
 <label>{tr('إجمالي الأيام','Days')}<input type="number" name="days" min={1} max={31} defaultValue={28} required/></label>
 <label>{tr('تبديل كل كام يوم','Rotate every')}<input type="number" name="period" min={1} max={31} defaultValue={7} required/></label>
 {['08:00','16:00','10:00','18:00'].map((x,i)=><label key={i}>{i<2?'A':'B'} {i%2?'←':'→'}<input type="time" name="time" defaultValue={x} required/></label>)}
 <button className="button" disabled={busy}>{tr('تطبيق','Apply')}</button></form></details>}
 {manage&&<details><summary>{tr('تبديل شيفت يوم واحد','Swap one day')}</summary>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),other=String(f.get('other')),d=String(f.get('day'));
 const revisions=Object.fromEntries([id,other].map(k=>[k,s.workSchedules?.find(x=>x.employeeId===k&&x.effectiveFrom===d)?.revision||0]));
 if(confirm(tr('تأكيد تبادل المواعيد ليوم واحد؟','Confirm one-day swap?')))void act(()=>save({type:'shift.swap',employeeId:id,other,day:d,revisions}))}}>
 <select required name="other">{staff.filter(x=>x.id!==id).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 <input type="date" min={datePlus(day,1)} required name="day"/>
 <button className="button" disabled={busy}>{tr('تبديل','Swap')}</button></form></details>}
 {s.me.role==='owner'&&staff.some(x=>x.id===id&&x.role==='manager')&&<details><summary>{tr('تفويض مراجعة الطلبات لمدير بديل','Temporary approval deputy')}</summary>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void act(()=>save({type:'shift.deputy',employeeId:id,deputy:f.get('deputy'),from:f.get('from'),until:f.get('until')}))}}>
 <select required name="deputy">{staff.filter(x=>x.id!==id&&x.role==='manager'&&x.branchId===staff.find(k=>k.id===id)?.branchId).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 <input type="date" name="from" min={day} required defaultValue={day}/><input type="date" name="until" min={day} required/>
 <button className="button" disabled={busy}>{tr('تفويض','Delegate')}</button>
 {button('إلغاء التفويض','Revoke',()=>save({type:'shift.deputy',employeeId:id,deputy:''}))}</form></details>}
 {owner&&rules&&<><details><summary>{tr('قواعد الموقع والعمل الهجين','Location and hybrid rules')}</summary>
 <form key={id+JSON.stringify(cfg)} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void act(async()=>{
 await save({type:'shift.rules',employeeId:id,sites:f.getAll('sites'),days:f.getAll('days').map(Number),until:f.get('until'),qr:f.has('qr')});await load()
 })}}>
 <p>{tr('فروع إضافية','Additional branches')}</p>
 {s.branches.map(b=><label key={b.id}><input type="checkbox" name="sites" value={b.id} defaultChecked={cfg?.sites.includes(b.id)}/>{b.name} </label>)}
 <p>{tr('أيام عن بعد كل أسبوع','Weekly remote days')}</p>
 {Array.from({length:7},(_,i)=><label key={i}><input type="checkbox" name="days" value={i} defaultChecked={cfg?.remote_days.includes(i)}/>{new Date(Date.UTC(2026,0,4+i)).toLocaleDateString(ar?'ar-EG':'en',{weekday:'short',timeZone:'UTC'})} </label>)}
 <p><label>{tr('عمل ميداني من أي موقع حتى','Field work anywhere through')} <input type="date" name="until" defaultValue={cfg?.field_until||''}/></label></p>
 <label><input type="checkbox" name="qr" defaultChecked={cfg?.qr}/>{tr('اشتراط رمز الفرع والحضور داخله حتى في أيام العمل عن بعد','Require on-site QR even on remote days')}</label>
 <button className="button" disabled={busy}>{tr('حفظ القواعد','Save rules')}</button>
 </form></details>
 <select aria-label="Branch QR" value={branch} onChange={e=>site(e.target.value)}><option value="">{tr('عرض رمز فرع متغيّر','Display rotating branch QR')}</option>{s.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
 {branch&&<Kiosk key={branch} tenant={s.company.id} branch={branch}/>}
 <details><summary>{tr('استيراد بصمة من CSV','Import device CSV')}</summary>
 <pre dir="ltr">email,date,in,out{String.fromCharCode(10)}a@example.com,2026-01-01,09:00,17:00</pre>
 <input type="file" accept=".csv" onChange={e=>{const file=e.target.files?.[0];preview([]);if(file)void act(async()=>{if(file.size>100000)throw Error('CSV');preview(deviceRows(await file.text(),staff))})}}/>
 {rows.map(x=><p key={x.employeeId+x.day}>{staff.find(y=>y.id===x.employeeId)?.name} · {x.day} · {x.inTime} – {x.outTime}</p>)}
 {!!rows.length&&button('اعتماد السجلات الجديدة','Confirm new records',async()=>{await save({type:'shift.import',rows});preview([])})}</details></>}
 </div>}</details><p role="status">{msg}</p></section>
}
