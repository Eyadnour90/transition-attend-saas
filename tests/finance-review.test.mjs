import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audit,forecast,defaults,shift,days,sum} from '../lib/finance-review.ts';
function data(){
 const row={employee:'a',name:'A',active:true,previous:100000,items:{bank:'bank',account:'EG 001-22'},line:{base:100000,bonus:0,net:100000,overtime:0,deduction:0,gross:100000,employerCost:100000}};
 return {month:'2026-12',today:'2026-12-15',past:[{month:'2026-11',rows:[structuredClone(row)]}],contracts:[],missing:[],run:{rows:[row],locked:false},s:{company:{plan:'premium'},employees:[{id:'a',branchId:'x'}],adjustments:[],records:[],requests:[],loanInstallments:[],loans:[]}}
}
test('raise only applies to existing staff and scenario is non-mutating',()=>{
 const d=data(),before=structuredClone(d),f=forecast(d,{...defaults,raise:15,hires:5,salary:12000});
 assert.equal(f.schedule[0].difference,75000);assert.equal(sum(f.schedule,x=>x.difference),900000);
 assert.deepEqual(d,before);assert.equal(f.schedule[11].month,'2027-12');
 assert.equal(audit(d)[0].level,4)
});
test('budget, deferred changes, insurance, replacement, non-renewal and short months',()=>{
 const d=data();d.contracts=[{employee:'a',until_date:'2027-01-31'}];
 const f=forecast(d,{...defaults,starts:2,renew:false,hires:2,salary:1000,insurance:10,turnover:12,exitCost:1000,budget:2200});
 assert.equal(f.schedule[0].total,100000);assert.equal(f.schedule[1].total,2220);assert.equal(f.schedule[1].gap,20);
 assert.equal(days('2028-02'),29);assert.equal(shift('2026-01',-1),'2025-12');
 assert.equal(forecast(d,defaults,'y').count,0)
});
test('current hourly projection respects closed periods and excludes nonrecurring items',()=>{
 const d=data(),r=d.run.rows[0];Object.assign(r.line,{hourly:{minutes:5},base:1500,expenses:300,finalPay:500,employerCost:2300});
 assert.equal(forecast(d,defaults).expected,3900);assert.equal(forecast(d,defaults).schedule[0].total,3100);
 d.run.locked=true;assert.equal(forecast(d,defaults).expected,2300)
});
test('bank matches masked, duplicates, leaver, overtime, coverage, loan and net discrepancy',()=>{
 const d=data(),r=d.run.rows[0];d.run.rows.push({...r,name:'B',employee:'b',active:false,items:{bank:'BANK',account:'EG00122'}});
 d.s.records=[{employeeId:'a',day:'2026-12-02',inTime:'10:00',lateMinutes:30,deduction:50,overtime:100,overtimeApproved:true}];
 d.s.requests=[{employeeId:'a',kind:'arrival',start:'2026-12-02',end:'2026-12-02',status:'approved'}];
 d.s.adjustments=[1,2].map(id=>({id,employeeId:'a',kind:'deduction',reason:'2026-12-02',amount:50,month:d.month}));
 d.s.loans=[{id:'l',employeeId:'a',amount:100,paid:95,status:'disbursed'}];
 d.s.loanInstallments=[{employeeId:'a',month:d.month,amount:10,loanId:'l'}];
 r.line.net=-50;
 const flags=audit(d);for(const word of ['مشترك','غير نشط','إضافي معتمد','مكرر','إذن','قسط','سالب','لا يطابق'])assert.ok(flags.some(x=>x.title.includes(word)),word);
 assert.ok(!JSON.stringify(flags).includes('001'));assert.equal(flags[0].level,0)
});
test('stable scenario totals over branch filters and changes in hiring and departure',()=>{
 for(const raise of [0,5,15,100])for(const hires of [0,1,10])for(const departures of [0,1])for(const starts of [1,6,12]){
 const d=data(),f=forecast(d,{...defaults,raise,hires,salary:1500,departures,starts},'x');
 for(const [j,x]of f.schedule.entries())assert.equal(x.total,j+1<starts?100000:(1-departures)*(100000+1000*raise)+1500*hires)
 }
});
