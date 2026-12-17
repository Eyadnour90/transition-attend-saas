import type {Snapshot} from './types.ts';
import {LIMITS} from './domain.ts';
import {entitlementDefaults} from './request-limits.ts';
export const columns={ar:['الاسم','البريد الإلكتروني','المسمى الوظيفي','الفرع','الراتب'],en:['Name','Email','Job title','Branch','Salary']};
export function previewRows(grid:string[][],s:Snapshot){
 const [head,...rows]=grid;
 if(!head||!Object.values(columns).some(cols=>cols.every((v,i)=>v===head[i]))||head.length!==5||!rows.length||rows.length>100)throw Error('FORMAT');
 const used=new Set(s.employees.map(e=>e.email.trim().toLowerCase()));
 const policy=entitlementDefaults(s);
 const slots=LIMITS[s.company.plan].employees-s.employees.filter(e=>e.active).length;
 return rows.map((cells,i)=>{
 const [name='',mail='',title='',branch='',amount='']=cells.map(x=>x.trim());
 const email=mail.toLowerCase(),matches=s.branches.filter(b=>b.name.trim()===branch);
 const price=amount.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace('٫','.');
 const error=cells.length>5||!name||name.length>100||!title||title.length>100?'fields':
 !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)?'email':used.has(email)?'duplicate':matches.length!==1?'branch':
 !/^\d+(\.\d{1,2})?$/.test(price)||Number(price)>10000000?'salary':i>=slots?'limit':'';
 used.add(email);
 return {error,branch,amount,body:{type:'employee.save',name,email,title,branchId:matches[0]?.id,role:'employee',active:true,salary:Number(price),leaveBalance:policy.leaveDays,permissionBalance:policy.permissionHours}};
 });
}
