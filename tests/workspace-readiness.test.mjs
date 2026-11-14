import test from'node:test';import assert from'node:assert/strict';import{currentDatabase,harness,uid}from'./helpers/qa-fixture.mjs';import{attendanceCalculation,DEFAULT_POLICY,payroll,summarize}from'../lib/domain.ts';import{parseAskQuestion}from'../lib/ask-hodoory-language.ts';
test('Flexible arrival shifts departure while grace and late penalties stay distinct',()=>{
 const p={...DEFAULT_POLICY,start:'10:00',end:'18:00',grace:0,flexMinutes:30,overtimeEnabled:true,overtimeAfter:0};
 for(const[it,ot]of[['10:00','18:00'],['10:15','18:15'],['10:30','18:30']]){const r=attendanceCalculation(p,12000,it,ot);assert.equal(r.expectedOutTime,ot);assert.equal(r.deduction,0);assert.equal(r.overtime,0);assert.equal(r.early,false)}
 assert.equal(attendanceCalculation(p,12000,'10:25','18:25',615).deduction,0);assert.equal(attendanceCalculation(p,12000,'10:50','18:30',645).lateMinutes,5);assert.equal(attendanceCalculation(p,12000,'10:15','18:00').early,true);assert.equal(attendanceCalculation(p,12000,'10:35','18:30').lateMinutes,5);assert.ok(attendanceCalculation(p,12000,'10:35','18:30').deduction>0);
});
test('Server preview matches actual employee, including unactivated users, keeps caller session, blocks writes and cross-company access',async()=>{
 const db=await currentDatabase(),h=harness(db);try{const f=await h.fixture(),employee=await h.member(f),manager=await h.member(f,'manager'),hr=await h.member(f,'hr');
 const preview=(id,rpc='attend_workspace',args={p_month:f.month},actor=f.owner)=>h.as(actor,()=>h.rpc('hodoory_preview',[f.tenant,id,rpc,args]));
 const actual=await h.snapshot(f,employee.user),view=await preview(employee.id);assert.equal(view.me.employeeId,employee.id);assert.equal(view.me.id,employee.user);assert.equal(view.me.role,'employee');assert.deepEqual(view.employees,actual.employees);assert.equal(view.audit.length,0);
 assert.equal((await h.snapshot(f)).me.id,f.owner);
 await assert.rejects(preview(employee.id,'attend_command',{p_body:{type:'notice.read'}}),/PREVIEW_READ_ONLY/);
 await assert.rejects(preview(employee.id,'hodoory_ask_phrase',{p_action:'save'}),/PREVIEW_READ_ONLY/);
 await assert.rejects(preview(employee.id,'attend_workspace',{},employee.user),/FORBIDDEN/);
 const other=await h.fixture();await assert.rejects(preview(other.employee),/FORBIDDEN/);
 const id=uid();await h.command(f,{...employee.body,id,email:id+'@example.invalid',name:'Unactivated'});const unactivated=await preview(id);assert.equal(unactivated.me.employeeId,id);assert.equal(unactivated.me.role,'employee');assert.equal(unactivated.employees.length,1);
 const ms=await h.snapshot(f,manager.user);assert.ok(ms.employees.every(e=>!('salary'in e)));assert.equal(summarize(ms,f.today,f.month).net,0);assert.equal(payroll(ms,manager.id,f.month).net,0);assert.deepEqual(ms.adjustments,[]);assert.deepEqual(ms.frozenPayroll,{});assert.deepEqual(ms.loans,[]);
 const mf=await h.as(manager.user,()=>h.rpc('hodoory_employee_file',[f.tenant,manager.id]));assert.equal(mf.scope,'work');assert.ok(!('salary'in mf.employee));assert.deepEqual(mf.history,[]);
 assert.ok((await h.snapshot(f,hr.user)).employees.some(e=>e.salary===12000));const bonus={type:'adjustment.add',employeeId:employee.id,month:f.month,kind:'bonus',mode:'cash',value:100,reason:'HR bonus'};await assert.rejects(h.command(f,bonus,hr.user),/FORBIDDEN/);await h.command(f,{...hr.body,canManageEmployeeFiles:true});await h.command(f,bonus,hr.user);assert.ok((await h.snapshot(f)).adjustments.some(a=>a.employeeId===employee.id&&a.amount===100));
 await assert.rejects(h.as(manager.user,()=>h.rpc('hodoory_ask_payroll',[f.tenant,f.month+'-01',f.month+'-28',null,null])),/FORBIDDEN/);
 const hp=await preview(employee.id,'attend_workspace',{},hr.user);assert.equal(hp.me.role,'employee');
 for(const question of['إسلام هيقبض كام؟','إسلام السيد هيقبض كام؟','مريم هتقبض كام؟']){const s={...await h.snapshot(f),employees:[{...employee.body,id:employee.id,name:question.includes('مريم')?'مريم محمد':'إسلام السيد'}]};const parsed=parseAskQuestion(question,s,new Date(f.today+'T12:00:00Z'));assert.equal(parsed.ok,true,JSON.stringify(parsed));assert.equal(parsed.plan.kind,'payroll');assert.equal(parsed.plan.employee,employee.id)}
 const p={...f.policy,start:'10:00',end:'18:00',flexMinutes:30,grace:0};await h.command(f,{type:'policy.save',policy:p});await h.command(f,{type:'attendance.manual',employeeId:employee.id,day:f.today,inTime:'10:15',outTime:'18:15',reason:'QA'});const record=(await h.snapshot(f)).records.find(r=>r.employeeId===employee.id);assert.equal(record.expectedOutTime,'18:15');assert.equal(record.deduction,0);assert.equal(record.early,false);
 const allowed=(await db.query('select attend_private.calculate($1,12000,$2,$3,615)r',[p,'10:25','18:25'])).rows[0].r;assert.equal(allowed.deduction,0);await assert.rejects(h.command(f,{type:'policy.save',policy:{...p,flexMinutes:30.5}}),/INVALID_POLICY/);
 }finally{await db.close()}
});
