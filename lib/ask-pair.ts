import {normalizeArabic as norm,type AskPlan} from './ask-hodoory-language.ts';
import {simplify,fluent} from './ask-fluent.ts';
import type {Snapshot} from './types.ts';
import type {AskAnswer} from './ask-hodoory-answer.ts';

const topics:Record<string,string>={'التاخير':'مين اتأخر','تاخير':'مين اتأخر','دقايق التاخير':'إجمالي دقائق التأخير','دقائق التاخير':'إجمالي دقائق التأخير','الحضور':'مين حضر','حضور':'مين حضر','غياب':'مين غاب','الغياب':'مين غاب'};
const periods=['الشهر اللي فات','الشهر ده','الشهر الحالي','الشهر الماضي','الاسبوع ده','الاسبوع اللي فات','اول امبارح','امبارح','النهارده','اليوم','امس','هذا الشهر'];
export function pair(raw:string,s:Snapshot,now:string):undefined|string|[AskPlan,AskPlan]{
 const q=simplify(raw);
 const match=q.match(/^(?:قارن(?:لي)? |مقارنه |ايه الفرق في )?(دقايق التاخير|دقائق التاخير|التاخير|تاخير|الحضور|حضور|الغياب|غياب) (?:ما )?بين (.+)$/);
 if(!match)return;
 const topic=topics[match[1]];
 let rest=match[2],period='';
 const both=periods.find(x=>rest.endsWith(' '+x)&&!periods.some(y=>rest.startsWith(y+' ')));
 if(both){period=both;rest=rest.slice(0,-both.length).trim()}
 const parts=rest.split(/ (?:مقابل |و ?)/);
 const problem='اكتب فترتين، أو اسمين كاملين، أو اسم كل فرع مع كلمة فرع. مثال «قارن التأخير بين امبارح والنهارده».';
 if(parts.length!==2||parts[0]===parts[1])return problem;
 const dates=parts.every(x=>periods.includes(x));
 const branches=parts.every(x=>x.startsWith('فرع '));
 const plans:AskPlan[]=[];
 for(const x of parts){
 const matches=dates?[]:branches?s.branches.filter(b=>'فرع '+norm(b.name).replace(/^فرع /,'')===x):s.employees.filter(e=>norm(e.name)===x);
 if(!dates&&matches.length!==1)return problem;
 const parsed=fluent(topic+' '+(dates?x:period),s,now,dates?{}:branches?{branch:matches[0].id}:{employee:matches[0].id});
 if(!parsed.ok)return parsed.message;
 plans.push(parsed.plan)
 }
 return [plans[0],plans[1]]
}
export function pairAnswer(a:AskAnswer,b:AskAnswer):AskAnswer{
 if(!a.ok)return a;if(!b.ok)return b;
 const late=a.plan.kind==='late';
 const values=(x:Extract<AskAnswer,{ok:true}>)=>[0,1,...(late?[3]:[])].map(i=>Number(x.report.summary[i].value));
 const left=values(a),right=values(b);
 const delta=left.map((x,i)=>right[i]-x);
 const headings=['عدد الموظفين',late?'مرات التأخير':'الأيام المسجلة',...(late?['دقائق التأخير']:[])];
 const primary=late?(a.plan.employee==='all'&&a.plan.metric!=='minutes'?1:2):1;
 const change=delta[primary];
 return {...a,plan:{...a.plan,comparison:true,from:[a.plan.from,b.plan.from].sort()[0],to:[a.plan.to,b.plan.to].sort()[1]},scope:a.scope+' مقابل '+b.scope,
 text:headings[primary]+' في النطاق الثاني '+(change===0?'مساوية للأول':(change>0?'أعلى':'أقل')+' بفارق '+Math.abs(change))+' ('+left[primary]+' في الأول، '+right[primary]+' في الثاني).',
 report:{title:'مقارنة — '+a.report.title,headers:['النطاق',...headings],rows:[[a.scope,...left],[b.scope,...right],['الثاني ناقص الأول',...delta]],summary:headings.map((label,i)=>({label:'فرق '+label,value:delta[i]})),notes:['المقارنة بالإجماليات المسجلة، دون تعديل لاختلاف عدد الموظفين أو أيام الفترة. غياب البصمة وحده لا يثبت الغياب.'],currency:a.report.currency,sections:[a.report,b.report]}}
}
