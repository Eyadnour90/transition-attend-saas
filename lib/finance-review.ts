import type {Run,PayRow} from './pay-run.ts';
import type {Snapshot} from './types.ts';
export const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const num=(x:unknown)=>Number(x)||0;
export const sum=<T,>(a:T[],fn:(x:T)=>number)=>round(a.reduce((n,x)=>n+fn(x),0));
export const gross=(r:PayRow)=>r.line.gross??(r.line.base+r.line.bonus+r.line.overtime-num(r.line.expenses));
export const cost=(r:PayRow)=>r.line.employerCost??(gross(r)+num(r.line.expenses)+num(r.line.employerInsurance));
export const shift=(m:string,by:number)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5)-1+by,1)).toISOString().slice(0,7);
export const days=(m:string)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate();
export const fmt=(x:number)=>round(x).toLocaleString('en-US',{maximumFractionDigits:2});
export type Contract={employee:string;until_date:string;starts?:string};
export type Period={month:string;rows:PayRow[]};
export type Data={s:Snapshot;run:Run;month:string;today:string;past:Period[];contracts:Contract[]|null;missing:string[]};
export const severity=['خطأ حرج','يحتاج مراجعة','ملاحظة','بيانات ناقصة','سليم ضمن الفحوص المكتملة'];
export type Flag={level:number;group:string;name:string;id:string;title:string;why:string;action:string};
const canonical=(v:unknown)=>String(v??'').normalize('NFKC').toLowerCase().replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[\s-]+/g,'');
export function audit({s,run,month,past,contracts,missing}:Data,threshold=25){
 const flags:Flag[]=[],accounts=new Map<string,PayRow[]>(),rows=run.rows;
 const prior=past.find(x=>x.month===shift(month,-1));
 const general=(level:number,title:string,why:string,action:string)=>flags.push({level,title,why,action,name:'الشركة',id:'',group:'المسير'});
 if(!prior)general(3,'تعذر قياس تغير إجمالي الأجر','لا توجد نسخة مقفولة متاحة للشهر السابق مباشرة','راجع سجل الأشهر المقفولة');
 else{
 const now=sum(rows,gross),old=sum(prior.rows,gross),n=rows.filter(r=>gross(r)>0).length,p=prior.rows.filter(r=>gross(r)>0).length;
 if(now>old&&n<p)general(1,'الأجور ارتفعت مع انخفاض عدد المستحقين',fmt(old)+' ← '+fmt(now)+' · العدد '+p+' ← '+n,'راجع الزيادات والحوافز والتسويات');
 if(old>0&&Math.abs(now-old)*100>=old*threshold)general(1,'تغير ملحوظ بإجمالي الأجر',fmt((now-old)*100/old)+'%','قارن عناصر الأجر مع الشهر السابق')
 }
 if(!contracts)general(3,'العقود غير متاحة','تعذر تحميل بيانات العقود','أعد التحميل قبل مراجعة التوقعات');
 if(missing.length)general(3,'فترات تعذر تحميلها',missing.join('، '),'أعد المحاولة');
 if(!rows.length)general(3,'مسير فارغ',month,'تحقق من الموظفين والشهر');
 if(!s.loanInstallments&&s.company.plan==='premium')general(3,'تفاصيل الأقساط غير متاحة','لم يتم التحقق من الأرصدة التفصيلية','راجع السلف');
 for(const r of rows){
 const l=r.line,v=r.items,id=r.employee,from=v.joined?String(v.joined):month+'-01',to=v.left?String(v.left):month+'-31';
 const add=(level:number,group:string,title:string,why:string,action:string)=>flags.push({level,group,name:r.name,id,title,why,action});
 const identity=(title:string,actual:number,expected:number)=>{if(Math.abs(round(actual)-round(expected))>.009)add(0,'المطابقة',title,'المسجل '+fmt(actual)+' · المحسوب '+fmt(expected),'راجع مكونات المسير قبل الاعتماد')};
 if(![l.net,l.base,l.bonus,l.overtime,l.deduction].every(Number.isFinite)){add(3,'المطابقة','بيانات مالية غير مكتملة',month,'راجع النسخة المحفوظة');continue}
 identity('الصافي لا يطابق المكونات',l.net,l.base+l.bonus+l.overtime-l.deduction);
 if(l.gross!=null)identity('فرق في الأجر الإجمالي',l.gross,l.base+l.bonus+l.overtime-num(l.expenses));
 if(l.employerCost!=null)identity('فرق في تكلفة الشركة',l.employerCost,gross(r)+num(l.expenses)+num(l.employerInsurance));
 else add(3,'المطابقة','التكلفة التفصيلية غير متاحة','التكلفة المعروضة تقريبية','راجع حصة الشركة والمصروفات');
 if(l.net<0)add(0,'الصافي','صافي سالب',fmt(l.net),'راجع الخصومات والأقساط');
 if(l.deduction<0||l.base<0||num(l.loanDeduction)<0)add(0,'الصافي','مكوّن سالب غير معتاد',month,'راجع الإشارات');
 if(l.deduction>gross(r)*.5&&gross(r)>0)add(1,'الصافي','الخصومات تتجاوز نصف الإجمالي',fmt(l.deduction)+' من '+fmt(gross(r)),'راجع استقطاعات الشهر');
 if(!l.net&&r.active)add(2,'الصافي','صافي صفري',month,'راجع استحقاق الموظف');
 if(!r.active&&!run.locked&&l.base>0)add(1,'الخدمة','موظف غير نشط بأجر أساسي',fmt(l.base),'تحقق من آخر يوم وتسوية المغادرة');
 if((from.slice(0,7)>month||to.slice(0,7)<month)&&l.base>0)add(0,'الخدمة','أجر خارج فترة الخدمة',from+' – '+to,'تحقق من تواريخ الخدمة');
 if(l.finalPay&&!v.left)add(1,'الخدمة','نهاية خدمة دون تاريخ مغادرة',fmt(l.finalPay),'راجع قرار المغادرة');
 const cs=contracts?.filter(x=>x.employee===id&&(!x.starts||x.starts<=month+'-31')).map(x=>x.until_date).sort();
 if(cs?.length&&cs[cs.length-1]<month+'-01'&&l.base>0)add(1,'الخدمة','آخر عقد مسجل انتهى قبل الشهر',cs[cs.length-1],'راجع التجديد قبل أي قرار');
 if(r.previous!=null&&r.previous!==0&&Math.abs(l.net-r.previous)*100>=Math.abs(r.previous)*threshold)add(1,'التغيرات','تغير الصافي عن الشهر السابق',fmt(r.previous)+' ← '+fmt(l.net)+' · '+fmt((l.net-r.previous)*100/Math.abs(r.previous))+'%','راجع الزيادة والإضافي والحوافز');
 if(r.previous===0&&l.net>0)add(2,'التغيرات','انتقال من صفر إلى صافي موجب',fmt(l.net),'تحقق من العودة للعمل');
 const history=past.flatMap(p=>p.rows.filter(x=>x.employee===id).map(x=>x.line.net)).sort((a,b)=>a-b);
 if(history.length>=3){
 const median=(history[Math.floor(history.length/2)]+history[Math.floor((history.length-1)/2)])/2;
 if(median>0&&Math.abs(l.net-median)*100>=threshold*median)add(1,'التغيرات','انحراف عن وسيط الأشهر المقفولة',fmt(l.net)+' مقابل '+fmt(median)+' خلال '+history.length+' أشهر','تحقق من البنود الاستثنائية')
 }
 if(num(v.raisePct)>0&&!v.raiseDate)add(2,'المكونات','زيادة دون تاريخ سريان',fmt(num(v.raisePct))+'%','وثّق تاريخ الزيادة');
 if(num(v.commission)>0&&num(v.sales)*num(v.commissionPct)>0)add(1,'المكونات','عمولة ثابتة ونسبة معًا',fmt(num(v.commission))+' + '+fmt(num(v.sales)*num(v.commissionPct)/100),'تحقق من سياسة الجمع');
 if(num(v.fine)&&!v.fineRef)add(1,'المكونات','جزاء بلا مرجع',fmt(num(v.fine)),'راجع القرار');
 if(num(v.retroPlus)&&num(v.retroMinus))add(2,'المكونات','فروق موجبة وسالبة معًا',String(v.retroMonth||month),'راجع مصدر التسوية');
 if(num(v.expenses)&&!v.expenseRef)add(2,'المكونات','مصروف يدوي بلا مرجع',fmt(num(v.expenses)),'طابق الإيصال');
 if(l.pending)add(1,'الحضور','سجلات تحتاج مراجعة',String(l.pending),'افحص الخروج والحضور خارج فترة العمل');
 const account=canonical(v.account);
 if(account){const a=accounts.get(account)||[];a.push(r);accounts.set(account,a)}
 if(l.net>0&&(!account||!v.bank))add(2,'التحويل','بيانات تحويل غير مكتملة','عند اختيار التحويل البنكي','استكمل الحساب أو تحقق من طريقة الصرف');
 if(l.allowance!=null)identity('فرق في البدلات',l.allowance,num(v.transport)+num(v.housing)+num(v.meals));
 if(l.variable!=null)identity('فرق في الأجر المتغير',l.variable,num(v.variable)+num(v.commission)+round(num(v.sales)*num(v.commissionPct)/100));
 if(l.incentive!=null)identity('فرق في الحوافز',l.incentive,num(v.monthly)+num(v.quarterly));
 if(l.finalPay!=null)identity('فرق في تسوية المغادرة',l.finalPay,num(v.severance)+num(v.leavePay));
 if(l.deduction+.01<num(l.loanDeduction)+num(l.tax)+num(l.employeeInsurance)+num(l.fund))add(0,'المطابقة','الاستقطاعات أقل من مجموع مكوناتها',fmt(l.deduction),'راجع القسط والضريبة والتأمين');
 if(v.taxOverride!=null)add(2,'المكونات','ضريبة مُدخلة يدويًا',fmt(num(v.taxOverride)),'راجع مستند الاعتماد');
 if(v.insured!=null&&num(v.insured)>gross(r))add(2,'المكونات','الأجر التأميني يتجاوز الإجمالي',fmt(num(v.insured)),'راجع حالة الشهر الجزئي');
 if(l.overtime>l.base*.3&&l.overtime>0)add(1,'الحضور','الإضافي يتجاوز ٣٠٪ من الأساسي',fmt(l.overtime),'طابق الساعات مع الاعتماد');
 if(l.hourly&&v.daily!=null)add(0,'المكونات','أجر يومي وبالساعة معًا',month,'تحقق من طريقة الأجر');
 if(v.raiseDate&&String(v.raiseDate).slice(0,7)>month&&l.raiseAmount)add(1,'المكونات','زيادة قبل تاريخها',String(v.raiseDate),'راجع بداية الاستحقاق');
 if(v.sales&&num(v.sales)>0&&!num(v.commissionPct)&&!num(v.commission))add(2,'المكونات','مبيعات دون عمولة',fmt(num(v.sales)),'تأكد من خطة العمولات');
 const edits=s.adjustments.filter(x=>x.employeeId===id&&x.month===month);
 if(!run.locked&&l.gross!=null){
 const components=sum(edits.filter(x=>x.kind==='bonus'),x=>x.amount)+num(l.allowance)+num(l.variable)+num(l.incentive)+num(v.retroPlus)+num(l.finalPay)+num(l.expenses);
 if(Math.abs(components-l.bonus)>.01)add(1,'المطابقة','الإضافات لا تطابق تفاصيل الشهر المتاحة',fmt(l.bonus)+' مقابل '+fmt(components),'حدّث البيانات وطابق التعديلات والمصروفات')
 }
 const seen=new Set<string>();
 for(const x of edits){
 const k=[x.kind,canonical(x.reason),round(x.amount)].join(':');
 if(seen.has(k))add(1,'التكرار',x.kind==='bonus'?'حافز مكرر محتمل':'خصم مكرر محتمل',fmt(x.amount)+' · '+x.id,'طابق سبب ومرجع الحركتين');
 seen.add(k);
 if(x.kind==='bonus'&&x.amount>0&&['monthly','quarterly','transport','housing','meals','commission'].some(key=>num(v[key])===x.amount))add(1,'التكرار','إضافة تساوي حافزًا أو بدلًا في المسير',fmt(x.amount)+' · '+x.id,'تساوي المبلغ وحده لا يثبت التكرار')
 }
 const records=s.records.filter(x=>x.employeeId===id&&x.day.startsWith(month)&&x.day>=from&&x.day<=to);
 const fixed=!l.hourly&&v.daily==null;
 for(const x of records){
 if(x.overtime>0&&!x.overtimeApproved&&fixed)add(2,'الحضور','إضافي غير معتمد',x.day+' · '+fmt(x.overtime),'راجع استحقاق الإضافي');
 if(!fixed||x.waived||!x.deduction)continue;
 const approved=s.requests.find(q=>q.employeeId===id&&q.status==='approved'&&q.start<=x.day&&q.end>=x.day&&(!q.weekdays?.length||q.weekdays.includes(new Date(x.day).getUTCDay()))&&(x.inTime?q.kind==='arrival'&&x.lateMinutes>0:q.kind==='leave'||q.kind==='mission'&&q.fullDay));
 if(approved)add(1,'الحضور','خصم مع إذن أو إجازة أو مأمورية معتمدة',x.day+' · '+fmt(x.deduction)+' · '+approved.id,'راجع مدة التغطية والجزء غير المغطى');
 if(edits.some(a=>a.kind==='deduction'&&a.amount===x.deduction&&a.reason.includes(x.day)))add(1,'التكرار','خصم يدوي يطابق واقعة حضور',x.day+' · '+fmt(x.deduction),'طابق المرجعين')
 }
 if(!run.locked&&l.gross!=null){
 const penalties=fixed?sum(records.filter(x=>!x.waived),x=>x.deduction):0;
 const deduction=penalties+sum(edits.filter(x=>x.kind==='deduction'),x=>x.amount)+num(l.loanDeduction)+num(v.fine)+num(v.retroMinus)+num(l.tax)+num(l.fund)+num(l.employeeInsurance);
 if(Math.abs(deduction-l.deduction)>.01)add(1,'المطابقة','الخصومات لا تطابق التفاصيل المتاحة',fmt(l.deduction)+' مقابل '+fmt(deduction),'راجع اكتمال السجلات والإعفاءات والأقساط')
 }
 if(fixed&&!run.locked&&records.length){const overtime=sum(records,x=>x.overtimeApproved?x.overtime:0);
 if(overtime>l.overtime+.01)add(1,'الحضور','إضافي معتمد يتجاوز المحسوب',fmt(overtime)+' مقابل '+fmt(l.overtime),'طابق الأيام المعتمدة مع المسير')}
 for(const loan of s.loans||[]){
 if(loan.employeeId!==id||loan.status!=='disbursed'||run.locked)continue;
 const due=sum((s.loanInstallments||[]).filter(i=>i.loanId===loan.id&&i.month===month&&!i.paidAt),i=>i.amount);
 if(due>round(loan.amount-loan.paid))add(0,'السلف','قسط يتجاوز الرصيد المتبقي',fmt(due)+' مقابل '+fmt(loan.amount-loan.paid)+' · '+loan.id,'راجع جدول السلفة')
 }
 if(!run.locked&&s.loanDeductionsMonth===month&&s.loanDeductions)identity('اختلاف استقطاع السلف',num(l.loanDeduction),num(s.loanDeductions[id]));
 }
 for(const a of accounts.values())if(a.length>1)for(const r of a)flags.push({level:1,group:'التحويل',name:r.name,id:r.employee,title:'رقم حساب مشترك محتمل',why:a.length+' ملفات بنفس الرقم',action:'راجع البنك والمستفيد قبل التحويل'});
 for(const r of rows)if(!flags.some(x=>x.id===r.employee))flags.push({level:4,group:'المطابقة',name:r.name,id:r.employee,title:severity[4],why:month,action:'راجع نطاق البيانات المتاحة'});
 return flags.sort((a,b)=>a.level-b.level)
}
export const defaults={raise:0,hires:0,salary:0,departures:0,ot:0,extra:0,insurance:0,budget:0,starts:1,turnover:0,exitCost:0,renew:true};
export type Plan=typeof defaults;
export function forecast(data:Data,plan:Plan,branch='',stress=0){
 const {s,run,month,today,contracts,past}=data;
 const ids=new Set(s.employees.filter(e=>e.branchId===branch).map(e=>e.id));
 const scope=(r:PayRow)=>!branch||ids.has(r.employee);
 const rows=run.rows.filter(scope),n=days(month),elapsed=run.locked||month<today.slice(0,7)?n:month>today.slice(0,7)?0:+today.slice(8);
 const history=past.map(x=>({month:x.month,cost:sum(x.rows.filter(scope),cost),ot:sum(x.rows.filter(scope),r=>r.line.overtime)}));
 const avg=(v:number[])=>v.length?round(v.reduce((a,b)=>a+b,0)/v.length):0;
 const end=(r:PayRow)=>String(r.items.left||'9999-12-31');
 const contract=(r:PayRow,m:string)=>contracts?.filter(c=>c.employee===r.employee&&(!c.starts||c.starts<=m+'-31')).map(c=>c.until_date).sort().pop();
 const project=(r:PayRow,ot:boolean)=>{
 const v=ot?r.line.overtime:r.line.base;
 if(run.locked||elapsed===n||(!ot&&!r.line.hourly&&r.items.daily==null))return v;
 const prior=past.flatMap(x=>x.rows.filter(a=>a.employee===r.employee&&(ot||!!a.line.hourly||a.items.daily!=null)).map(a=>ot?a.line.overtime:a.line.base));
 const start=String(r.items.joined||'')>month+'-01'?String(r.items.joined).slice(0,7)===month?+String(r.items.joined).slice(8):n+1:1;
 const last=end(r).startsWith(month)?+end(r).slice(8):end(r)<month?0:n;
 const covered=Math.max(0,Math.min(last,elapsed)-start+1),remaining=Math.max(0,last-Math.max(elapsed,start-1));
 if(!remaining||ot&&(r.line.hourly||r.items.daily!=null))return v;
 const pace=covered>=7||!prior.length?v/Math.max(1,covered):avg(prior)/n;
 return round(v+pace*remaining)
 };
 const actual=sum(rows,cost),net=sum(rows,r=>r.line.net),accrual=sum(rows,r=>project(r,false)+project(r,true)-r.line.base-r.line.overtime);
 const expected=round(actual+accrual);
 const previous=history.find(x=>x.month===shift(month,-1));
 const base=(r:PayRow)=>r.line.hourly||r.items.daily!=null?project(r,false):num((r.line as {monthlyBase?:number}).monthlyBase??r.items.basic??r.line.base)+(r.line.raiseAmount||0);
 const active=rows.filter(r=>r.active&&end(r)>month+'-'+n);
 const schedule=Array.from({length:12},(_,i)=>{
 const m=shift(month,i+1),effect=i+1>=plan.starts,first=m+'-01',last=m+'-'+days(m);
 const eligible=active.filter(r=>end(r)>=first&&String(r.items.joined||'')<=last);
 const monthly=(r:PayRow)=>{
 const start=String(r.items.joined||'')>first?+String(r.items.joined).slice(8):1;
 const stop=end(r)<last?+end(r).slice(8):days(m);
 const fraction=Math.max(0,stop-start+1)/days(m);
 const until=contract(r,m);
 const expiry=until&&until<last?Math.max(0,stop-Math.max(start-1,until<first?0:+until.slice(8)))/days(m):0;
 const pastOt=past.flatMap(p=>p.rows.filter(x=>x.employee===r.employee).map(x=>x.line.overtime));
 const basic=base(r),other=num(r.line.allowance)+num(r.items.variable)+num(r.items.monthly),insurance=num(r.line.employerInsurance),overtime=pastOt.length?avg(pastOt):project(r,true);
 return {basic,other,insurance,overtime,fraction,expiry}
 };
 const parts=eligible.map(monthly);
 const recurring=sum(parts,p=>(p.basic+p.other+p.insurance+p.overtime)*p.fraction);
 const exposure=sum(parts,p=>(p.basic+p.other+p.insurance+p.overtime)*p.expiry);
 const share=(p:typeof parts[number])=>p.fraction-(effect&&!plan.renew?p.expiry:0);
 const units=parts.reduce((n,p)=>n+share(p),0);
 const loss=effect?Math.min(units,plan.departures):0;
 const ratio=units?(units-loss)/units:0;
 const basic=sum(parts,p=>p.basic*share(p)*ratio),increase=effect?round(basic*plan.raise/100):0;
 const hires=effect?plan.hires*plan.salary:0;
 const insurance=round(sum(parts,p=>p.insurance*share(p)*ratio)+(hires+increase)*plan.insurance/100);
 const overtime=round(sum(parts,p=>p.overtime*share(p)*ratio)*Math.max(0,1+(effect?plan.ot+stress:0)/100));
 const other=sum(parts,p=>p.other*share(p)*ratio);
 const replacement=effect?round((units-loss+plan.hires)*plan.turnover/1200*plan.exitCost):0;
 const total=round(basic+increase+hires+insurance+overtime+other+replacement+(effect?plan.extra:0));
 return {month:m,recurring,basic,increase,hires,insurance,overtime,other,replacement,total,exposure,difference:round(total-recurring),gap:plan.budget?round(total-plan.budget):null}
 });
 return {actual,expected,net,accrual,previous,history,elapsed,schedule,count:rows.length,active:active.length,expiring:active.map(r=>({name:r.name,date:contract(r,shift(month,12))})).filter(x=>x.date&&x.date<=shift(month,12)+'-31'),legacy:rows.some(r=>r.line.employerCost==null)}
}
