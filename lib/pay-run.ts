import type {PayTotals} from './types.ts';
export type Fields=Record<string,string|number|boolean>;
export type Line=PayTotals&{month?:string;gross?:number;employerCost?:number;employerInsurance?:number;employeeInsurance?:number;tax?:number;fund?:number;expenses?:number;pending?:number;items?:Fields;hourly?:{minutes:number;rate:number};days?:number;attended?:number;raiseAmount?:number;variable?:number;allowance?:number;incentive?:number;finalPay?:number};
export type PayRow={employee:string;name:string;active:boolean;revision:number;previous?:number|null;items:Fields;line:Line};
export type Schedule={starts:string;version:number;minimum:number;maximum:number;employee:number;employer:number;fund:number;exemption:number;cuts:number[];rates:number[];skip:number[]};
export type Run={schedule?:Schedule;currentMonth?:string;templates?:Fields[];lastTerms?:Fields;rows:PayRow[];locked:boolean;signature:string;stage:string;reviewer?:string;note?:string;reviewers?:{id:string;name:string}[];history?:{at_time:string;period:string;prior:Fields|null;updated:Fields}[]};
export const groups=[
 ['هيكل الأجر','grade','minimum','maximum','basic','variable','daily','joined','left'],
 ['الترقية والزيادة','title','promotionDate','raisePct','raiseDate'],
 ['البدلات والحوافز','transport','housing','meals','commission','sales','commissionPct','monthly','quarterly'],
 ['التأمين والضريبة','insured','taxable','taxOverride'],
 ['التسويات والمصروفات','retroMonth','retroPlus','retroMinus','fine','fineRef','expenses','expenseRef','reason'],
 ['مستحقات نهاية الخدمة','severance','leavePay'],
 ['حساب التحويل','bank','account']
];
export const labels:Record<string,string>={grade:'الشريحة',minimum:'حد الشريحة الأدنى',maximum:'حد الشريحة الأقصى',basic:'أساسي الشهر قبل الزيادة',variable:'الأجر المتغير',daily:'سعر اليوم بدل الشهري',joined:'تاريخ التعيين',left:'آخر يوم عمل',title:'المسمى بعد الترقية',promotionDate:'تاريخ الترقية',raisePct:'زيادة سنوية %',raiseDate:'تاريخ الزيادة',transport:'انتقال',housing:'سكن',meals:'وجبات',commission:'عمولة مباشرة',sales:'المبيعات',commissionPct:'نسبة العمولة %',monthly:'حافز شهري',quarterly:'حافز ربع سنوي',insured:'الأجر التأميني',taxable:'الدخل الخاضع قبل التأمين',taxOverride:'ضريبة معتمدة بدل التقدير',retroMonth:'شهر التسوية السابق',retroPlus:'فروق مستحقة',retroMinus:'فروق مستردة',fine:'قيمة الجزاء',fineRef:'المخالفة ومرجع القرار',expenses:'مصروفات مستردة',expenseRef:'مرجع الإيصال',reason:'سبب التعديل',severance:'مستحقات نهاية الخدمة المعتمدة',leavePay:'مقابل رصيد الإجازات',bank:'اسم البنك',account:'الحساب أو IBAN'};
export function fieldType(k:string){return ['grade','title','fineRef','expenseRef','reason','bank','account'].includes(k)?'text':k==='retroMonth'?'month':['joined','left','promotionDate','raiseDate'].includes(k)?'date':'number'}
export function slip(l:Line){
 const details:[string,number|string][]=[['الأساسي المستحق',l.base],['المكافآت والإضافات والاستردادات',l.bonus],['العمل الإضافي',l.overtime],['إجمالي الاستقطاعات',l.deduction],['صافي المستحق',l.net]];
 if(l.hourly)details.push(['دقائق العمل المدفوعة',l.hourly.minutes],['سعر الساعة',l.hourly.rate]);
 for(const [label,value]of Object.entries({'حصة الموظف في التأمين':l.employeeInsurance,'ضريبة المرتبات':l.tax,'صندوق الشهداء':l.fund,'أقساط':l.loanDeduction,'البدلات':l.allowance,'المتغير والعمولات':l.variable,'الحوافز':l.incentive,'تسوية نهاية الخدمة':l.finalPay,'مصروفات':l.expenses,'الزيادة قبل التناسب':l.raiseAmount}))if(value)details.push([label,value]);
 for(const [key,v] of Object.entries(l.items||{}))if(['title','transport','housing','meals','fine','retroPlus','retroMinus','retroMonth','daily','monthly','quarterly','grade'].includes(key))details.push([labels[key],String(v)]);
 return details
}
export function transferRows(run:Run,currency:string){
 if(!run.locked||run.rows.some(x=>x.line.net<0))throw Error('راجع الصافي وأقفل الشهر أولًا');
 const paid=run.rows.filter(x=>x.line.net>0);
 if(!paid.length||paid.some(x=>!x.items.account||!x.items.bank))throw Error('أكمل حسابات التحويل لكل المستحقين قبل التصدير');
 return [['Employee ID','Name','Bank','Account','Currency','Amount'],...paid.map(x=>[x.employee,x.name,String(x.items.bank),String(x.items.account),currency,x.line.net])]
}
export function journal(run:Run,month:string,currency:string){
 if(!run.locked)throw Error('أقفل الشهر أولًا');
 const out:(string|number)[][]=[['Month','Employee ID','Account','Debit','Credit','Currency']];
 for(const {employee,line:l} of run.rows){
 const entries:[string,number][]=[['Wages',Math.round(100*(l.base+l.bonus+l.overtime-(l.expenses||0)))],['Expenses',Math.round(100*(l.expenses||0))],['Employer insurance',Math.round(100*(l.employerInsurance||0))],['Payroll payable',-Math.round(100*l.net)],['Insurance payable',-Math.round(100*((l.employeeInsurance||0)+(l.employerInsurance||0)))],['Income tax',-Math.round(100*(l.tax||0))],['Fund',-Math.round(100*(l.fund||0))],['Employee loans',-Math.round(100*(l.loanDeduction||0))]];
 entries.push(['Other deductions',-entries.reduce((n,x)=>n+x[1],0)]);
 for(const [name,cents]of entries)if(cents)out.push([month,employee,name,Math.max(cents,0)/100,Math.max(-cents,0)/100,currency])
 }
 return out
}
export function csv(rows:(string|number)[][]){return '\ufeff'+rows.map(row=>row.map(cell=>{
 const safe=typeof cell==='string'&&/^[\s]*[=+@-]/.test(cell)?"'"+cell:String(cell);
 return '"'+safe.replaceAll('"','""')+'"'
}).join(',')).join('\r\n')}
