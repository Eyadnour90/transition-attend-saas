import{test,expect,fixture as f,enter,nav,client,rpc}from'./helpers.mjs';
const day=(n)=>new Date(Date.parse(f.today+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
test('All permissions catalogue filters current, upcoming, expired and special hours without mixing pending requests',async({page})=>{
 const c=f.companies[18],sdk=await client(c),employee=c.people.peer.employeeId;
 async function add(start,end,reason,approve=true){await rpc(sdk,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{type:'request.add',employeeId:employee,kind:'remote',start,end,minutes:0,days:Math.round((Date.parse(end)-Date.parse(start))/86400000)+1,weekdays:[],reason}});if(approve){const s=await rpc(sdk,'attend_workspace',{p_tenant:c.id,p_month:f.month}),r=s.requests.find(r=>r.reason===reason);expect(r).toBeTruthy();await rpc(sdk,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{type:'request.decide',id:r.id,approve:true,reason:'QA catalog approval'}})}}
 await add(f.today,day(1),'CAT-current');await add(day(-2),day(-2),'CAT-expired');await add(day(2),day(2),'CAT-upcoming');await add(day(3),day(3),'CAT-pending',false);
 await rpc(sdk,'attend_command',{p_tenant:c.id,p_request:crypto.randomUUID(),p_body:{type:'schedule.save',employeeIds:[employee],inherit:false,label:'CAT-special',start:'10:00',end:'18:00',weekdays:[0,1,2,3,4,5,6],effectiveFrom:day(4),effectiveTo:'',revisions:{[employee]:0}}});
 await enter(page,c);await nav(page,'جميع الأذونات');const catalogue=page.getByRole('region',{name:'سجل جميع الأذونات'});
 await expect(catalogue.getByRole('row').filter({hasText:'CAT-current'})).toBeVisible();await expect(catalogue).not.toContainText('CAT-pending');
 await catalogue.getByRole('button',{name:/^قادمة/}).click();await expect(catalogue.getByRole('row').filter({hasText:'CAT-upcoming'})).toBeVisible();await expect(catalogue.getByRole('row').filter({hasText:'CAT-special'})).toContainText('مستمر');
 await catalogue.getByRole('button',{name:/^منتهية/}).click();await expect(catalogue.getByRole('row').filter({hasText:'CAT-expired'})).toBeVisible();
 await catalogue.getByRole('button',{name:/^الكل/}).click();await catalogue.getByLabel('نوع الإذن أو الاستثناء',{exact:true}).selectOption('schedule');await expect(catalogue.getByRole('row').filter({hasText:'CAT-special'})).toBeVisible();await expect(catalogue.getByRole('row').filter({hasText:'CAT-current'})).toHaveCount(0);
 await catalogue.getByLabel('بحث باسم الموظف',{exact:true}).fill('No matching employee');await expect(catalogue).toContainText('لا توجد أذونات مطابقة');
 await catalogue.getByLabel('بحث باسم الموظف',{exact:true}).fill(c.people.peer.name);await expect(catalogue.getByRole('row').filter({hasText:'CAT-special'})).toBeVisible();await page.reload();await nav(page,'جميع الأذونات');await expect(page.getByRole('region',{name:'سجل جميع الأذونات'})).toBeVisible();
});
