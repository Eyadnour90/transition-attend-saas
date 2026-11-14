import test from'node:test';import assert from'node:assert/strict';import{currentDatabase,harness}from'./helpers/qa-fixture.mjs';
for(const plan of ['standard','premium'])test(`${plan}: consecutive company policy saves immediately reach native employee and preview, with usage, exceptions and tenant isolation`,async()=>{
 const db=await currentDatabase(),h=harness(db);try{
 const f=await h.fixture(plan),other=await h.fixture(plan),a=await h.member(f),used=await h.member(f),custom=await h.member(f),outsider=await h.member(other);
 await h.command(f,{...used.body,leaveBalance:18,permissionBalance:3});
 await h.command(f,{...custom.body,leaveBalance:25,permissionBalance:6,requestException:{leaveDays:25,permissionHours:6}});
 const original=(await h.snapshot(other,outsider.user)).employees;
 for(const [days,hours,start,end,flex]of[[15,2,'10:00','18:00',30],[12,3,'09:00','17:00',15],[20,5,'08:00','16:00',0]]){
  const policy={...f.policy,leaveDays:days,permissionHours:hours,start,end,flexMinutes:flex,requestLimits:{leaveMaxConsecutive:2},leaveSettings:{carryover:false,carryLimit:0,monthlyAccrual:false,monthlyDays:1.75,sickDays:0,casualDays:0,unpaidDays:0}};
  await h.command(f,{type:'policy.save',policy});
  for(const [member,leave,permission]of[[a,days,hours],[used,days-3,hours-1],[custom,25,6]]){
   const actual=await h.snapshot(f,member.user),e=actual.employees.find(x=>x.id===member.id);
   assert.equal(e.leaveBalance,leave);assert.equal(e.permissionBalance,permission);
   assert.equal(actual.attendancePolicy.start,start);assert.equal(actual.attendancePolicy.end,end);
   assert.equal(actual.attendancePolicy.flexMinutes,flex);
   const preview=await h.as(f.owner,()=>h.rpc('hodoory_preview',[f.tenant,member.id,'attend_workspace',{p_month:f.month}]));
   assert.deepEqual(preview.employees,actual.employees);assert.deepEqual(preview.attendancePolicy,actual.attendancePolicy);
  }
  assert.deepEqual((await h.snapshot(other,outsider.user)).employees,original);
 }
 // New staff created after the latest save receive the current allowance,
 // rather than an original 21/4 default supplied by a caller.
 const user=await h.identity(),id=crypto.randomUUID();
 await h.command(f,{type:'employee.save',id,name:'New staff',email:user+'@example.invalid',role:'employee',branchId:f.branch,title:'QA',salary:1000,leaveBalance:20,permissionBalance:5,active:true});
 assert.equal((await h.snapshot(f)).employees.find(x=>x.id===id).leaveBalance,20);
 }finally{await db.close()}
});
