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
 q=q.replace(/\blate arrivals\b/g,'مين اتأخر').replace(/\blate minutes\b/g,'إجمالي دقائق التأخير').replace(/\bwho (?:was|is|came) late\b/g,'مين اتأخر').replace(/\bwho was absent\b/g,'مين غاب').replace(/\bhow many employees\b/g,'كام موظف').replace(/\bthis month\b/g,'الشهر ده').replace(/\blast month\b/g,'الشهر اللي فات').replace(/\blast week\b/g,'الأسبوع اللي فات').replace(/\bnet (?:salary|payroll)\b/g,'صافي الرواتب').replace(/\bpending leaves\b/g,'الإجازات المعلقة').replace(/\btotal late minutes\b/g,'إجمالي دقائق التأخير');
 q=q.split(' ').map(x=>roster.has(x)?x:entries.get(x)||x).join(' ');
 }
 if(/^(?:طب )?(?:و)?(?:الشهر اللي فات|الشهر ده|النهارده|امبارح)$/.test(q))return q;
 if(prior&&prior.employee!=='all'&&prior.actorId===s.me.id&&prior.tenantId===s.company.id){
 const e=s.employees.find(e=>e.id===prior.employee);
 if(e&&prior.resolvedEmployeeName&&n(e.name)===n(prior.resolvedEmployeeName)&&s.employees.filter(x=>n(x.name)===n(e.name)).length===1){
 q=q.replace(/^(?:طب |طيب )?(?:و?هو|و?هي) /,e.name+' ').replace(/^(?:طب |طيب )?(مرتب|راتب|خصومات|حوافز)(?:ه|ها) /,'$1 '+e.name+' ');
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
