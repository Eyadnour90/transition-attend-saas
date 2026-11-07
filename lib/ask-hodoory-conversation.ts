import type{Snapshot}from'./types.ts';
import{parseAskQuestion,normalizeArabic,type AskPlan,type AskParse,type AskOverrides}from'./ask-hodoory-language.ts';
import{companyReader}from'./staff-access.ts';
export function askExportCommand(raw:string):'pdf'|'xlsx'|undefined{
 const q=normalizeArabic(raw);if(/^(?:نزلهم|نزل|حمل|تحميل|صدر|تصدير)(?: لي| ليا| التقرير| النتيجه| ده| دي| النتيجه دي)* (?:pdf|بي دي اف)$/.test(q))return'pdf';if(/^(?:نزلهم|نزل|حمل|تحميل|صدر|تصدير)(?: لي| ليا| التقرير| النتيجه| ده| دي| النتيجه دي)* (?:excel|xlsx|اكسل|اكسيل)$/.test(q))return'xlsx';
}
const corrections:Record<string,string>={'التاخبر':'التاخير','التاخيير':'التاخير','اتاخرر':'اتاخر','الرواتيب':'الرواتب','المرتباث':'المرتبات','الاجزات':'الاجازات','الاذوناث':'الاذونات','الموظفيين':'الموظفين','الموظقين':'الموظفين'};
const nums:Record<string,number>={واحده:1,واحد:1,اتنين:2,اثنين:2,تلاته:3,ثلاثه:3,اربع:4,اربعه:4,خمسه:5,خمس:5,عشره:10,عشر:10,ربع:.25,نص:.5,نصف:.5,ثلاثين:30,تلاتين:30,ستين:60};
export function parseConversationQuestion(raw:string,s:Snapshot,now:string,overrides:AskOverrides={},previous?:AskPlan):AskParse{
 const fail=(message:string):AskParse=>({ok:false,message,choices:[]});
 if(!companyReader(s)||raw.length>600)return parseAskQuestion(raw,s,now,overrides);
 if(previous&&(previous.tenantId!==s.company.id||previous.actorId!==s.me.id))return fail('ابدأ محادثة جديدة بعد تغيير الحساب أو الشركة.');
 // Only explicit, curated domain typos; roster words are never corrected.
 const protectedWords=new Set([...s.employees.flatMap(e=>normalizeArabic(e.name).split(' ')),...s.branches.flatMap(b=>normalizeArabic(b.name).split(' '))]);
 let q=normalizeArabic(raw).split(' ').map(w=>protectedWords.has(w)?w:corrections[w]||w).join(' ');const corrected=q!==normalizeArabic(raw);
 q=q.replace(/تغيبوا|اتغيبوا/g,'غابوا').replace(/(اكثر من|اكتر من|اقل من|علي الاقل|بحد اقصي)\s+(ساعه|مره)(?= |$)/g,'$1 واحده $2');
 let sort:AskPlan['sort'],group:AskPlan['group'],conditions:NonNullable<AskPlan['conditions']>=[],absent=false,changed=false;
 const sortMatch=q.match(/(?:رتبهم|رتب|ترتيب)(?: حسب| علي| على)?\s*(?:ب)?(الدقائق|الدقايق|دقائق|دقايق|المرات|مرات|الاسم|الاسماء)(?:\s+(تصاعديا|تنازليا|من الاقل للاكثر|من الاكثر للاقل))?/);
 if(sortMatch){sort={field:/دق/.test(sortMatch[1])?'minutes':/مرات/.test(sortMatch[1])?'events':'name',direction:/تصاعديا|من الاقل/.test(sortMatch[2]||'')||!sortMatch[2]&&/اسم/.test(sortMatch[1])?'asc':'desc'};q=q.replace(sortMatch[0],' ');changed=true}
 const grouping=/(?:قارن بين الفروع|مقارنه بين الفروع|لكل فرع|حسب الفروع|حسب الفرع|مقسم علي الفروع)/;
 if(grouping.test(q)){group='branch';q=q.replace(grouping,' ');changed=true}
 const threshold=/(شيل اللي اقل من|استبعد اللي اقل من|اكثر من|اكتر من|اقل من|علي الاقل|بحد اقصي)\s+(\d+(?:\.\d+)?|واحده|واحد|اتنين|اثنين|تلاته|ثلاثه|اربع|اربعه|خمسه|خمس|عشره|عشر|ربع|نص|نصف|ثلاثين|تلاتين|ستين)\s*(مرات|مره|دقيقه|دقائق|دقايق|ساعه)/g;
 for(const m of q.matchAll(threshold)){
  const unit=m[3]==='مرات'||m[3]==='مره'?'events':'minutes',n=nums[m[2]]??Number(m[2]),value=n*(m[3]==='ساعه'?60:1);
  if(!Number.isFinite(value)||value<0||value>1e7||!Number.isInteger(value)||n<1&&m[3]!=='ساعه')return fail('اكتب عددًا صحيحًا من المرات أو الدقائق. نصف ساعة يساوي 30 دقيقة.');
  conditions.push({unit,value,operator:/شيل|استبعد|علي الاقل/.test(m[1])?'gte':m[1]==='اقل من'?'lt':m[1]==='بحد اقصي'?'lte':'gt'});q=q.replace(m[0],' ');changed=true;
 }
 if(conditions.length>4)return fail('استخدم حتى أربعة شروط عددية في السؤال الواحد.');
 if(/(?:و ?غابوا|و ?غاب|و ?عندهم غياب|ومسجل لهم غياب)(?: |$)/.test(q)){absent=true;q=q.replace(/(?:و ?غابوا|و ?غاب|و ?عندهم غياب|ومسجل لهم غياب)(?= |$)/,' ');changed=true}
 if(changed)q=q.replace(/(?:^| )و(?= |$)/g,' ').replace(/\s+/g,' ').trim();
 const tail=q.replace(/^(?:طيب|طب|وكمان|كمان)\s+/,'').replace(/\s+بس$/,'').trim();
 const scopeOnly=/^(?:فرع\s+.+|كل الفروع|جميع الفروع|كل الموظفين|جميع الموظفين)$/.test(tail);
 const continuation=!!previous&&(scopeOnly||changed&&!tail);
 let parsed:AskParse;
 if(continuation){
  const prior=previous!;if(prior.comparison)return fail('اكتب سؤال المقارنة كاملًا لتغيير شروطه.');
  const topic=prior.kind==='late'?'التأخير':prior.kind==='attendance'?prior.status==='absent'?'الغياب':'الحضور':prior.kind==='payroll'?'الرواتب':prior.kind==='headcount'?'عدد الموظفين':prior.kind==='leave'?'الإجازات':prior.kind==='permissions'?'الأذونات':prior.kind==='loans'?'السلف':'تقرير موظف شامل';
  const base=topic+(prior.kind==='headcount'?'':' من '+prior.from+' إلى '+prior.to)+(scopeOnly?' '+tail:'');
  parsed=parseAskQuestion(base,s,now,overrides);
  if(parsed.ok){const p=parsed.plan;parsed={ok:true,plan:{...prior,...p,metric:prior.metric,payComponent:prior.payComponent,requestType:prior.requestType,leaveType:prior.leaveType,status:prior.status,activity:prior.activity,branch:scopeOnly&&!/كل الموظفين|جميع الموظفين/.test(tail)?p.branch:prior.branch,employee:/كل الموظفين|جميع الموظفين/.test(tail)?'all':prior.employee,resolvedBranchName:scopeOnly&&!/كل الموظفين|جميع الموظفين/.test(tail)?p.resolvedBranchName:prior.resolvedBranchName,resolvedEmployeeName:/كل الموظفين|جميع الموظفين/.test(tail)?undefined:prior.resolvedEmployeeName,sort:prior.sort,group:prior.group,conditions:prior.conditions,requiresAbsence:prior.requiresAbsence,top:prior.top,notes:[...prior.notes,'استخدمت موضوع وفترة السؤال السابق مع التعديل المطلوب.']}}}
 }else parsed=parseAskQuestion(q,s,now,overrides,previous);
 if(!parsed.ok)return parsed;
 const p=parsed.plan;
 if(previous&&!continuation&&/^(?:و)?(?:الشهر اللي فات|الشهر الماضي|الشهر السابق|الشهر ده|هذا الشهر|امبارح|امس|النهارده|اليوم)$/.test(tail)&&p.kind===previous.kind){p.conditions=previous.conditions;p.sort=previous.sort;p.group=previous.group;p.requiresAbsence=previous.requiresAbsence;p.top=previous.top;}
 if((conditions.length||absent||sort||group)&&!['late','attendance'].includes(p.kind))return fail('شروط الدقائق والمرات وتجميع الفروع متاحة للحضور والتأخير. اطلب تقرير الرواتب منفردًا.');
 if((group||p.group)&&p.top)return fail('اطلب تجميع الفروع دون تحديد أعلى عدد من الموظفين، حتى تشمل المقارنة كل المطابقين.');
 if((conditions.length||absent||sort||group)&&p.comparison)return fail('اطلب المقارنة الشهرية وحدها، أو تقرير التأخير بشروطه وتجميعه.');
 if(conditions.length&&p.kind!=='late')return fail('شروط المرات والدقائق تطبق على التأخير. اكتب مثلًا: مين اتأخر أكتر من 3 مرات؟');
 if(absent&&p.kind!=='late')return fail('لجمع التأخير والغياب اكتب: مين اتأخر وغاب الشهر ده؟');
 if(sort&&sort.field!=='name'&&p.kind!=='late')return fail('ترتيب الدقائق ومرات التأخير يحتاج تقرير التأخير.');
 return{ok:true,plan:{...p,question:raw,sort:sort||p.sort,group:group||p.group,conditions:conditions.length?[...(continuation?p.conditions||[]:[]),...conditions]:p.conditions,requiresAbsence:absent||p.requiresAbsence,notes:[...p.notes,...(corrected?['فهمت الصياغة بعد تصحيح خطأ إملائي شائع في كلمات التقارير.']:[])]}};
}
