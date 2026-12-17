import type {Snapshot} from './types.ts';
import {payroll} from './domain.ts';
import {flexibleSchedule} from './flexible-hours.ts';
export function payrollCheck(s:Snapshot,month:string,now:Date){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:s.company.policy.timezone||'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const get=(k:string)=>parts.find(p=>p.type===k)?.value;
 const local=Date.parse(get('year')+'-'+get('month')+'-'+get('day')+'T'+get('hour')+':'+get('minute')+'Z');
 const items:{id:string;day:string;kind:'checkout'|'extra'|'request'|'waiver'|'salary'|'negative';value?:number}[]=[];
 for(const r of s.records.filter(r=>r.day.startsWith(month))){
 if(r.inTime&&!r.outTime&&r.policy?.end&&local>Date.parse(r.day+'T00:00:00Z')+60000*flexibleSchedule(r.policy,r.inTime).expectedEnd)
 items.push({id:r.employeeId,day:r.day,kind:'checkout'});
 if(r.overtime>0&&!r.overtimeApproved)items.push({id:r.employeeId,day:r.day,kind:'extra',value:r.overtime});
 }
 for(const q of s.requests)if(q.status==='pending'&&q.start.slice(0,7)<=month&&q.end.slice(0,7)>=month)
 items.push({id:q.employeeId,day:q.start,kind:'request'});
 for(const w of s.waiverRequests||[]){
 const r=s.records.find(r=>r.id===w.recordId&&r.day.startsWith(month));
 if(r&&!r.waived&&w.status.startsWith('pending'))items.push({id:r.employeeId,day:r.day,kind:'waiver',value:w.amount});
 }
 for(const e of s.employees){
 const pay=payroll(s,e.id,month);
 if(e.active&&e.role!=='owner'&&(!Number.isFinite(e.salary)||e.salary<=0))items.push({id:e.id,day:month,kind:'salary'});
 if(pay.net<0)items.push({id:e.id,day:month,kind:'negative',value:pay.net});
 }
 return items;
}
