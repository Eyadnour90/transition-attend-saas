import {normalizeArabic as norm} from './ask-hodoory-language.ts';
import {simplify} from './ask-fluent.ts';
import type {PeopleData} from './people-five.ts';
const topics=`
contract|العقود|عدد العقود|عندنا كام عقد|عقود الموظفين|كام عقد مسجل|ملخص العقود|حالة العقود
expiry|العقود اللي هتنتهي الشهر ده|عقود بتنتهي الشهر ده|مين عقده هيخلص الشهر ده|العقود المنتهية هذا الشهر|كام عقد بينتهي الشهر ده
medical|التأمين الطبي|ملفات التأمين الطبي|عدد ملفات التأمين الطبي|كام ملف تأمين طبي|ملخص التأمين الطبي
kpi|مؤشرات الأداء|كام مؤشر أداء|عدد مؤشرات الأداء|ملخص مؤشرات الأداء|الكي بي اي|kpis
monthly|الأهداف الشهرية|عدد الأهداف الشهرية|ملخص الأهداف الشهرية|الأهداف الشهرية كام
quarterly|الأهداف الربع سنوية|عدد الأهداف الربع سنوية|الأهداف ربع السنوية
improve|خطط التحسين|عدد خطط تحسين الأداء|خطط تحسين الأداء
training|التدريب|عدد سجلات التدريب|ملخص التدريب|سجلات التدريب
jobs|الوظائف المفتوحة|كام وظيفة مفتوحة|الوظائف المتاحة|عندنا كام وظيفة شاغرة|الشواغر|الوظائف اللي فاتحينها
candidates|التوظيف|ملخص التوظيف|عدد المتقدمين|عندنا كام متقدم|كام حد قدم|طلبات التوظيف|المرشحين كام|توزيع المرشحين
forecast|التوقعات المالية|توقع الرواتب|توقع تكلفة الرواتب|هندفع كام مرتبات الشهر الجاي|تكلفة الرواتب المتوقعة الشهر الجاي|توقعات المرتبات للسنة الجاية|المتوقع ندفع كام مرتبات الشهر الجاي
help|مساعدة|بتعمل ايه|اسألك عن ايه|تقدر تعمل ايه|ازاي استخدمك|ازاي استخدم اسال حضوري|ايه اللي اقدر اسالك عنه|انت مين|اهلا|السلام عليكم|صباح الخير|مساء الخير|هاي|help
export|ازاي انزل التقرير|ازاي اطلع اكسيل|ازاي اصدر التقرير|طريقة تحميل التقارير|ازاي احمل التقرير
register|ازاي اسجل حضور|ازاي ابصم|طريقة تسجيل الحضور|ازاي اسجل انصراف
request|ازاي اطلب اجازة|ازاي اقدم طلب اجازة|ازاي اطلب اذن|طريقة تقديم طلب اجازة
branch|عدد الفروع|فروعنا كام|عندنا كام فرع|اسامي الفروع|اسماء الفروع|فروع الشركة
`.trim().split('\n').map(l=>l.split('|'));
export const topicMap=new Map(topics.flatMap(([id,...items])=>items.map(x=>[norm(x),id] as const)));
export function topic(raw:string){return topicMap.get(simplify(raw))}
export function peopleSummary(data:PeopleData,key:string,day:string){
 if(!data.owner)throw Error('ACCESS');
 if(key==='jobs'){
 if(!data.jobs)throw Error('NO_DATA');
 const jobs=data.jobs.filter(j=>j.active);
 return 'الوظائف المفتوحة حاليًا '+jobs.length+' من '+data.jobs.length+'. '+jobs.slice(0,10).map(x=>x.title).join('، ');
 }
 if(key==='candidates'){
 if(!data.candidates)throw Error('NO_DATA');
 const labels:Record<string,string>={received:'وارد',screened:'فرز',interview:'مقابلة',evaluated:'تقييم',offer:'عرض',accepted:'قبول',hired:'تعيين'};
 return 'إجمالي طلبات التوظيف المسجلة '+data.candidates.length+' طلب. '+Object.entries(labels).map(([k,v])=>v+' '+data.candidates!.filter(x=>x.stage===k).length).join('، ');
 }
 const labels:Record<string,string>={expiry:'عقود موقعة ينتهي تاريخها في '+day.slice(0,7),contract:'عقود العمل',medical:'ملفات التأمين الطبي',kpi:'مؤشرات الأداء',monthly:'الأهداف الشهرية',quarterly:'الأهداف ربع السنوية',improve:'خطط تحسين الأداء',training:'سجلات التدريب'};
 const rows=data.cases.filter(x=>key==='expiry'?x.kind==='contract'&&x.status==='done'&&x.signature&&x.until_date?.startsWith(day.slice(0,7)):x.kind===key);
 const list=key==='expiry'?rows.slice().sort((a,b)=>a.until_date!.localeCompare(b.until_date!)).slice(0,12).map(x=>(data.staff.find(e=>e.id===x.employee)?.name||'موظف')+' ('+x.until_date+')').join('، '):'';
 return labels[key]+' — '+rows.length+' سجل يخص '+new Set(rows.map(x=>x.employee).filter(Boolean)).size+' موظف. '+(key==='expiry'?list:'المكتمل منها '+rows.filter(x=>x.status==='done').length+'.')+(key==='expiry'&&rows.length>12?' تظهر أول ١٢ نتيجة.':'');
}
