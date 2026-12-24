// «اسأل حضوري»: الفهم بالمعنى (المرحلة 4).
// موديل صغير بيشتغل في المتصفح من غير أي خدمة برّه: بيقارن معنى السؤال بآلاف الأسئلة المتسجلة
// (بنك الأسئلة + صيغ المحرّك)، ويختار أقرب «نية». لو متأكد جدًا بيجاوب ويقول «أقرب معنى لسؤالك»،
// ولو مش متأكد بيعرض «تقصد كذا ولا كذا؟» في زراير. الفترة والأسماء بتتاخد من السؤال نفسه.
import type {Snapshot} from './types.ts';
import {normalizeArabic as n} from './ask-hodoory-language.ts';
import {meaningText,guarded,tagList} from './ask-egyptian.ts';
import {EXAMPLES} from './ask-meaning-data.ts';

// كل نية: سؤال معتمد بيتجاوب (من غير فترة ولا اسم) + اسمها اللي بيظهر في الزرار
export const INTENTS:Record<string,{q:string;label:string;needsName?:boolean}>={
 'late/employees':{q:'مين اتأخر',label:'مين اتأخر'},
 'late/employees+top':{q:'مين أكتر واحد اتأخر',label:'أكتر واحد اتأخر'},
 'late/minutes':{q:'إجمالي دقائق التأخير',label:'دقايق التأخير'},
 'late/events':{q:'عدد مرات التأخير',label:'عدد مرات التأخير'},
 'attendance/employees:present':{q:'مين حضر',label:'مين حضر'},
 'attendance/employees:absent':{q:'مين غاب',label:'مين غاب'},
 'attendance/events:absent':{q:'عدد أيام الغياب',label:'عدد أيام الغياب'},
 'attendance/events:present':{q:'عدد ايام الحضور',label:'عدد أيام الحضور'},
 'attendance/employees:open':{q:'انصراف ناقص',label:'اللي مسجلوش انصراف'},
 'payroll/net':{q:'صافي الرواتب',label:'صافي المرتبات (هتدفع كام)'},
 'payroll/net:unpaid':{q:'الرواتب غير المصروفة',label:'المرتبات اللي لسه متصرفتش'},
 'payroll/net:paid':{q:'الرواتب المصروفة',label:'المرتبات اللي اتصرفت'},
 'payroll/net+rank':{q:'مين اعلى مرتب',label:'أعلى مرتب'},
 'payroll/net+avg':{q:'متوسط المرتبات',label:'متوسط المرتبات'},
 'payroll/deduction':{q:'إجمالي الخصومات',label:'إجمالي الخصومات'},
 'payroll/deduction+rank':{q:'مين اكتر واحد اتخصم منه',label:'أكتر واحد اتخصم منه'},
 'payroll/deduction+filter':{q:'مين اتخصم منه',label:'مين اتخصم منه'},
 'payroll/deduction+avg':{q:'متوسط الخصومات',label:'متوسط الخصومات'},
 'payroll/bonus':{q:'إجمالي البونص',label:'إجمالي البونص والحوافز'},
 'payroll/bonus+filter':{q:'مين خد بونص',label:'مين خد بونص'},
 'payroll/bonus+rank':{q:'مين اكتر واحد خد بونص',label:'أكتر واحد خد بونص'},
 'payroll/overtime':{q:'إجمالي الأوفر تايم',label:'إجمالي الأوفر تايم'},
 'payroll/overtime+filter':{q:'مين عمل اوفر تايم',label:'مين عمل أوفر تايم'},
 'payroll/overtime+rank':{q:'مين اكتر واحد عمل اوفر تايم',label:'أكتر واحد عمل أوفر تايم'},
 'payroll/base':{q:'الرواتب الأساسي',label:'المرتبات الأساسية'},
 'loans/due':{q:'أقساط السلف',label:'أقساط السلف'},
 'loans/outstanding':{q:'السلف المتبقية',label:'السلف اللي لسه عليها فلوس'},
 'loans/requests':{q:'عدد السلف المعلقة',label:'طلبات السلف المستنية'},
 'loans/paid':{q:'المسدد من أقساط السلف',label:'المسدد من السلف'},
 'leave/balance':{q:'رصيد الإجازات',label:'رصيد الإجازات'},
 'leave/balance+filter':{q:'مين خلص رصيد اجازاته',label:'اللي خلّصوا رصيد إجازاتهم'},
 'leave/balance+rank':{q:'مين اكتر واحد رصيده كبير',label:'أكتر رصيد إجازات'},
 'leave/requests:approved':{q:'اعرض الإجازات المعتمدة',label:'الإجازات المعتمدة'},
 'leave/requests:pending':{q:'اعرض الإجازات المعلقة',label:'الإجازات المستنية موافقة'},
 'leave/requests:rejected':{q:'اعرض الإجازات المرفوضة',label:'الإجازات المرفوضة'},
 'leave/requests:all':{q:'اعرض الإجازات',label:'طلبات الإجازة'},
 'leave/requestDays':{q:'عدد ايام الاجازات',label:'عدد أيام الإجازات'},
 'permissions/requests:all':{q:'اعرض الأذونات',label:'الأذونات'},
 'permissions/requests:pending':{q:'اعرض الأذونات المعلقة',label:'الأذونات المستنية موافقة'},
 'permissions/balance':{q:'رصيد الأذونات',label:'رصيد الأذونات'},
 'headcount/employees':{q:'عدد الموظفين',label:'عدد الموظفين'},
 'executive/report':{q:'ملخص إداري',label:'ملخص الشركة'},
 'route:brief':{q:'ملخص اليوم',label:'أهم حاجات النهارده'},
 'topic:forecast':{q:'التوقعات المالية',label:'توقع المرتبات الجاية'},
 'topic:branch':{q:'عندنا كام فرع',label:'فروع الشركة'},
 'topic:export':{q:'ازاي انزل التقرير',label:'إزاي تنزّل التقرير'},
 'topic:register':{q:'ازاي اسجل حضور',label:'إزاي الموظف يسجّل حضوره'},
 'topic:request':{q:'ازاي اطلب اجازة',label:'إزاي تطلب إجازة'},
 'topic:help':{q:'تقدر تعمل ايه',label:'«اسأل حضوري» بيعمل إيه'},
 'x:noPunch':{q:'مين لسه مبصمش',label:'مين لسه ماسجلش حضور'},
 'x:early':{q:'مين مشي بدري',label:'مين مشي قبل ميعاده'},
 'x:rate':{q:'نسبة الحضور',label:'نسبة الحضور'},
 'x:perfect':{q:'مين ماغابش ولا اتأخر',label:'مين ماغابش ولا اتأخر'},
 'x:discipline:best':{q:'مين اكتر واحد ملتزم',label:'أكتر الموظفين التزامًا'},
 'x:discipline:worst':{q:'مين اقل واحد ملتزم',label:'أقل الموظفين التزامًا'},
 'x:upcoming':{q:'مين اجازة بكرة',label:'الإجازات الجاية'},
 'x:pending':{q:'الطلبات المعلقة',label:'الطلبات المستنية موافقتك'},
 'x:attSummary':{q:'الغياب والتأخير',label:'الحضور والتأخير والغياب لكل موظف'},
 'x:teamSummary':{q:'تقرير شامل لكل الموظفين',label:'تقرير شامل لكل الموظفين'},
 'x:why:payroll':{q:'ليه المرتبات اتغيرت الشهر ده',label:'ليه المرتبات اتغيّرت'},
 'x:why:deduction':{q:'ليه الخصومات زادت',label:'ليه الخصومات اتغيّرت'},
 'x:why:late':{q:'ليه التأخير زاد',label:'ليه التأخير اتغيّر'},
 'x:why:absence':{q:'ليه الغياب زاد',label:'ليه الغياب اتغيّر'},
 'x:forecast:payroll':{q:'هندفع كام اخر الشهر لو فضلنا كده',label:'المرتبات آخر الشهر (توقع)'},
 'x:forecast:late':{q:'التأخير هيوصل لكام اخر الشهر',label:'التأخير آخر الشهر (توقع)'},
 'x:forecast:leave':{q:'مين رصيد اجازاته هيخلص قريب',label:'مين رصيد إجازاته قرّب يخلص'},
 'x:forecast:pattern':{q:'انهي يوم الناس بتتأخر فيه اكتر',label:'التأخير حسب أيام الأسبوع'},
 'x:forecast:tomorrow':{q:'مين متوقع يتاخر بكره',label:'مين متوقع يتأخر بكرة'},
 'x:advice:late':{q:'اعمل ايه مع اللي بيتأخر',label:'أتعامل إزاي مع التأخير'},
 'x:advice:absence':{q:'اتعامل ازاي مع الغياب',label:'أتعامل إزاي مع الغياب'},
 'x:law':{q:'قانون العمل بيقول ايه',label:'سؤال قانوني'},
 'x:times':{q:'حضر امتى',label:'مواعيد الحضور والانصراف',needsName:true},
 'x:profiles:hire':{q:'مين اخر موظف اتعين',label:'آخر اللي اتعينوا'},
 'x:profiles:birthday':{q:'اعياد الميلاد',label:'أعياد الميلاد'},
 'x:profiles:contract':{q:'مين عقده هيخلص قريب',label:'العقود اللي قربت تخلص'},
 'x:profiles:insurance':{q:'التأمينات الاجتماعية',label:'التأمينات'},
 'x:profiles:probation':{q:'مين في فترة الاختبار',label:'فترة الاختبار'},
};

// ───────────── الخصائص: جذر الكلمة + حروفها (عشان الكلمة الجديدة أو المكتوبة غلط تقرّب) ─────────────
const STOP=new Set(['يا','لو','سمحت','من','فضلك','بقي','بقى','كده','كدا','يعني','طيب','طب','بس','هو','هي','انا','احنا','ده','دي','دا','في','على','علي','عن','ال','و','ف','ب','ل','اللي','الي','ما','هل','عايز','عاوز','عايزه','محتاج','ممكن','قولي','وريني','اعرف','شوفلي','بالظبط','اوي','خالص','حضوري','باشا']);
const PRE=['وال','بال','لل','فال','ال','و','ف','ب','ل','هيت','بيت','هت','هن','هي','بت','بن','بي','ه','م','ما'];
const SUF=['تهاش','وهاش','هاش','تهم','تها','ته','لهم','لها','وش','ني','لي','له','ها','هم','نا','ات','ين','ون','وا','ه','و','ش','ي','ت'];
function stem(w:string){let x=w;for(const p of PRE)if(x.startsWith(p)&&x.length-p.length>=3){x=x.slice(p.length);break}for(const s of SUF)if(x.endsWith(s)&&x.length-s.length>=3){x=x.slice(0,-s.length);break}return x}
export function features(text:string){
 const f=new Map<string,number>();const add=(k:string,w:number)=>f.set(k,(f.get(k)||0)+w);
 const pm=text.match(/ ?\[p:(\w+)\]$/);if(pm){add('p:'+pm[1],2.5);text=text.slice(0,pm.index)}
 const words=n(text).split(' ').filter(w=>w&&!STOP.has(w));
 for(const w of words){const st=stem(w);add('w:'+st,2);const g='^'+st+'$';for(let i=0;i<g.length-2;i++)add('g:'+g.slice(i,i+3),.6)}
 for(let i=0;i<words.length-1;i++)add('b:'+stem(words[i])+'_'+stem(words[i+1]),1);
 const tags=tagList(n(text));for(const t of tags)add('c:'+t,3);
 for(let i=0;i<tags.length;i++)for(let j=i+1;j<tags.length;j++)add('cc:'+[tags[i],tags[j]].sort().join('+'),1.5);
 return f;
}
export type Model={idf:Map<string,number>;docs:{k:string;v:Map<string,number>;norm:number}[]};
export function buildModel(examples:readonly (readonly [string,string])[]):Model{
 const df=new Map<string,number>(),raw=examples.map(([k,t])=>({k,f:features(t)}));
 for(const d of raw)for(const key of d.f.keys())df.set(key,(df.get(key)||0)+1);
 const N=raw.length,idf=new Map<string,number>();for(const [k,c] of df)idf.set(k,Math.log(1+N/c));
 const docs=raw.map(d=>{const v=new Map<string,number>();let s2=0;for(const [k,c] of d.f){const w=c*(idf.get(k)||0);v.set(k,w);s2+=w*w}return {k:d.k,v,norm:Math.sqrt(s2)||1}});
 return {idf,docs};
}
export type Guess={key:string;score:number};
export function rank(model:Model,text:string):Guess[]{
 const f=features(text),q=new Map<string,number>();let s2=0;
 for(const [k,c] of f){const idf=model.idf.get(k);if(!idf)continue;const w=c*idf;q.set(k,w);s2+=w*w}
 const qn=Math.sqrt(s2);if(!qn)return [];
 const best=new Map<string,number[]>();
 for(const d of model.docs){let dot=0;for(const [k,w] of q){const x=d.v.get(k);if(x)dot+=w*x}if(!dot)continue;const sim=dot/(qn*d.norm);const arr=best.get(d.k)||[];arr.push(sim);best.set(d.k,arr)}
 // درجة النية = أعلى تشابه + شوية من التاني والتالت (عشان النية اللي ليها أمثلة كتير قريبة تكسب)
 return [...best].map(([key,a])=>{a.sort((x,y)=>y-x);return {key,score:a[0]*.8+(a[1]||0)*.12+(a[2]||0)*.08}}).sort((x,y)=>y.score-x.score);
}

let cached:Model|undefined;
const model=()=>cached||(cached=buildModel(EXAMPLES));
export const HIGH=.62,MARGIN=.14,LOW=.3;
export type Meaning={auto?:{question:string;label:string};choices:{label:string;question:string}[];top?:Guess};
// السؤال المعتمد + الفترة + الاسم أو الفرع من السؤال الأصلي
export function meaning(raw:string,s:Snapshot,now?:string,m:Model=model()):Meaning{
 const mt=meaningText(raw,s,now);if(!mt||!mt.text||mt.names>1)return {choices:[]};
 const guesses=rank(m,mt.text+' [p:'+mt.pk+']').filter(g=>INTENTS[g.key]&&(!INTENTS[g.key].needsName||mt.scope));
 const build=(g:Guess)=>{const it=INTENTS[g.key];const question=[it.q,mt.period,mt.scope].filter(Boolean).join(' ');return {question,label:it.label+(mt.period?' — '+mt.period:'')+(mt.scope?' — '+mt.scope:'')}};
 const top=guesses[0];if(!top||top.score<LOW)return {choices:[],top};
 const second=guesses[1]?.score||0;
 const choices=guesses.filter(g=>g.score>=Math.max(LOW,top.score-.25)).slice(0,3).map(build);
 const why=/(?:^| )(?:ليه|ليش|لماذا|السبب|بسبب|عشان ايه|قارن|مقارنه|الفرق|زاد|زادت|قل|قلت|نقص|نقصت)(?= |$)/.test(' '+n(raw)+' ');
 if(top.score>=HIGH&&top.score-second>=MARGIN&&!why&&!guarded(raw,s))return {auto:build(top),choices,top};
 return {choices,top};
}
