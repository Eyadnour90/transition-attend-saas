// End-of-service estimate under Egyptian Labour Law No. 14 of 2025 (in force since 1 Sep 2025).
// It is an estimate for planning, not legal advice: courts decide compensation, and the pension and
// insurance benefits come from social insurance (Law 148 of 2019), not from the employer.
export type EndReason='resignation'|'employer_notice'|'employer_no_notice'|'unjustified'|'fixed_term_end'|'fixed_term_employer'|'retirement';
export type EndInput={start:string;end:string;wage:number;reason:EndReason;noticeDays:number;leaveDays:number;unpaidDays:number;extras:number;deductions:number};
export type EndLine={key:string;ar:string;en:string;amount:number;noteAr?:string;noteEn?:string;minimum?:boolean};
export type EndResult={years:number;months:number;days:number;serviceYears:number;daily:number;lines:EndLine[];total:number;warnings:{ar:string;en:string}[]};

const NOTICE_DAYS=90;
const round=(n:number)=>Math.round(n*100)/100;
function span(a:string,b:string){
 const s=new Date(a+'T00:00:00Z'),e=new Date(b+'T00:00:00Z');e.setUTCDate(e.getUTCDate()+1);// the last day counts
 let y=e.getUTCFullYear()-s.getUTCFullYear(),m=e.getUTCMonth()-s.getUTCMonth(),d=e.getUTCDate()-s.getUTCDate();
 if(d<0){m--;d+=new Date(Date.UTC(e.getUTCFullYear(),e.getUTCMonth(),0)).getUTCDate()}
 if(m<0){y--;m+=12}
 return{years:y,months:m,days:d,serviceYears:y+m/12+d/365};
}

export function endOfService(i:EndInput):EndResult{
 if(!/^\d{4}-\d\d-\d\d$/.test(i.start)||!/^\d{4}-\d\d-\d\d$/.test(i.end)||i.end<i.start)throw Error('DATES');
 if(!(i.wage>0))throw Error('WAGE');
 const t=span(i.start,i.end),daily=i.wage/30,lines:EndLine[]=[],warnings:EndResult['warnings']=[];
 const add=(l:EndLine)=>{if(l.amount>0)lines.push({...l,amount:round(l.amount)})};
 add({key:'unpaid',ar:'أجر أيام اشتغلها ولسه ماقبضهاش',en:'Wages for days worked and not yet paid',amount:daily*Math.max(0,i.unpaidDays)});
 add({key:'leave',ar:'رصيد الإجازات السنوية اللي مااتاخدتش',en:'Unused annual leave balance',amount:daily*Math.max(0,i.leaveDays),noteAr:'من المستحقات عند انتهاء العقد (م. 171).',noteEn:'Part of the dues at the end of the contract (Art. 171).'});
 const noticeShort=Math.max(0,NOTICE_DAYS-Math.max(0,i.noticeDays));
 if(['employer_notice','employer_no_notice','unjustified'].includes(i.reason)&&noticeShort>0)
  add({key:'notice',ar:`مقابل مهلة الإخطار (${noticeShort} يوم من 3 شهور)`,en:`Pay in lieu of notice (${noticeShort} of 90 days)`,amount:daily*noticeShort,noteAr:'الإخطار 3 شهور مكتوب في العقد غير محدد المدة، ولو ماتدّاش يستحق أجر المدة أو الباقي منها (م. 156 و164).',noteEn:'Open-ended contracts need 3 months of written notice; if not given, the wage for the period or its remainder is due (Arts. 156, 164).'});
 if(i.reason==='unjustified')
  add({key:'compensation',ar:`تعويض الإنهاء بدون سبب مشروع (شهرين × ${round(t.serviceYears)} سنة)`,en:`Compensation for termination without a legitimate reason (2 months × ${round(t.serviceYears)} years)`,amount:i.wage*2*t.serviceYears,minimum:true,noteAr:'ده الحد الأدنى، والمحكمة العمالية هي اللي بتحكم بيه وممكن تزوده (م. 165).',noteEn:'This is the minimum; the labour court awards it and may award more (Art. 165).'});
 if(i.reason==='fixed_term_employer'){
  if(t.serviceYears>5)add({key:'fixed',ar:`مكافأة عقد محدد المدة أكتر من 5 سنين (شهر × ${round(t.serviceYears)} سنة)`,en:`Fixed-term contract over 5 years (1 month × ${round(t.serviceYears)} years)`,amount:i.wage*t.serviceYears,noteAr:'لما صاحب العمل ينهي عقد محدد المدة مدته أكتر من 5 سنين (م. 154).',noteEn:'When the employer ends a fixed-term contract longer than 5 years (Art. 154).'});
  else warnings.push({ar:'مكافأة الشهر عن كل سنة في العقد محدد المدة بتكون لما مدة العقد تعدّي 5 سنين.',en:'The one-month-per-year payment applies to fixed-term contracts longer than 5 years.'});
 }
 add({key:'extras',ar:'مستحقات تانية (أوفر تايم، عمولات، مكافآت)',en:'Other dues (overtime, commissions, bonuses)',amount:Math.max(0,i.extras)});
 const gross=lines.reduce((n,l)=>n+l.amount,0),ded=Math.max(0,i.deductions);
 if(ded>0)lines.push({key:'deductions',ar:'خصومات (سلف أو أقساط باقية)',en:'Deductions (remaining advances or installments)',amount:-round(ded)});
 if(i.reason==='resignation')warnings.push({ar:'الاستقالة لازم تكون مكتوبة وموقّعة ومعتمدة من مكتب العمل، ولصاحب العمل 10 أيام يرد وإلا تعتبر مقبولة (م. 167). مفيش تعويض إنهاء في الاستقالة.',en:'A resignation must be written, signed and approved by the labour office; the employer has 10 days to respond or it is deemed accepted (Art. 167). No termination compensation applies.'});
 if(i.reason==='employer_no_notice'||i.reason==='employer_notice')warnings.push({ar:'إنهاء صاحب العمل للعقد غير محدد المدة لازم يكون لسبب مشروع وكافي، وإلا ممكن يتحسب إنهاء بدون سبب ويستحق تعويض.',en:'An employer may end an open-ended contract only for a legitimate, sufficient reason; otherwise compensation may be due.'});
 if(i.reason==='retirement')warnings.push({ar:'المعاش ومكافأة نهاية الخدمة بيتصرفوا من التأمينات الاجتماعية (قانون 148 لسنة 2019) مش من صاحب العمل، طالما الموظف مؤمَّن عليه.',en:'Pension and end-of-service benefits are paid by social insurance (Law 148 of 2019), not the employer, for insured employees.'});
 warnings.push({ar:'المستحقات بتتصرف خلال 7 أيام عمل من انتهاء العقد (م. 171).',en:'Dues are paid within 7 working days of the end of the contract (Art. 171).'});
 return{...t,serviceYears:round(t.serviceYears),daily:round(daily),lines,total:round(gross-ded),warnings};
}
