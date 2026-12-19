export type Staff={id:string;name:string;title:string;people:boolean;performance:boolean;org?:{department?:string;team?:string;job?:string;level_id?:string;cost?:string;manager?:string}};
export type Unit={id:string;kind:string;name:string;description:string;parent?:string};
export type CaseRow={id:string;kind:string;title:string;body:string;employee:string;status:string;starts?:string;until_date?:string;branch?:string;amount?:number;target?:number;signature?:{name:string;sha256:string;at:string};canScore?:string;reviews:{kind:string;score:number;note:string}[];decision?:string};
export type Candidate={id:string;vacancy:string;name:string;stage:string;category:string;revision:number;pdf:boolean;score?:number;interview?:string};
export type Detail=Candidate&{resume:string;email:string;notes:string;offer:string;history:{at:string;details:{notes?:string;status?:string}}[]};
export type PeopleData={owner:boolean;admin:boolean;me:string;units:Unit[];staff:Staff[];cases:CaseRow[];rights:{unit:string;employee:string;scope:string}[];jobs?:{id:string;title:string;active:boolean;description:string}[];candidates?:Candidate[]};
export const kinds:Record<string,string>={department:'إدارة أو قسم',team:'فريق',job:'وظيفة',level:'مستوى أو درجة',cost:'مركز تكلفة',contract:'عقد عمل',probation:'فترة اختبار',onboard:'مهمة استقبال',resign:'استقالة',terminate:'إنهاء خدمة',clearance:'إخلاء طرف',transfer:'نقل لفرع آخر',change:'تغيير المسمى الوظيفي',warning:'إنذار',investigation:'تحقيق داخلي',experience:'شهادة خبرة',letter:'خطاب موارد بشرية',template:'نموذج مستند',medical:'تأمين طبي',benefit:'ميزة إضافية',kpi:'مؤشر أداء',monthly:'هدف شهري',quarterly:'هدف ربع سنوي',improve:'خطة تحسين الأداء',training:'تدريب وتطوير',open:'مفتوح',done:'معتمد',awarded:'أضيف للراتب',archived:'مؤرشف',rejected:'مرفوض',received:'طلب جديد',screened:'فرز أولي',interview:'مقابلة',evaluated:'تم التقييم',offer:'عرض عمل',accepted:'قبول موثّق',hired:'تم التعيين',self:'ذاتي',manager:'المدير المباشر',peer:'زميل',people:'شؤون الفريق',performance:'متابعة الأداء'};
export const groups:Record<string,string[]>={service:['contract','probation','onboard','resign','terminate','clearance','transfer','change'],docs:['warning','investigation','experience','letter','template','medical','benefit'],performance:['kpi','monthly','quarterly','improve','training']};
export const stageList=['received','screened','interview','evaluated','offer','accepted','hired'];
export function fillTemplate(text:string,company:string,staff:Staff,day:string){
 const fields:Record<string,string>={'الشركة':company,'الموظف':staff.name,'الوظيفة':staff.title||'','التاريخ':day};
 return text.replace(/\{\{(الشركة|الموظف|الوظيفة|التاريخ)\}\}/g,(_,k:string)=>fields[k])
}
export function chart(staff:Staff[]){
 const ids=new Set(staff.map(x=>x.id)),children=new Map<string,Staff[]>(),seen=new Set<string>(),rows:{member:Staff;depth:number}[]=[];
 for(const member of staff){const k=member.org?.manager||'';const key=ids.has(k)?k:'';children.set(key,[...(children.get(key)||[]),member])}
 function place(member:Staff,depth:number){if(seen.has(member.id))return;seen.add(member.id);rows.push({member,depth});for(const sub of children.get(member.id)||[])place(sub,depth+1)}
 for(const root of children.get('')||[])place(root,0);for(const member of staff)place(member,0);return rows
}
