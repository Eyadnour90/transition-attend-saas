import type {Snapshot} from '../lib/types';
import {askLocalDay} from '../lib/ask-hodoory-language';
import {peopleSummary} from '../lib/ask-topics';
import {getClient} from '../lib/client';
export async function direct(key:string,s:Snapshot,now:string,review:boolean){
 const help:Record<string,string>={
 help:'اسألني عن تقرير وفترة أو اسم موظف. مثلًا «مين وصل بعد ميعاده امبارح؟» وبعدها «كام دقيقة؟». أقدر أعرض الأرقام وأشرحها، ومش بغيّر بياناتك.',
 export:'بعد ما يظهر التقرير اضغط تحميل Excel أو تحميل PDF أسفله. الملف يشمل الفترة والفلاتر المعروضة.',
 register:'من شاشة الحضور اختار تسجيل الحضور أو الانصراف. اتأكد من اتصال الإنترنت، واسمح بالموقع والكاميرا حسب سياسة الشركة، واستنى تأكيد التسجيل.',
 request:'من الطلبات اختار نوع الطلب، حدّد التاريخ والمدة، راجع التفاصيل واضغط إرسال. تابع حالة الموافقات من نفس الشاشة.',
 branch:'الفروع الظاهرة في بيانات الشركة حاليًا '+s.branches.length+'. '+s.branches.map(b=>b.name).join('، ')};
 if(Object.hasOwn(help,key))return help[key];
 if(review)return 'التقرير ده محتاج حساب شركة فعلي. جرب سؤال حضور في العرض التجريبي.';
 const day=askLocalDay(now,s.company.policy.timezone),t=s.company.id;
 if(key==='forecast'){
 if(s.me.role==='hr'){
 const access=await getClient()!.rpc('hodoory_finance_access',{t,m:null}).abortSignal(AbortSignal.timeout(12000));
 if(access.error||!access.data?.allowed)return 'التوقعات المالية محتاجة تفويض مستقل من المالك.';
 }else if(s.me.role!=='owner')return 'التوقعات متاحة للمالك أو بتفويض مالي.';
 const [{read},{forecast,defaults,sum,fmt}]=await Promise.all([import('./finance-review'),import('../lib/finance-review')]);
 const data=await read(t,day.slice(0,7),AbortSignal.timeout(30000));
 if(data.s.me.id!==s.me.id||data.s.me.role!==s.me.role)throw Error('ACCESS');
 const {schedule,count}=forecast(data,defaults);
 if(!count)return 'لا توجد صفوف رواتب كافية لبناء توقع.';
 return 'بحسب محاكي التوقعات المالية، تكلفة '+schedule[0].month+' المقدرة '+fmt(schedule[0].total)+' '+s.company.policy.currency+'. '+[3,6,12].map(n=>'إجمالي '+n+' شهور '+fmt(sum(schedule.slice(0,n),x=>x.total))).join('، ')+'. تقدير لكل الفروع بافتراض ثبات الفريق وتجديد العقود، وليس مسيرًا معتمدًا.';
 }
 if(s.me.role!=='owner')return 'ملخصات ملفات الفريق والتوظيف هنا مخصصة لمالك الشركة.';
 const result=await getClient()!.rpc('hodoory_people',{t,op:'view',p:{}}).abortSignal(AbortSignal.timeout(18000));
 if(result.error||!result.data?.owner)return 'تعذرت قراءة ملفات الفريق ضمن صلاحيات الحساب.';
 return peopleSummary(result.data,key,day)+' المصدر سجلات شؤون الفريق وقت السؤال.';
}
