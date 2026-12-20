import {normalizeArabic as n,type AskPlan} from './ask-hodoory-language.ts';
import type {Snapshot} from './types.ts';
import {simplify} from './ask-fluent.ts';
export const presets=['مين اتأخر الشهر ده','مين حضر النهارده','مين غاب امبارح','انصراف ناقص النهارده','إجمالي دقائق التأخير الشهر ده','اعرض الإجازات المعلقة الشهر ده','اعرض الأذونات المعلقة الشهر ده','صافي الرواتب الشهر ده','إجمالي الخصومات الشهر ده','ملخص إداري الشهر ده'];
const words:Record<string,string>={
 meen:'مين',min:'مين',men:'مين',who:'مين',whoever:'مين',et2akhar:'اتأخر',et2a5ar:'اتأخر',et25r:'اتأخر',et2a5r:'اتأخر',late:'اتأخر',ghab:'غاب',ghaboo:'غاب',absent:'غاب',attended:'حضر','7adar':'حضر','7dr':'حضر','7adr':'حضر',kam:'كام',employee:'موظف',employees:'الموظفين',today:'النهارده',elnharda:'النهارده',elnaharda:'النهارده',embare7:'امبارح',embareh:'امبارح',yesterday:'امبارح',elshahr:'الشهر',elshahrda:'الشهر ده',da:'ده',elly:'اللي',fat:'فات',payroll:'الرواتب',salary:'مرتب',egazat:'الإجازات',leaves:'الإجازات',pending:'المعلقة',approved:'المعتمدة',deductions:'الخصومات',bonus:'البونص',overtime:'أوفر تايم',attendance:'الحضور',team:'الفريق',branch:'فرع',minutes:'دقائق',report:'تقرير',hr:'hr',
 'ميناتاخر':'مين اتأخر','مينحضر':'مين حضر','مينغاب':'مين غاب','الشهرالليفات':'الشهر اللي فات','النهردة':'النهارده','النهرده':'النهارده','النهاردهه':'النهارده','النهرضه':'النهارده','الامبارح':'امبارح','اليومين':'اليومين','الاجزات':'الإجازات','الاجازت':'الإجازات','المرتباب':'المرتبات','المتأخرين':'المتأخرين','المرتباتالشهر':'المرتبات الشهر','اتاخروا':'اتأخروا','اتاخرر':'اتأخر','اتخر':'اتأخر','امبارج':'امبارح','الموظفيين':'الموظفين','الاذنات':'الأذونات','النهارده؟':'النهارده','مينحضرالنهارده':'مين حضر النهارده','ميناتاخرالنهارده':'مين اتأخر النهارده','مينغابامبارح':'مين غاب امبارح','ميناتاخرامبارح':'مين اتأخر امبارح','ميناتاخرالشهرده':'مين اتأخر الشهر ده','الشهرده':'الشهر ده','انهاردا':'النهارده','النهاردا':'النهارده','انهارده':'النهارده','ميناللي':'مين اللي','دلوقتى':'دلوقتي'
};
const entries=new Map(Object.entries(words).map(([k,v])=>[n(k),v]));
export const frames=['','من فضلك','يا حضوري','عندي اجتماع ومحتاج اعرف','قبل ما اقفل التقرير قولي','عايز اراجع الارقام فمحتاج اعرف','وانا بحضر لاجتماع الاداره محتاج اعرف','انا مش فاكر الارقام ممكن تفكرني','لو مش هعطلك عاوز اعرف','من واقع السجلات عندنا','بناء علي بيانات الشركه','محتاج مساعدتك في حاجه','خلينا نراجع مع بعض','لو رجعت لبيانات الموظفين هتلاقي','خليني اسالك سؤال سريع','المدير طلب مني اراجع','ممكن تطلع لي من السيستم','عايز اجابه واضحه عن','ياريت لو تقدر تفيدني','محتاج اتاكد قبل ما ابعت التقرير'].map(n);
export const trails=['','لو سمحت','بالتفصيل','من فضلك','عشان عندي ميتنج','عشان اقدر اراجعهم','عشان اجهز تقرير الاداره','عشان ابعت الارقام للمدير','عشان نراجعها مع بعض','عشان محتاج الارقام في الاجتماع','من واقع البيانات المسجله','حسب السجلات المتاحه','لو مش هتعبك معايا','ولو في تفاصيل وريني','عشان اتاكد من الرقم','علشان اقارنها بعدين','بشكل واضح','مع التفاصيل لو متاحه','عشان كنت عايز اتاكد','مع توضيح مصدر الارقام'].map(n);
export function unframe(q:string){
 const pre=frames.find(x=>x&&q.startsWith(x+' '));
 if(pre)q=q.slice(pre.length+1);
 const post=trails.find(x=>x&&q.endsWith(' '+x));
 return post?q.slice(0,-post.length-1):q
}
export function colloquial(input:string,s:Snapshot,prior?:AskPlan){
 const roster=new Set([...s.employees,...s.branches].flatMap(e=>n(e.name).split(' ')));
 let q=unframe(n(input)).replace(/^(?:عايزك بس تقولي|هو انا لو عايز اعرف|كنت بس عاوز اعرف|ممكن بس اعرف|طب قولي كده|ياريت تقول لي) /,'');
 if(!/[<>_{}]|https?:/.test(q)){
 q=expand(q,roster).replace(/\blate arrivals\b/g,'مين اتأخر').replace(/\blate minutes\b/g,'إجمالي دقائق التأخير').replace(/\bwho (?:was|is|came) late\b/g,'مين اتأخر').replace(/\bwho was absent\b/g,'مين غاب').replace(/\bhow many employees\b/g,'كام موظف').replace(/\bthis month\b/g,'الشهر ده').replace(/\blast month\b/g,'الشهر اللي فات').replace(/\blast week\b/g,'الأسبوع اللي فات').replace(/\bnet (?:salary|payroll)\b/g,'صافي الرواتب').replace(/\bpending leaves\b/g,'الإجازات المعلقة').replace(/\btotal late minutes\b/g,'إجمالي دقائق التأخير');
 q=q.split(' ').map(x=>roster.has(x)?x:entries.get(x)||x).join(' ');
 }
 if(/^(?:طب )?(?:و)?(?:الشهر اللي فات|الشهر ده|النهارده|امبارح)$/.test(q))return q;
 if(prior&&prior.employee!=='all'&&prior.actorId===s.me.id&&prior.tenantId===s.company.id){
 const e=s.employees.find(e=>e.id===prior.employee);
 if(e&&prior.resolvedEmployeeName&&n(e.name)===n(prior.resolvedEmployeeName)&&s.employees.filter(x=>n(x.name)===n(e.name)).length===1){
 q=q.replace(/^(?:طب |طيب )?(?:و?هو|و?هي) /,e.name+' ').replace(/^(?:طب |طيب )?(مرتب|راتب|خصومات|حوافز|غياب|حضور|اجازات|تاخير)(?:ه|ها)(?= |$)/,'$1 '+e.name);
 }}
 return n(q).replace(/(^| )(?:بيتاخروا|بيتاخرو|بيتأخروا|بيتاخرون|بيوصلوا متاخر|بييجوا متاخر|بيجوا متاخر)(?= |$)/g,'$1اتاخروا').replace(/^(?:هو )?انا حاسس ان الدنيا الشهر ده مش مظبوطه خالص شوفلي كده /,'').replace(/^ايه عدد اللي اتاخروا/,'كام موظف اتأخر').replace(/^مين اللي كان عنده تاخير/,'مين اتأخر')
}
export function splitQuestions(raw:string){
 const parts=raw.split(/[؟?؛;\n]+|(?:،|,)\s*وكمان\s+|\s+وكمان\s+(?=مين|كام|كم|اعرض|قارن)/).map(x=>x.trim()).filter(Boolean);
 return parts.length>1&&parts.every(x=>/حضر|غاب|تاخ|تأخ|خصم|خصوم|مرتب|رواتب|إجاز|اجاز|أذون|اذون|انصراف|حضور|غياب|موظف|سلف|غياب|رصيد|موظف|راتب|بصم/.test(x))?parts:[raw]
}
export function category(q:string){
 const t=simplify(q);
 return /مرتب|رواتب|قيمه|راتب|تكلف|اجر|خصم|خصوم|مكاف|بونص|حوافز|قبض|مالي|اوفرتايم|اضافي|محاكا|محاكاه|زياده/.test(t)?'financial':/سلف|قروض|اقساط/.test(t)?'loans':/غياب|حضر|تاخ|بصم|غاب/.test(t)?'attendance':/اجاز|اذن|اذون/.test(t)?'leave':/قارن|مقارنه/.test(t)?'compare':/سياسه|لايحه/.test(t)?'policy':/عقد|عقود|توظيف|موظف/.test(t)?'people':'other'
}
// Suggest a clarification only: never execute a fuzzy match or resolve a person by similarity.
export function hints(raw:string,premium:boolean){
 const terms=n(raw).split(' ').filter(x=>x.length>2);
 const library=['مين اتأخر النهارده','إجمالي دقائق التأخير الشهر ده','مين غاب امبارح','عدد الموظفين النشطين','مين حضر النهارده','إجمالي الخصومات الشهر ده','صافي الرواتب الشهر ده','تقرير الحضور','الاجازات المعلقة','رصيد الإجازات السنوية','الأذونات المعلقة','انصراف ناقص النهارده','التأخير حسب الفروع الشهر ده',...(premium?['أقساط السلف الشهر ده']:[])];
 const grams=(w:string)=>new Set(Array.from(w.slice(1),(_,i)=>w.slice(i,i+2)));
 const match=(x:string,y:string)=>{const a=grams(x),b=grams(y);return 2*[...a].filter(k=>b.has(k)).length/Math.max(1,a.size+b.size)};
 return library.map(question=>({question,label:question,score:Math.max(0,...n(question).split(' ').filter(w=>w.length>3&&!['الشهر','النهارده','امبارح'].includes(w)).flatMap(w=>terms.map(x=>match(x,w))))})).filter(x=>x.score>=.55).sort((a,b)=>b.score-a.score).slice(0,3);
}

// Token segmentation only succeeds when the entire sequence has a known reading.
const vocabulary=n('مين اللي اتأخر اتأخروا متأخرين حضر غاب النهارده امبارح الشهر ده فات الاسبوع الماضي الحالي عدد كام موظف الموظفين اجمالي دقائق التأخير الخصومات الرواتب المرتبات الحضور الغياب الانصراف ناقص الاجازات الاذونات المعلقة المعتمدة صافي تقرير فرع').split(' ');
const dict=new Set([...vocabulary,...entries.keys()]);
function segment(token:string){
 if(token.length<6||token.length>64||dict.has(token))return token;
 const paths:string[][]=Array.from({length:token.length+1},()=>[]);
 paths[0]=[''];
 for(let i=0;i<token.length;i++)for(let j=i+2;j<=token.length;j++){
 const piece=token.slice(i,j);
 if(dict.has(piece))for(const start of paths[i])if(paths[j].length<2)paths[j].push((start+' '+piece).trim())
 }
 return paths[token.length].length===1?paths[token.length][0]:token
}
const dialects:Record<string,string>={
 'مينو':'مين','مينهو':'مين','مينهم':'مين','النهاردي':'النهارده','النهاردهو':'النهارده','البارح':'امبارح','مبارح':'امبارح','امبارحه':'امبارح','النهار':'النهار','انهاردي':'النهارده',
 whoos:'مين',meenhom:'مين',myn:'مين',eta5ar:'اتاخر',et2akhr:'اتاخر',et25ar:'اتاخر',et2a5aro:'اتاخروا',ghabo:'غاب','7adaroo':'حضر','7adaro':'حضر',elnharda:'النهارده',enaharda:'النهارده',elnhardah:'النهارده',embareh:'امبارح',embari7:'امبارح',mbare7:'امبارح',elshahr:'الشهر',elly:'اللي',ellyfat:'اللي فات',elfat:'اللي فات',ta2keer:'التاخير',ta25eer:'التاخير',khosomat:'الخصومات',moratabat:'المرتبات',safy:'صافي',egazat:'الاجازات',ezonat:'الاذونات',ot:'اوفرتايم',mins:'دقائق',absences:'الغياب',tardy:'اتاخر',salaries:'الرواتب',tardiness:'التاخير',vacations:'الاجازات',yday:'امبارح',tdy:'النهارده'
};
function expand(q:string,roster:Set<string>){
 for(let i=0;i<6;i++)q=unframe(q).replace(/^(?:please|can you|could you|tell me|show me|give me|list|law sama7t|3ayez a3raf|3ayz a3rf|2olly|wareeny|بص يا سيدي|بص يا معلم|بعد اذنك|لو تكرمت|عاوزين نعرف|عايزين نعرف|قول لي كده|عاوز اعرف|عايز اعرف|ياريت توريني|انا داخل اجتماع وعايز اعرف|معلش يا حضوري) /,'');
 return q.replace(/^(?:who (?:has |have )?(?:arrived|clocked in|checked in) late|which employees (?:were|are) late|who (?:were|are) late) /,'مين اتاخر ').replace(/^who (?:were|are|is) absent /,'مين غاب ').replace(/^who (?:checked in|clocked in|was present|is present) /,'مين حضر ').replace(/\b(?:total deductions|total salary deductions)\b/g,'اجمالي الخصومات').replace(/\bpending leave requests\b/g,'الاجازات المعلقه').replace(/\b(?:previous month)\b/g,'الشهر اللي فات').replace(/\b(?:current month)\b/g,'الشهر ده').replace(/^(?:مين اللي جه متاخر|مين جا متاخر|مين وصل بعد المعاد|مين جه بعد الميعاد|مين اللي اتعوق عن معاده) /,'مين اتاخر ').split(' ').map(t=>roster.has(t)?t:Object.hasOwn(dialects,t)?dialects[t]:segment(t)).join(' ')
}
export function repair(raw:string,s:Snapshot){
 const protectedWords=new Set([...s.employees,...s.branches].flatMap(e=>n(e.name).split(' ')));
 const one=(x:string,y:string)=>Math.abs(x.length-y.length)<=1&&Array.from(x+" ",(_,i)=>x.slice(0,i)+x.slice(i+Number(x.length>=y.length))===y.slice(0,i)+y.slice(i+Number(y.length>=x.length))).some(Boolean);
 const q=n(raw);
 if(/(?:^| )(?:ما|مش|لا|غير|بدون|الا|عدا|من غير|استبعد)(?: |$)/.test(q))return;
 const fixed=q.split(' ').map(t=>{
 if(t.length<4||dict.has(t)||protectedWords.has(t)||!/^[ء-ي]+$/.test(t))return t;
 const hits=vocabulary.filter(w=>w.length>=5&&one(t,w));
 return hits.length===1?hits[0]:t
 }).join(' ');
 return fixed===q?undefined:{question:fixed,label:'تقصد «'+fixed+'»؟'}
}
