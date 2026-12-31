// حاسبة نهاية الخدمة حسب سياسة الشركة: كل شركة بتحط قواعدها في «سياسة نهاية الخدمة»
// (الأجر اليومي، الإجازات، مهلة الإخطار، ومكافأة كل سبب لانتهاء العقد)، والحساب بيمشي عليها بالظبط.
// القيم الافتراضية نقطة بداية بس (قريبة من المتعارف عليه في مصر)، والشركة تغيّرها زي ما هي عايزة.
export type EndReason='resignation'|'employer_notice'|'employer_no_notice'|'unjustified'|'fixed_term_end'|'fixed_term_employer'|'retirement';
export const END_REASONS:EndReason[]=['resignation','employer_notice','employer_no_notice','unjustified','fixed_term_end','fixed_term_employer','retirement'];
// مكافأة السبب: rateFirst شهر عن كل سنة لحد threshold سنة، وrateAfter شهر عن كل سنة بعدها، × percent٪، ولو مدة الخدمة أقل من minYears مفيش مكافأة.
export type EndRule={rateFirst:number;rateAfter:number;threshold:number;minYears:number;percent:number;notice:boolean};
export type EndPolicy={divisor:number;leavePayout:boolean;leaveCap:number;noticeDays:number;resignNoticeDays:number;resignDeduct:boolean;payDays:number;note:string;rules:Record<EndReason,EndRule>};
export type EndInput={start:string;end:string;wage:number;reason:EndReason;noticeDays:number;leaveDays:number;unpaidDays:number;extras:number;deductions:number};
export type EndLine={key:string;ar:string;en:string;amount:number;noteAr?:string;noteEn?:string};
export type EndResult={years:number;months:number;days:number;serviceYears:number;daily:number;lines:EndLine[];total:number;warnings:{ar:string;en:string}[]};

const rule=(rateFirst:number,notice:boolean,extra:Partial<EndRule>={}):EndRule=>({rateFirst,rateAfter:rateFirst,threshold:0,minYears:0,percent:100,notice,...extra});
export const DEFAULT_END_POLICY:EndPolicy={divisor:30,leavePayout:true,leaveCap:0,noticeDays:90,resignNoticeDays:0,resignDeduct:false,payDays:7,note:'',rules:{
 resignation:rule(0,false),employer_notice:rule(0,true),employer_no_notice:rule(0,true),unjustified:rule(2,true),
 fixed_term_end:rule(0,false),fixed_term_employer:rule(1,false,{minYears:5}),retirement:rule(0,false)}};

const num=(v:unknown,min:number,max:number,dflt:number)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n*100)/100)):dflt};
// بياخد أي حاجة جاية من الداتابيز أو الفورم ويرجّع سياسة سليمة (القيم برّه الحدود بتتظبط، والناقص بياخد الافتراضي)
export function normalizeEndPolicy(p:unknown):EndPolicy{
 const x=(p&&typeof p==='object'?p:{}) as Partial<EndPolicy>&{rules?:Partial<Record<EndReason,Partial<EndRule>>>},d=DEFAULT_END_POLICY;
 const rules={} as Record<EndReason,EndRule>;
 for(const r of END_REASONS){const a:Partial<EndRule>=x.rules?.[r]||{},b=d.rules[r];rules[r]={rateFirst:num(a.rateFirst,0,24,b.rateFirst),rateAfter:num(a.rateAfter??a.rateFirst,0,24,b.rateAfter),threshold:num(a.threshold,0,50,b.threshold),minYears:num(a.minYears,0,50,b.minYears),percent:num(a.percent,0,100,b.percent),notice:typeof a.notice==='boolean'?a.notice:b.notice}}
 return{divisor:num(x.divisor,1,31,d.divisor),leavePayout:typeof x.leavePayout==='boolean'?x.leavePayout:d.leavePayout,leaveCap:num(x.leaveCap,0,365,d.leaveCap),noticeDays:num(x.noticeDays,0,365,d.noticeDays),resignNoticeDays:num(x.resignNoticeDays,0,365,d.resignNoticeDays),resignDeduct:typeof x.resignDeduct==='boolean'?x.resignDeduct:d.resignDeduct,payDays:num(x.payDays,0,90,d.payDays),note:String(x.note??'').slice(0,600),rules};
}

const round=(n:number)=>Math.round(n*100)/100;
const fmt=(n:number)=>String(round(n));
function span(a:string,b:string){
 const s=new Date(a+'T00:00:00Z'),e=new Date(b+'T00:00:00Z');e.setUTCDate(e.getUTCDate()+1);// آخر يوم بيتحسب
 // Count completed calendar months from the original date, clamping to month end.
 const anniversary=(months:number)=>{
  const last=new Date(Date.UTC(s.getUTCFullYear(),s.getUTCMonth()+months+1,0));
  last.setUTCDate(Math.min(s.getUTCDate(),last.getUTCDate()));
  return last;
 };
 let months=(e.getUTCFullYear()-s.getUTCFullYear())*12+e.getUTCMonth()-s.getUTCMonth();
 if(anniversary(months)>e)months--;
 const y=Math.floor(months/12),m=months%12,d=(e.getTime()-anniversary(months).getTime())/86400000;
 return{years:y,months:m,days:d,serviceYears:y+m/12+d/365};
}
// المكافأة بالشهور حسب قاعدة السبب
export function gratuityMonths(r:EndRule,years:number){
 if(years<r.minYears)return 0;
 const first=r.threshold>0?Math.min(years,r.threshold):years,after=r.threshold>0?Math.max(0,years-r.threshold):0;
 return (first*r.rateFirst+after*r.rateAfter)*r.percent/100;
}

export function endOfService(i:EndInput,policy:EndPolicy=DEFAULT_END_POLICY):EndResult{
 if(!/^\d{4}-\d\d-\d\d$/.test(i.start)||!/^\d{4}-\d\d-\d\d$/.test(i.end)||i.end<i.start)throw Error('DATES');
 if(!(i.wage>0))throw Error('WAGE');
 const p=normalizeEndPolicy(policy),r=p.rules[i.reason],t=span(i.start,i.end),daily=i.wage/p.divisor,lines:EndLine[]=[],warnings:EndResult['warnings']=[];
 const add=(l:EndLine)=>{if(l.amount>0)lines.push({...l,amount:round(l.amount)})};
 add({key:'unpaid',ar:'أجر أيام اشتغلها ولسه ماقبضهاش',en:'Wages for days worked and not yet paid',amount:daily*Math.max(0,i.unpaidDays)});
 if(p.leavePayout){const days=p.leaveCap>0?Math.min(Math.max(0,i.leaveDays),p.leaveCap):Math.max(0,i.leaveDays);
  add({key:'leave',ar:`رصيد الإجازات اللي مااتاخدتش (${fmt(days)} يوم)`,en:`Unused leave balance (${fmt(days)} days)`,amount:daily*days,noteAr:p.leaveCap>0&&i.leaveDays>p.leaveCap?`سياسة الشركة: بحد أقصى ${fmt(p.leaveCap)} يوم.`:undefined,noteEn:p.leaveCap>0&&i.leaveDays>p.leaveCap?`Company policy: up to ${fmt(p.leaveCap)} days.`:undefined})}
 else if(i.leaveDays>0)warnings.push({ar:'سياسة الشركة: رصيد الإجازات مابيتصرفش فلوس عند انتهاء الخدمة.',en:'Company policy: unused leave is not paid out.'});
 const short=Math.max(0,p.noticeDays-Math.max(0,i.noticeDays));
 if(r.notice&&short>0)add({key:'notice',ar:`مقابل مهلة الإخطار (${fmt(short)} يوم من ${fmt(p.noticeDays)})`,en:`Pay in lieu of notice (${fmt(short)} of ${fmt(p.noticeDays)} days)`,amount:daily*short});
 const months=gratuityMonths(r,t.serviceYears);
 if(months>0){const parts=r.threshold>0&&r.rateAfter!==r.rateFirst?`${fmt(r.rateFirst)} شهر عن كل سنة لحد ${fmt(r.threshold)} سنين، و${fmt(r.rateAfter)} بعدها`:`${fmt(r.rateFirst)} شهر عن كل سنة`;
  add({key:'gratuity',ar:`مكافأة نهاية الخدمة (${parts}${r.percent<100?`، ${fmt(r.percent)}٪`:''} × ${fmt(t.serviceYears)} سنة)`,en:`End-of-service award (${fmt(months)} months of wage)`,amount:i.wage*months})}
 else if(r.minYears>0&&t.serviceYears<r.minYears&&(r.rateFirst>0||r.rateAfter>0))warnings.push({ar:`سياسة الشركة: المكافأة للسبب ده بتبدأ بعد ${fmt(r.minYears)} سنين خدمة.`,en:`Company policy: the award for this reason starts after ${fmt(r.minYears)} years of service.`});
 add({key:'extras',ar:'مستحقات تانية (أوفر تايم، عمولات، مكافآت)',en:'Other dues (overtime, commissions, bonuses)',amount:Math.max(0,i.extras)});
 const gross=lines.reduce((n,l)=>n+l.amount,0);
 let ded=Math.max(0,i.deductions);
 if(ded>0)lines.push({key:'deductions',ar:'خصومات (سلف أو أقساط باقية)',en:'Deductions (remaining advances or installments)',amount:-round(ded)});
 if(i.reason==='resignation'&&p.resignDeduct&&p.resignNoticeDays>0){const miss=Math.max(0,p.resignNoticeDays-Math.max(0,i.noticeDays));if(miss>0){const v=round(daily*miss);ded+=v;lines.push({key:'resign_notice',ar:`خصم مهلة الإخطار الناقصة من الموظف (${fmt(miss)} يوم من ${fmt(p.resignNoticeDays)})`,en:`Missed resignation notice (${fmt(miss)} of ${fmt(p.resignNoticeDays)} days)`,amount:-v})}}
 if(p.payDays>0)warnings.push({ar:`سياسة الشركة: المستحقات بتتصرف خلال ${fmt(p.payDays)} يوم عمل من آخر يوم.`,en:`Company policy: dues are paid within ${fmt(p.payDays)} working days of the last day.`});
 if(p.note.trim())warnings.push({ar:p.note.trim(),en:p.note.trim()});
 return{...t,serviceYears:round(t.serviceYears),daily:round(daily),lines,total:round(gross-ded),warnings};
}
