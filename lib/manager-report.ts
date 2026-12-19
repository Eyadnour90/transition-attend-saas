type Person={id:string;name:string;branch:string;branchId:string;role:string;active:boolean;manager:string;department:string;team:string;level:string;job:string;cost:string;title:string};
type EventRow=[string,number,number,number];
type Item={employee:string;kind:string;status:string;due:number|null;signed:boolean};
export type Digest={date:string;summary:string;days:{day:string;summary:string}[];staff:Person[];events:EventRow[];cases:Item[];
queue:{employee:string;kind:string;stage:string;age:number;start:number}[];
assets:{employee:string;status:string;condition:string;code:string}[];
jobs:{title:string;age:number;count:number}[];pipeline:{title:string;stage:string;age:number;missed:boolean}[]};
export type Insight={id:number;group:string;title:string;value:string;reason:string;action:string;details:string[];attention:boolean};
const measures=[
 ['تسجيلات الحضور','راجع تغطية الحضور مقابل أيام العمل المقررة'],
 ['التأخير بعد السماح','قارن المواعيد بالأذونات المعتمدة قبل أي إجراء'],
 ['الغياب المسجل','راجع سجلات عدم الحضور والإجازات والمأموريات قبل اتخاذ قرار'],
 ['الحضور بلا انصراف','تحقق من الوردية الليلية وطلبات التصحيح'],
 ['تأخير نصف ساعة فأكثر','راجع أسباب التأخير الممتد ومواعيد الوردية'],
 ['تأخير ساعة فأكثر','افحص الحالات الطويلة مع المدير المباشر'],
 ['الانصراف المبكر','طابق الاستئذان مع موعد الخروج'],
 ['الحضور اليدوي','راجع أسباب الإدخال اليدوي مقارنة بسياسة الفرع'],
 ['الحضور بالصورة','تحقق من استقرار التسجيل في الفروع التي تتطلب صورة'],
 ['انتقال يحتاج مراجعة','تحقق من الإحداثيات وظروف الشبكة دون افتراض تلاعب'],
 ['المأموريات الكاملة','تأكد من تغطية المهام داخل الفرع'],
 ['المأموريات الجزئية','طابق مدة المهمة مع الساعات المسجلة'],
 ['الإضافي المعتمد','راجع توزيع عبء العمل قبل زيادة الورديات'],
 ['الإضافي غير المعتمد','راجع الساعات مع المسؤول قبل إقفال الشهر'],
 ['طلبات إذن الحضور','راجع فترات الذروة ومرونة بداية العمل'],
 ['طلبات إذن الانصراف','راجع تغطية الفريق في نهاية اليوم'],
 ['طلبات الإجازة','نسّق البدلاء قبل اعتماد الإجازات المتزامنة'],
 ['طلبات العمل عن بعد','راجع جاهزية الفريق وجدول الأيام الهجينة'],
 ['طلبات المأمورية','نسّق المواعيد مع مسؤول الفرع'],
 ['طلبات التصحيح','افحص وجود مشكلة متكررة في أجهزة التسجيل']
];
export function insights(d:Digest){
 const rows:Insight[]=[],staff=new Map(d.staff.map(p=>[p.id,p]));
 const add=(group:string,title:string,value:string,reason:string,action:string,details:string[],attention=false)=>rows.push({id:rows.length+1,group,title,value,reason,action,details,attention});
 const name=(id:string)=>staff.get(id)?.name||'موظف سابق';
 const date=(offset:number)=>new Date(Date.parse(d.date)-offset*86400000).toISOString().slice(0,10);
 const total=(a:EventRow[])=>a.reduce((n,x)=>n+x[3],0);
 const rank=(a:EventRow[],key:(x:EventRow)=>string)=>{
 const m=new Map<string,number>();for(const x of a){const k=key(x);m.set(k,(m.get(k)||0)+x[3])}
 return [...m.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
 };
 const numbers=(a:EventRow[])=>a.map(([id,age,,n])=>date(age)+' · '+name(id)+' · '+n);
 const sign=(x:number)=>x>0?'+'+x:String(x);
 const weekDays=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
 const byType:EventRow[][]=measures.map(()=>[]);for(const x of d.events)byType[x[2]-1]?.push(x);
 measures.forEach(([label,action],i)=>{
 const group=i<14?'الحضور والانصراف':'اتجاهات الطلبات';
 const a=byType[i].sort((x,y)=>x[1]-y[1]),week=a.filter(x=>x[1]<=7),month=a.filter(x=>x[1]<=28),y=week.filter(x=>x[1]===1);
 const risks=[1,2,3,4,5,6,9,13].includes(i);
 const put=(what:string,value:string,why:string,items:string[],flag=false)=>add(group,label+' · '+what,value,why,action,items,risks&&flag);
 put('أمس',String(total(y)),date(1)+' · عدد الوقائع المسجلة',numbers(y),!!y.length);
 for(const days of [7,28]){
 const current=days===7?week:month,previous=a.filter(x=>x[1]>days&&x[1]<=days*2);
 const n=total(current),prior=total(previous);
 put(days===7?'التغير الأسبوعي':'التغير في ٤ أسابيع',n||prior?sign(n-prior):'—',date(days)+' إلى '+date(1)+' · '+n+' مقابل '+prior+' في الفترة السابقة المساوية'+(prior?' · '+sign(Math.round(100*(n-prior)/prior))+'%':' · لا أساس لنسبة تغير'),numbers([...current,...previous]),n>prior)
 }
 const repeats=rank(week,x=>x[0]).filter(([,n])=>n>=3);
 put('التكرار',String(repeats.length),'موظفون لهم ٣ وقائع على الأقل في آخر ٧ أيام',repeats.map(([id,n])=>name(id)+' · '+n),!!repeats.length);
 const branches=rank(week,x=>staff.get(x[0])?.branchId||'-');
 const branch=(id:string)=>d.staff.find(x=>x.branchId===id)?.branch||'غير محدد';
 put('تركيز الفروع',branches.length?branch(branches[0][0]):'—','أعلى عدد في آخر ٧ أيام حسب الفرع الحالي، دون تصحيح لحجم الفريق',branches.map(([id,n])=>branch(id)+' · '+n+' من '+total(week)+' · '+Math.round(n*100/total(week))+'%'));
 const weekdays=rank(month,x=>weekDays[new Date(date(x[1])).getUTCDay()]);
 put('يوم الذروة',weekdays[0]?.[0]||'—','حسب يوم الأسبوع خلال آخر ٢٨ يومًا',weekdays.map(([day,n])=>day+' · '+n));
 const trend=[3,2,1,0].map(j=>total(month.filter(x=>Math.ceil(x[1]/7)===j+1)));
 const rising=trend.every((v,j)=>!j||v>trend[j-1]);
 put('اتجاه ٤ أسابيع',!month.length?'—':rising?'تصاعد مستمر':trend.every((v,j)=>!j||v<trend[j-1])?'تراجع مستمر':trend.every(v=>v===trend[0])?'ثابت':'متغير','أربعة أسابيع متتالية من الأقدم للأحدث',trend.map((n,j)=>date(28-j*7)+' · '+n),rising);
 const priorIds=new Set(a.filter(x=>x[1]>7&&x[1]<=28).map(x=>x[0]));
 const fresh=rank(week,x=>x[0]).filter(([id])=>!priorIds.has(id));
 put('ظهور جديد',String(fresh.length),'موظفون ظهروا آخر أسبوع دون واقعة مماثلة في الأسابيع الثلاثة السابقة',fresh.map(([id,n])=>name(id)+' · '+n))
 });
 const check=(group:string,title:string,items:string[],action:string)=>add(group,title,String(items.length),'حسب البيانات الحالية يوم '+d.date,action,items,!!items.length);
 const cases=(title:string,kind:string,test:(x:Item)=>boolean,action:string)=>check('دورة الموظف',title,d.cases.filter(x=>x.kind===kind&&test(x)).map(x=>name(x.employee)+(x.due==null?'':' · '+date(-x.due))),action);
 const open=(x:Item)=>x.status==='open';
 for(const [kind,title] of [['contract','عقود'],['probation','فترات اختبار']]){
 for(const [lo,hi] of [[0,7],[8,15],[16,30]])
 cases(title+' تنتهي خلال '+lo+'–'+hi+' يومًا',kind,x=>(kind==='contract'||open(x))&&x.due!==null&&x.due>=lo&&x.due<=hi,'رتّب المراجعة مع المدير قبل الموعد');
 cases(title+' تجاوزت تاريخ النهاية',kind,x=>(kind==='contract'||open(x))&&x.due!==null&&x.due<0,'تحقق من التجديد أو القرار اللاحق')
 }
 cases('عقود تنتظر توقيعًا','contract',x=>open(x)&&!x.signed,'تابع إقرار الموظف');
 cases('إخلاء طرف دون توقيع','clearance',x=>open(x)&&!x.signed,'راجع العهد قبل الإخلاء');
 for(const [kind,title] of [['onboard','استقبال موظف'],['training','تدريب'],['improve','تحسين أداء'],['monthly','هدف شهري'],['quarterly','هدف ربع سنوي'],['kpi','مؤشر أداء']])
 cases(title+' تجاوز الموعد',kind,x=>open(x)&&x.due!==null&&x.due<0,'اتفق مع المسؤول على إجراء ومهلة متابعة');
 for(const [kind,title] of [['resign','استقالات'],['terminate','إنهاء خدمة'],['change','تغيير وظيفة'],['transfer','نقل فرع']])cases(title+' قيد المراجعة',kind,open,'راجع الطلب في شؤون الموظفين');
 const structure=(title:string,fn:(p:Person)=>boolean)=>check('الهيكل',title,d.staff.filter(x=>x.active&&fn(x)).map(x=>x.name+' · '+(x.branch||'—')),'راجع التسكين وبيانات الموظف');
 structure('بلا مدير مباشر',x=>x.role!=='owner'&&!x.manager);
 structure('مدير غير نشط',x=>!!x.manager&&!staff.get(x.manager)?.active);
 structure('بلا قسم',x=>!x.department);
 structure('قسم دون فريق',x=>!!x.department&&!x.team);
 structure('بلا مركز تكلفة',x=>!x.cost);
 structure('بلا درجة وظيفية',x=>!x.level);
 structure('بلا وظيفة في الهيكل',x=>!x.job);
 structure('بلا فرع صالح',x=>!x.branchId);
 const asset=(title:string,fn:(x:Digest['assets'][number])=>boolean)=>check('العُهد',title,d.assets.filter(fn).map(x=>x.code+(x.employee?' · '+name(x.employee):'')),'طابق سجل التسليم والاستلام مع مسؤول العهد');
 asset('عهد مع موظف غير نشط',x=>x.status==='assigned'&&!staff.get(x.employee)?.active);
 asset('عهد تالفة مسلّمة',x=>x.status==='assigned'&&x.condition==='damaged');
 asset('عهد قيد الصيانة',x=>x.status==='maintenance');
 asset('عهد تالفة متاحة',x=>x.status==='available'&&x.condition==='damaged');
 const queue=(title:string,fn:(x:Digest['queue'][number])=>boolean)=>check('طلبات معلقة',title,d.queue.filter(fn).map(x=>name(x.employee)+' · '+x.age+' يوم انتظار'),'راجع صاحب قرار الطلب وتاريخ الاستحقاق');
 queue('منتظرة تصديق الفرع',x=>x.stage==='pending_branch');
 queue('منتظرة القرار النهائي',x=>x.stage==='pending');
 queue('مر عليها ٤٨ ساعة',x=>x.age>=2);
 queue('طلبات بأثر رجعي',x=>x.start<0);
 queue('طلبات تبدأ اليوم',x=>x.start===0);
 check('التوظيف','شاغر بلا طلبات منذ أسبوع',d.jobs.filter(x=>!x.count&&x.age>=7).map(x=>x.title),'راجع وصف الوظيفة وقنوات نشرها');
 check('التوظيف','مقابلات مر موعدها دون تحديث',d.pipeline.filter(x=>x.stage==='interview'&&x.missed).map(x=>x.title),'وثّق نتيجة المقابلة');
 check('التوظيف','عروض مقبولة تنتظر التعيين',d.pipeline.filter(x=>x.stage==='accepted').map(x=>x.title),'نسق تاريخ بدء العمل');
 return rows
}
