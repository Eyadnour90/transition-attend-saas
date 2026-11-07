import type{Snapshot}from'./types.ts';
import{normalizeArabic}from'./ask-hodoory-language.ts';
// Shared HR meanings, not customer-specific nicknames. Never rewrite roster names.
export const hrVocabulary=[
 ['الحوافز','البونص'],['حوافز','البونص'],['المكافآت','البونص'],['مكافآت','البونص'],['مكافأة','بونص'],
 ['الاستقطاعات','الخصومات'],['استقطاعات','الخصومات'],['استقطاعات المرتب','خصومات المرتب'],
 ['العمل الإضافي','الأوفر تايم'],['عمل إضافي','أوفر تايم'],
 ['التأخر عن العمل','التأخير'],['التأخر','التأخير'],['المتأخرون','المتأخرين'],['وصل متأخر','اتأخر'],['وصلوا متأخر','اتأخروا'],
 ['الدوام','الحضور'],['تسجيل الدخول والخروج','الحضور والانصراف'],['سجلات البصمة','الحضور والانصراف'],
 ['الإجازات المقبولة','الإجازات المعتمدة'],['إجازة مقبولة','إجازة معتمدة'],
 ['طلبات الاستئذان','الأذونات'],['الاستئذانات','الأذونات'],['الاستئذان','الأذونات'],
 ['كشف المرتبات','الرواتب'],['كشف الرواتب','الرواتب'],['الأجور','الرواتب'],['الأجر الأساسي','المرتب الأساسي'],
 ['القوى العاملة','الموظفين'],['العاملون','الموظفين'],['الشهر اللي احنا فيه','الشهر ده'],['الشهر قبل اللي فات','الشهر اللي قبله'],
]as const;
export function normalizeHrVocabulary(raw:string,s:Snapshot){
 let text=' '+normalizeArabic(raw)+' ';if(/__hr_entity_\d+__/.test(text))return normalizeArabic(raw);const names=[...s.employees.map(e=>e.name),...s.branches.map(b=>b.name)].map(normalizeArabic);const protectedNames=[...new Set([...names,...names.flatMap(n=>n.split(' ').filter(w=>w.length>1))])].sort((a,b)=>b.length-a.length);
 const stash:string[]=[];for(const name of protectedNames){if(!name)continue;const needle=' '+name+' ';while(text.includes(needle)){const key=' __hr_entity_'+stash.length+'__ ';stash.push(name);text=text.replace(needle,key)}}
 for(const[from,to]of [...hrVocabulary].sort((a,b)=>b[0].length-a[0].length)){const needle=' '+normalizeArabic(from)+' ';text=text.split(needle).join(' '+normalizeArabic(to)+' ')}
 text=text.replace(/(^| )والانصراف(?= |$)/g,'$1و الانصراف');
 return text.replace(/__hr_entity_(\d+)__/g,(_,n)=>stash[Number(n)]).replace(/\s+/g,' ').trim();
}
export type AskExample={category:string;question:string;premium?:boolean};
export const askExamples:AskExample[]=[
 ...['التأخير بيتحسب إزاي؟','اشرح سياسة الشركة','امتى بيتخصم يوم؟','سياسة الإجازات ايه؟','اشرح حساب مرتب الموظف'].map(question=>({category:'السياسة وشرح الحساب',question})),
 ...['مين اتأخر أكتر من 3 مرات أو غاب يومين الشهر ده؟','المتأخرين اللي مالهمش إذن معتمد الشهر ده','مين عنده غياب مسجل ومرتبه لسه متصرفش الشهر ده؟','راجع البيانات الشهر ده'].map(question=>({category:'الربط والمراجعة',question})),
 {category:'الربط والمراجعة',question:'مين اتأخر الشهر ده وعنده قسط سلفة؟',premium:true},
 ...['كم موظفًا حضر هذا الشهر؟','مين غاب امبارح؟','اعرض الحضور والانصراف اليوم','انصراف ناقص الشهر ده'].map(question=>({category:'الحضور',question})),
 ...['كم موظفًا تأخر هذا الشهر؟','مين أكتر واحد اتأخر الشهر ده؟','إجمالي دقائق التأخير هذا الشهر','مين اتأخر أكتر من 3 مرات وأكتر من ساعة الشهر ده؟','مين اتأخر وغاب الشهر ده؟','التأخير حسب الفروع الشهر ده'].map(question=>({category:'التأخير',question})),
 ...['إحنا هندفع كام مرتبات الشهر ده؟','إجمالي الخصومات هذا الشهر','الحوافز كام الشهر ده؟','العمل الإضافي كام الشهر ده؟','اعرض الرواتب غير المصروفة هذا الشهر','كام موظف خد بونص الشهر ده؟','اشرح فرق الرواتب هذا الشهر','ليه الرواتب زادت الشهر ده؟'].map(question=>({category:'الرواتب',question})),
 ...['اعرض الإجازات المعتمدة هذا الشهر','اعرض الإجازات المعلقة هذا الشهر','رصيد الإجازات السنوية','كام موظف عنده إجازات هذا الشهر؟'].map(question=>({category:'الإجازات',question})),
 ...['اعرض الأذونات المعلقة هذا الشهر','اعرض أذونات الحضور المعتمدة هذا الشهر','رصيد الأذونات','كام موظف عنده أذونات هذا الشهر؟'].map(question=>({category:'الأذونات',question})),
 ...['كم عدد الموظفين النشطين؟','كم عدد الموظفين غير النشطين؟','قارن التأخير هذا الشهر بالشهر الماضي','ملخص إداري هذا الشهر'].map(question=>({category:'المقارنات والفريق',question})),
 ...['السلف المتبقية الشهر ده','أقساط السلف الشهر ده','عدد السلف المعلقة هذا الشهر','المسدد من أقساط السلف هذا الشهر'].map(question=>({category:'السلف',question,premium:true})),
];
export function searchAskExamples(query:string,category:string,premium:boolean){const words=normalizeArabic(query).split(' ').filter(Boolean);return askExamples.filter(e=>(premium||!e.premium)&&(category==='الكل'||e.category===category)&&words.every(w=>normalizeArabic(e.question+' '+e.category).includes(w)))}
