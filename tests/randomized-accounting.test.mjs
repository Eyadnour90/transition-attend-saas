import{test}from'node:test';import assert from'node:assert/strict';import{currentDatabase}from'./helpers/current-database.mjs';import{DEFAULT_POLICY,attendanceCalculation,payroll}from'../lib/domain.ts';import{reviewSeed}from'../lib/review.ts';
let seed=0x48a701;const random=n=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)%n},time=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const rounded=(numerator,denominator)=>Number((2n*BigInt(numerator)+BigInt(denominator))/(2n*BigInt(denominator)));
test('round 6: 10000 seeded attendance calculations agree with an independent integer-rational oracle and SQL',async()=>{
 const cases=[];for(let i=0;i<10000;i++){
  const salaryCents=random(1000000000),divisor=1+random(31),grace=random(121),arrival=480+random(181),allowed=480+random(61),out=900+random(241),factorQuarters=random(21),rateCents=random(5001),fixedCents=random(100001),mode=['minute','fixed','tiers'][random(3)],after=random(121),enabled=!!random(2),p={...DEFAULT_POLICY,start:'08:00',end:'17:00',grace,lateMode:mode,minuteRate:rateCents/100,fixedPenalty:fixedCents/100,dayDivisor:divisor,overtimeEnabled:enabled,overtimeAfter:after,overtimeFactor:factorQuarters/4};
  const rawLate=Math.max(0,arrival-allowed),chargeMinutes=Math.max(0,arrival-allowed-grace),tier=chargeMinutes>0?(rawLate>=60?4:rawLate>=20?2:rawLate>=5?1:0):0;
  const deduction=mode==='minute'?chargeMinutes*rateCents:mode==='fixed'?(chargeMinutes?fixedCents:0):rounded(BigInt(salaryCents)*BigInt(tier),divisor*4),overtime=enabled&&out-1020>=after?rounded(BigInt(salaryCents)*BigInt(out-1020)*BigInt(factorQuarters),divisor*540*4):0;
  const expected={deduction,overtime,lateMinutes:rawLate};const actual=attendanceCalculation(p,salaryCents/100,time(arrival),time(out),allowed);
  assert.deepEqual({deduction:Math.round(actual.deduction*100),overtime:Math.round(actual.overtime*100),lateMinutes:actual.lateMinutes},expected,'JS accounting case '+i);
  cases.push({p,salary:salaryCents/100,it:time(arrival),ot:time(out),allowed,expected});
 }
 const db=await currentDatabase();try{const rows=(await db.query("select i,attend_private.calculate(x->'p',(x->>'salary')::numeric,x->>'it',x->>'ot',(x->>'allowed')::int)calc from jsonb_array_elements($1::jsonb)with ordinality t(x,i)",[JSON.stringify(cases)])).rows;assert.equal(rows.length,10000);for(const row of rows){const calc=row.calc;assert.deepEqual({deduction:Math.round(calc.deduction*100),overtime:Math.round(calc.overtime*100),lateMinutes:calc.lateMinutes},cases[Number(row.i)-1].expected,'SQL accounting case '+row.i)}}finally{await db.close()}
});
test('round 6: 2000 randomized monthly ledgers and frozen payroll snapshots match integer cents',()=>{
 for(let n=0;n<2000;n++){const s=reviewSeed(),employee=s.employees[0],base=random(10000000);employee.salary=base/100;s.records=[];s.adjustments=[];let deduction=0,bonus=0,overtime=0;
  for(let i=0;i<15;i++){const d=random(20000),o=random(20000),waived=!!random(2),approved=!!random(2);s.records.push({id:'r'+i,employeeId:employee.id,day:'2026-11-'+String(i+1).padStart(2,'0'),deduction:d/100,overtime:o/100,waived,overtimeApproved:approved});if(!waived)deduction+=d;if(approved)overtime+=o;const amount=random(20000),kind=random(2)?'bonus':'deduction';s.adjustments.push({id:'a'+i,employeeId:employee.id,month:'2026-11',kind,amount:amount/100});if(kind==='bonus')bonus+=amount;else deduction+=amount}
  const expected={base,deduction,bonus,overtime,net:base-deduction+bonus+overtime},actual=payroll(s,employee.id,'2026-11');assert.deepEqual(Object.fromEntries(Object.entries(actual).map(([k,v])=>[k,Math.round(v*100)])),expected,'ledger '+n);s.closedMonths=['2026-11'];s.frozenPayroll={[employee.id]:actual};employee.salary=999999;assert.deepEqual(payroll(s,employee.id,'2026-11'),actual);
 }
});
