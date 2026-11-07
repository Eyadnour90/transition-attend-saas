import type{Snapshot}from'./types.ts';
import{normalizeArabic,askLocalDay,type AskPlan,type AskParse,type AskOverrides}from'./ask-hodoory-language.ts';
import{parseConversationQuestion}from'./ask-hodoory-conversation.ts';
import type{AskCapability,CohortCondition}from'./ask-hodoory-capability-types.ts';
import{normalizeHrVocabulary}from'./ask-hodoory-vocabulary.ts';
import{companyReader}from'./staff-access.ts';
import{monthRange}from'./reports.ts';
const numbers:Record<string,number>={واحد:1,واحده:1,اثنين:2,اتنين:2,اثنان:2,ثلاثه:3,ثلاث:3,تلاته:3,اربع:4,اربعه:4,خمسه:5,خمس:5,سته:6,ست:6,سبعه:7,سبع:7,ثمانيه:8,تمانيه:8,تسعه:9,تسع:9,عشره:10,عشر:10,نص:.5,نصف:.5,ربع:.25,ثلاثين:30,تلاتين:30,ستين:60};
const numberPattern='(?:\\d+|'+Object.keys(numbers).join('|')+')';
const operatorPattern='(?:اكثر من|اكتر من|اقل من|علي الاقل|بحد اقصي|يساوي|بالضبط)';
const fail=(message:string):AskParse=>({ok:false,message,choices:[]});
function protectNames(q:string,s:Snapshot){const saved:string[]=[];const names=[...s.branches.map(b=>'فرع '+normalizeArabic(b.name).replace(/^فرع /,'')),...s.employees.map(e=>normalizeArabic(e.name)).filter(n=>n.includes(' '))].sort((a,b)=>b.length-a.length);let text=' '+q+' ';for(const n of names)while(text.includes(' '+n+' ')){text=text.replace(' '+n+' ',' __scope_'+saved.length+'__ ');saved.push(n)}return{text:text.trim(),restore:(v:string)=>v.replace(/__scope_(\d+)__/g,(_,n)=>saved[Number(n)])}}
export function parseAskCapabilities(raw:string,s:Snapshot,now:string,overrides:AskOverrides={},previous?:AskPlan):AskParse{
 if(!companyReader(s)||raw.length>600)return parseConversationQuestion(raw,s,now,overrides,previous);
 if(previous&&(previous.tenantId!==s.company.id||previous.actorId!==s.me.id))return fail('ابدأ محادثة جديدة بعد تغيير الحساب أو الشركة.');
 const normalized=normalizeHrVocabulary(raw,s);if(/__scope_|__condition_|\b(?:select|insert|update|delete|drop|alter|truncate|grant|sql|script)\b|https?:|[<>{}]/.test(normalized))return fail('اكتب سؤالًا عن تقارير شركتك. لا أنفذ أوامر أو تعليمات من نص السؤال.');
 const protectedQuery=protectNames(normalized,s);let q=protectedQuery.text,capability:AskCapability|undefined,base='';
 const policyStart=/^(?:(?:اشرح|وضح|اعرض|وريني) (?:سياسه|قواعد|نظام) (?:الشركه|الحضور|التاخير|الخصومات|الاجازات|الاذونات|الاوفرتايم)|(?:سياسه|قواعد) (?:الشركه|الحضور|التاخير|الاجازات|الاذونات|الاوفرتايم)(?: ايه)?|(?:التاخير|الخصم|الغياب|الاوفرتايم) (?:بيتحسب|بيتحسبوا|يتحسب|يحسب) (?:ازاي|كيف)|(?:ازاي|كيف) (?:بيتحسب|نحسب|يحسب) (?:التاخير|الخصم|الغياب|الاوفرتايم)|امتي بيتخصم يوم)/;
 const payslipStart=/^(?:(?:ليه|لماذا) (?:صافي )?(?:مرتب|راتب) |(?:اشرح|وضح|فصل) (?:حساب|تفاصيل|مفردات) (?:صافي )?(?:مرتب|راتب) )/;
 const reviewStart=/^(?:راجع البيانات|راجع بيانات التقارير|مراجعه البيانات|مراجعه التقارير|ايه اللي محتاج مراجعه|ما الذي يحتاج مراجعه|اعرض البيانات المحتاجه مراجعه|اعرض ملاحظات المراجعه|هل فيه اخطاء في البيانات)/;
 const pMatch=q.match(policyStart),payMatch=q.match(payslipStart),rMatch=q.match(reviewStart);
 if(pMatch){const topic=pMatch[0].includes('اجاز')?'leave':pMatch[0].includes('اذون')?'permissions':pMatch[0].includes('اوفر')?'overtime':/تاخير|خصم|غياب/.test(pMatch[0])?'late':'all';capability={mode:'policy',topic};base='عدد الموظفين اليوم '+q.slice(pMatch[0].length).replace(/اليوم|النهارده|هذا الشهر|الشهر الحالي|الشهر ده/g,' ');}
 else if(payMatch){capability={mode:'payslip'};let rest=q.slice(payMatch[0].length).replace(/(?:طلع كده|طلع كدا|نزل كده|نزل كدا|طلع كام|اتحسب ازاي|بيتحسب ازاي|كده|كدا|بالتفصيل)(?: |$)/g,' ');base='الرواتب '+rest;}
 else if(rMatch){capability={mode:'review'};base='الرواتب '+q.slice(rMatch[0].length);}
 else if(previous?.capability&&/^(?:(?:طيب|طب) )?(?:فرع .+|كل الفروع|جميع الفروع|كل الموظفين|جميع الموظفين|و?الشهر اللي فات|و?الشهر الماضي|و?الشهر ده|هذا الشهر|نفس التقرير الشهر اللي فات)(?: بس)?$/.test(normalized)){
  const canonical={...previous,capability:undefined,kind:previous.capability.mode==='policy'?'headcount':previous.capability.mode==='payslip'?'payroll':previous.capability.mode==='cohort'&&!previous.capability.financial?'attendance':'payroll',comparison:false,explainPayroll:undefined}as AskPlan;
  const parsed=parseConversationQuestion(raw,s,now,overrides,canonical);if(!parsed.ok)return parsed;
  if(previous.capability.mode==='policy'&&/الشهر اللي فات|الشهر الماضي|الشهر السابق|امبارح|امس/.test(q))return fail('شرح السياسة هنا للإعدادات المطبقة حاليًا. للحساب التاريخي اطلب شرح راتب موظف أو تقرير حضوره بقواعد الأيام المحفوظة.');
  return finish({...parsed.plan,...(previous.capability.mode==='policy'?{from:askLocalDay(now,s.company.policy.timezone),to:askLocalDay(now,s.company.policy.timezone)}:{}),kind:previous.kind,capability:previous.capability,notes:[...previous.notes,...parsed.plan.notes]},s,now,raw);
 }else{
  const trigger=(/(?:اتاخر|تاخر|متاخر|تاخير)/.test(q)&&/(?:غياب|غاب)/.test(q))||/\sاو\s|(?:مالهمش|مالوش|بدون|دون|من غير|ليس لديهم|ليس له).*اذن|(?:قسط|اقساط).*سلف|(?:متصرفش|متصرفته?ش|غير مصروف|لم يصرف|لم تصرف)/.test(q);
  if(!trigger)return parseConversationQuestion(raw,s,now,overrides,previous);
  q=q.replace(/(^| )و(?=اتاخر|تاخر|غاب|عنده|عندهم|مرتبه|مرتبهم|اللي)/g,'$1و ');
  const leaves:{condition:CohortCondition;start:number;end:number}[]=[];
  const add=(rx:RegExp,make:(m:RegExpMatchArray)=>CohortCondition)=>{let match;while((match=rx.exec(q))){if(leaves.some(x=>match!.index<x.end&&match!.index+match![0].length>x.start))continue;leaves.push({condition:make(match),start:match.index,end:match.index+match[0].length})}};
  const op=(value:string|undefined):CohortCondition['op']=>value==='اقل من'?'lt':value==='علي الاقل'?'gte':value==='بحد اقصي'?'lte':value==='يساوي'||value==='بالضبط'?'eq':'gt';
  const num=(v:string)=>numbers[v]??Number(v);
  // Exclusion applies to each late day, not to having any unrelated request in the month.
  add(/(?:المتاخرين|متاخرين|اتاخروا|اتاخر|تاخروا|تاخر|التاخير)(?: اللي| الذين)? (?:مالهمش|مالوش|بدون|دون|من غير|ليس لديهم|ليس له) (?:اذن|اذونات)(?: حضور)? معتمد(?:ه)?/g,()=>({metric:'unpermittedLateEvents',op:'gt',value:0}));
  add(new RegExp('(?:اتاخروا|اتاخر|تاخروا|تاخر|المتاخرين|متاخرين|التاخير)(?:\\s+('+operatorPattern+')\\s+('+numberPattern+')\\s*(مرات|مره|دقيقه|دقائق|دقايق|ساعه))?','g'),m=>({metric:/دقيق|دقايق|ساعه/.test(m[3]||'')?'lateMinutes':'lateEvents',op:op(m[1]),value:m[2]?num(m[2])*(m[3]==='ساعه'?60:1):0}));
  add(new RegExp('(?:(?:عنده|عندهم) )?(?:غياب(?: مسجل)?|غابوا|غاب)(?:\\s+('+operatorPattern+')?\\s*('+numberPattern+')?\\s*(يومين|يوما|ايام|يوم))?','g'),m=>({metric:'absenceDays',op:m[3]?m[1]?op(m[1]):'eq':'gt',value:m[3]==='يومين'?2:m[2]?num(m[2]):m[3]?1:0}));
  add(/(?:عنده|عندهم|عندها|عليهم) (?:قسط|اقساط) (?:سلفه|سلف)/g,()=>({metric:'loanDue',op:'gt',value:0}));
  add(/(?:مرتبه|مرتبهم|رواتبهم|الرواتب) (?:لسه متصرفش|لسه متصرفت?ش|غير مصروف(?:ه)?|لم يصرف|لم تصرف)/g,()=>({metric:'unpaid',op:'eq',value:1}));
  leaves.sort((a,b)=>a.start-b.start);if(!leaves.length)return parseConversationQuestion(raw,s,now,overrides,previous);
  if(leaves.length>6)return fail('استخدم حتى ستة شروط في السؤال الواحد.');
  if(leaves.some(x=>!Number.isFinite(x.condition.value)||x.condition.value<0||!Number.isInteger(x.condition.value)||x.condition.value>1e6))return fail('استخدم عددًا صحيحًا من المرات أو الدقائق أو أيام الغياب.');
  const operators:string[]=[];for(let i=1;i<leaves.length;i++){const gap=q.slice(leaves[i-1].end,leaves[i].start);const found=gap.match(/(?:^| )(و|او)(?= |$)/g)||[];if(found.length!==1)return fail('حدّد علاقة الشروط بوضوح باستخدام «و» أو «أو».');operators.push(found[0].trim())}
  if(new Set(operators).size>1)return fail('السؤال يجمع «و» و«أو» ويحتمل ترتيبين. استخدم نوع ربط واحدًا، أو قسمه إلى سؤالين واضحين.');
  let remaining=q;for(const l of [...leaves].reverse())remaining=remaining.slice(0,l.start)+' '+remaining.slice(l.end);
  remaining=remaining.replace(/(?:^| )(?:و|او|اللي|الذين)(?= |$)/g,' ');
  const financial=leaves.some(l=>l.condition.metric==='loanDue'||l.condition.metric==='unpaid');
  if(leaves.some(l=>l.condition.metric==='loanDue')&&s.company.plan!=='premium')return fail('ربط الموظفين بأقساط السلف متاح في Premium فقط.');
  capability={mode:'cohort',financial,expression:{operator:operators[0]==='او'?'or':'and',conditions:leaves.map(l=>l.condition)}};base=(financial?'الرواتب ':'الحضور ')+remaining;
 }
 base=protectedQuery.restore(base).replace(/\s+/g,' ').trim();const parsed=parseConversationQuestion(base,s,now,overrides,undefined);if(!parsed.ok)return parsed;
 return finish({...parsed.plan,capability},s,now,raw);
}
function finish(plan:AskPlan,s:Snapshot,now:string,raw:string):AskParse{
 const c=plan.capability!,today=askLocalDay(now,s.company.policy.timezone);
 if(plan.comparison||plan.top||plan.group||plan.sort||plan.conditions?.length||plan.threshold)return fail('اطلب التحليل الجديد وحده مع الفترة والموظف أو الفرع. لا أجمعه مع مقارنة أو ترتيب إضافي.');
 if(c.mode==='policy'){if(plan.from<today||plan.to<today||plan.from.slice(0,7)!==today.slice(0,7))return fail('السياسة المعروضة هي المطبقة حاليًا. اطلب شرح راتب موظف أو تقرير حضور لفهم قواعد السجلات التاريخية.');plan={...plan,from:today,to:today}}
 if(c.mode==='payslip'&&plan.employee==='all')return{ok:false,message:'اختر الموظف المقصود لشرح حساب راتبه.',choices:s.employees.filter(e=>plan.branch==='all'||e.branchId===plan.branch).slice(0,30).map(e=>({label:e.name+' — '+(s.branches.find(b=>b.id===e.branchId)?.name||'')+' · '+e.title+' ['+e.id.slice(0,8)+']',employee:e.id,question:'اشرح حساب مرتب '+e.name+' من '+plan.from+' الي '+plan.to}))};
 if(c.mode==='payslip'||c.mode==='review'||c.mode==='cohort'&&c.financial){const range=monthRange(plan.from.slice(0,7));if(plan.from!==range.from||plan.to!==range.to)return fail('ربط الرواتب والسلف وشرح الحساب والمراجعة المالية متاح لشهر كامل واحد. حدّد الشهر المقصود.');}
 return{ok:true,plan:{...plan,capability:c,question:raw,notes:[...plan.notes,...(c.mode==='policy'?['شرح الإعدادات المطبقة حاليًا؛ لا يعرض رصيد إجازات تاريخيًا.']:[])]}};
}
