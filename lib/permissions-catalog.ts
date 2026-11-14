import type{Snapshot}from'./types.ts';
export type PermissionKind='arrival'|'departure'|'remote'|'schedule';
export type PermissionState='current'|'upcoming'|'expired';
export type PermissionItem={id:string;employeeId:string;employeeName:string;employeeActive:boolean;branchId:string;branchName:string;kind:PermissionKind;start:string;end:string|null;weekdays:number[];time:string;endTime:string;reason:string;source:'request'|'schedule';status:PermissionState};
export type PermissionCatalog={today:string;total:number;counts:Record<PermissionState|'all',number>;items:PermissionItem[]};
export type PermissionFilters={status:PermissionState|'all';kind:PermissionKind|'all';branch:string;search:string;offset:number};
export const permissionState=(start:string,end:string|null,today:string):PermissionState=>start>today?'upcoming':end&&end<today?'expired':'current';
export function permissionMinutes(value:number){return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0')}
export const permissionSearch=(value:string)=>value.toLocaleLowerCase().replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[\u064B-\u065F\u0670ـ]/g,'');
// The presentation sandbox uses its local state. Live catalogues always use the
// complete, checked server ledger rather than the workspace's recent 200 requests.
export function reviewPermissionCatalog(s:Snapshot,today:string,f:PermissionFilters):PermissionCatalog{
 const base=(id:string)=>{const e=s.employees.find(e=>e.id===id);return e?{employeeId:id,employeeName:e.name,employeeActive:e.active,branchId:e.branchId,branchName:s.branches.find(b=>b.id===e.branchId)?.name||''}:null};
 let items:PermissionItem[]=[];
 for(const r of s.requests){if(r.status!=='approved'||!['arrival','departure','remote'].includes(r.kind))continue;const e=base(r.employeeId);if(!e)continue;items.push({...e,id:'request:'+r.id,kind:r.kind as PermissionKind,start:r.start,end:r.end,weekdays:r.weekdays,time:r.kind==='remote'?'':permissionMinutes(r.minutes),endTime:'',reason:r.reason,source:'request',status:permissionState(r.start,r.end,today)})}
 const schedules=[...(s.workSchedules||[])].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
 for(const r of schedules){if(r.inherit)continue;const e=base(r.employeeId);if(!e)continue;const next=schedules.find(n=>n.employeeId===r.employeeId&&n.effectiveFrom>r.effectiveFrom);let end=r.effectiveTo;if(next){const d=new Date(next.effectiveFrom+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);const until=d.toISOString().slice(0,10);if(!end||until<end)end=until}items.push({...e,id:'schedule:'+r.id,kind:'schedule',start:r.effectiveFrom,end,weekdays:r.weekdays||[],time:r.start||'',endTime:r.end||'',reason:r.label||'',source:'schedule',status:permissionState(r.effectiveFrom,end,today)})}
 items=items.filter(x=>(f.kind==='all'||x.kind===f.kind)&&(f.branch==='all'||x.branchId===f.branch)&&permissionSearch(x.employeeName).includes(permissionSearch(f.search.trim())));
 const counts={all:items.length,current:items.filter(x=>x.status==='current').length,upcoming:items.filter(x=>x.status==='upcoming').length,expired:items.filter(x=>x.status==='expired').length};
 items=items.filter(x=>f.status==='all'||x.status===f.status).sort((a,b)=>b.start.localeCompare(a.start)||a.id.localeCompare(b.id));return{today,total:items.length,counts,items:items.slice(f.offset,f.offset+50)};
}
