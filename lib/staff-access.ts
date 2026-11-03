import type{Snapshot,WaiverRequest}from'./types.ts';
export const companyReader=(s:Snapshot)=>['owner','platform_owner','hr'].includes(s.me.role);
export function canWaiveEmployee(s:Snapshot,employeeId:string){if(['owner','platform_owner'].includes(s.me.role))return true;const actor=s.employees.find(e=>e.id===s.me.employeeId),target=s.employees.find(e=>e.id===employeeId);return!!actor?.active&&!!actor.canWaiveDeductions&&!!target&&(s.me.role==='hr'||s.me.role==='manager'&&target.branchId===s.me.branchId)}
export function waiverAuthority(s:Snapshot,w:WaiverRequest){if(!['pending_hr','pending_ceo'].includes(w.status))return null;if(canWaiveEmployee(s,w.employeeId))return'final';return s.me.role==='hr'&&w.status==='pending_hr'&&w.requesterId!==s.me.id?'preliminary':null}
