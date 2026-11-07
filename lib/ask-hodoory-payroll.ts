import type{AskPlan}from'./ask-hodoory-language.ts';
import{buildReport,monthRange,type ReportBundle,type ReportData}from'./reports.ts';
import{previousReportMonth}from'./report-composites.ts';
import{round}from'./domain.ts';
export function explainPayrollChange(bundle:ReportBundle,plan:AskPlan):{text:string;report:ReportData}{
 if(plan.kind!=='payroll'||!plan.comparison||plan.metric!=='net'||plan.status!=='all')throw Error('INVALID_PAYROLL_EXPLANATION');
 const month=plan.from.slice(0,7),prior=previousReportMonth(month),base={kind:'payroll' as const,branch:plan.branch,employee:plan.employee,status:'all'};
 const current=buildReport(bundle,{...base,...monthRange(month)},'ar'),previous=buildReport(bundle,{...base,...monthRange(prior)},'ar');
 const sum=(d:ReportData,c:number)=>round(d.rows.reduce((n,r)=>n+Number(r[c]),0));
 const components=[{label:'الأساسي',column:3,sign:1},{label:'الخصومات دون أقساط السلف',column:4,sign:-1},{label:'أقساط السلف',column:5,sign:-1},{label:'البونص',column:6,sign:1},{label:'الأوفر تايم المعتمد',column:7,sign:1}];
 const rows=components.map(c=>{const a=sum(current,c.column),b=sum(previous,c.column);return[c.label,a,b,round(a-b),round((a-b)*c.sign)]});
 const net=sum(current,8),old=sum(previous,8),difference=round(net-old),explained=round(rows.reduce((n,r)=>n+Number(r[4]),0)),unexplained=round(difference-explained),currency=current.currency;
 const num=(n:number)=>n.toLocaleString('ar-EG',{maximumFractionDigits:2});
 const effects=rows.filter(r=>Number(r[4])!==0).sort((a,b)=>Math.abs(Number(b[4]))-Math.abs(Number(a[4])));
 let text=difference>0?'زاد صافي الرواتب بمقدار '+num(difference):difference<0?'انخفض صافي الرواتب بمقدار '+num(-difference):'لم يتغير صافي الرواتب';text+=' '+currency+' مقارنة بالشهر السابق.';
 if(effects.length)text+=' أثر البنود في الصافي: '+effects.map(r=>String(r[0])+' '+(Number(r[4])>0?'+':'')+num(Number(r[4]))+' '+currency).join('، ')+'.';
 const states=[month,prior].map(m=>bundle.snapshots.find(x=>x.month===m)!.state),closed=states.every((s,i)=>s.closedMonths.includes(i===0?month:prior));
 if(!closed)text+=' يوجد كشف مفتوح؛ هذه مقارنة تقديرية بالبيانات الحالية.';
 const notes=['الصافي = الأساسي − الخصومات − أقساط السلف + البونص + الأوفر تايم المعتمد. زيادة الخصومات تقلل الصافي، ونقصها يزيده.','هذا تفصيل حسابي لأثر البنود المسجلة؛ لا يستنتج أسبابًا إدارية أو نوايا للموظفين.','حالة الكشف: '+month+' '+(states[0].closedMonths.includes(month)?'مقفل ومثبت':'مفتوح وتقديري')+' / '+prior+' '+(states[1].closedMonths.includes(prior)?'مقفل ومثبت':'مفتوح وتقديري'),...current.notes];
 if(unexplained){rows.push(['فرق غير مفسر من البنود الظاهرة','—','—','—',unexplained]);notes.unshift('يوجد فرق قدره '+num(unexplained)+' '+currency+' بين تغير الصافي المثبت وأثر البنود الظاهرة. يحتاج مراجعة الكشف؛ لم أنسبه إلى سبب غير مسجل.');text+=' يوجد جزء غير مفسر من الفرق يحتاج مراجعة الكشف.'}
 rows.push(['صافي الرواتب',net,old,difference,difference]);
 return{text,report:{title:'شرح فرق صافي الرواتب',headers:['البند',month,prior,'التغير في قيمة البند','أثر التغير على الصافي'],rows,currency,notes,summary:[{label:'صافي الشهر المختار',value:net},{label:'صافي الشهر السابق',value:old},{label:'الفرق في الصافي',value:difference}],sections:[{...current,title:'كشف الشهر المختار — '+month},{...previous,title:'كشف الشهر السابق — '+prior}]}};
}
