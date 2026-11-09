import{cfg,login,rpc,state,command,persist}from'./runtime.mjs';
const stage=process.argv[2],today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());cfg.today=today;cfg.month=today.slice(0,7);cfg.accountingMonth='2026-10';
if(stage==='onboard')for(const[short,plan]of[['a','standard'],['b','premium']]){
 if(cfg.companies.some(c=>c.short===short))continue;const owner=cfg.users.find(u=>u.label===short+'-owner'),client=await login(owner.label);
 const id=await rpc(client,'hodoory_start',{p_profile:{name:owner.name,company:cfg.marker+' '+plan,address:'Fictional QA street',city:'Cairo',postalCode:'11511',phone:'01000000000',country:'EG',plan,paymentMethod:'card',consent:true,termsAccepted:true,termsVersion:'2026-11-04.1',termsLanguage:'ar'}});
 cfg.companies.push({id,short,plan,name:cfg.marker+' '+plan,owner,people:{}});await persist();const s=await state(cfg.companies.at(-1));if(s.company.billingStatus!=='pending_verification')throw Error('ONBOARDING_NOT_GATED');console.log(JSON.stringify({stage:'onboard',short,plan,id,pending:true}));
}
if(stage==='seed')for(const co of cfg.companies){
 const client=await login(co.short+'-owner'),s=await state(co);if(s.company.billingStatus!=='trial')throw Error('ACTIVE_QA_TRIAL_REQUIRED');if(co.administrativeTrial){if(cfg.administrativeTrialApproval!=='owner-explicit-20261109'||co.administrativeTrial.kind!=='owner-authorized-qa-only'||!['0d18f01c-8226-4533-a1bb-f026a32a36d1','132eed41-f0f4-4f53-ab4d-405942ad986e'].includes(co.id)||Date.parse(s.company.expiresAt)!==Date.parse(co.administrativeTrial.endsAt))throw Error('ADMINISTRATIVE_QA_SCOPE_MISMATCH');}else{if(!co.actualPaymentProof?.transactionId)throw Error('NORMAL_TEST_PAYMENT_REQUIRED');const receipt=await rpc(client,'hodoory_payment_status',{p_transaction_id:co.actualPaymentProof.transactionId});if(receipt.status!=='confirmed'||receipt.mode!=='test'||receipt.tenantId!==co.id)throw Error('NORMAL_TEST_PAYMENT_PROOF_REQUIRED');}co.branch=s.branches[0].id;co.owner.employeeId=s.me.employeeId;
 await command(client,co.id,{type:'policy.save',policy:{...s.company.policy,effectiveFrom:today,weekdays:[0,1,2,3,4,5,6],lateMode:'fixed',fixedPenalty:125,grace:10,overtimeEnabled:true,overtimeAfter:30,overtimeFactor:1.5}});
 for(const u of cfg.users.filter(u=>u.label.startsWith(co.short+'-')&&!u.label.endsWith('-owner'))){const role=u.label.split('-')[1],access=role==='readonlyhr'?'hr':role;const existing=(await state(co)).employees.find(e=>e.email===u.email),id=existing?.id||crypto.randomUUID();
  if(!existing)await command(client,co.id,{type:'employee.save',id,name:u.name,email:u.email,role:access,branchId:co.branch,title:'Fictional QA '+access,salary:12000,leaveBalance:21,permissionBalance:4,active:true,...(role==='hr'?{canManageEmployeeFiles:true,canApproveRequests:true,canManageHrDesk:co.plan==='premium',canManageSchedules:true,canManageEntitlements:true,canApproveLoans:co.plan==='premium',canDisburseLoans:co.plan==='premium'}:{})});
  await rpc(await login(u.label),'hodoory_employee_claim',{p_tenant:co.id,p_name:u.name});co.people[role]={...u,employeeId:id};await persist();
 }
 // One complete historical month, computed independently using flat known values.
 // These are actual attendance.manual HTTP commands, not inserted report rows.
 let lateDays=0,overtimeDays=0;
 for(let n=1;n<=31;n++){
  const late=n%5===0,extra=n%7===0,day='2026-10-'+String(n).padStart(2,'0');if(late)lateDays++;if(extra)overtimeDays++;
  const previous=(await state(co,co.short+'-owner','2026-10')).records.find(r=>r.employeeId===co.people.employee.employeeId&&r.day===day);if(!previous)await command(client,co.id,{type:'attendance.manual',employeeId:co.people.employee.employeeId,day,inTime:late?'09:30':'09:00',outTime:extra?'18:00':'17:00',reason:cfg.marker+' historical month'});
  if(extra&&(!previous||!previous.overtimeApproved)){const record=(await state(co,co.short+'-owner','2026-10')).records.find(r=>r.employeeId===co.people.employee.employeeId&&r.day===day);await command(client,co.id,{type:'overtime.approve',id:record.id,approve:true,reason:'Fictional overtime approval'});}
 }
 if(!(await state(co,co.short+'-owner','2026-10')).adjustments.some(a=>a.reason===cfg.marker+' accounting bonus'))await command(client,co.id,{type:'adjustment.add',employeeId:co.people.employee.employeeId,month:'2026-10',kind:'bonus',mode:'cash',value:500,reason:cfg.marker+' accounting bonus'});
 if(!(await state(co,co.short+'-owner','2026-10')).adjustments.some(a=>a.reason===cfg.marker+' accounting adjustment'))await command(client,co.id,{type:'adjustment.add',employeeId:co.people.employee.employeeId,month:'2026-10',kind:'deduction',mode:'cash',value:75.25,reason:cfg.marker+' accounting adjustment'});
 co.oracle={month:'2026-10',days:31,lateDays,overtimeDays,base:12000,lateDeduction:lateDays*125,manualDeduction:75.25,bonus:500,overtime:overtimeDays*75,net:12000-lateDays*125-75.25+500+overtimeDays*75};
 if(!(await state(co)).records.some(r=>r.employeeId===co.people.employee.employeeId&&r.day===today))await command(client,co.id,{type:'attendance.manual',employeeId:co.people.employee.employeeId,day:today,inTime:'09:35',outTime:'17:00',reason:cfg.marker+' current baseline'});await persist();console.log(JSON.stringify({stage:'seed',short:co.short,employees:Object.keys(co.people).length+1,oracle:co.oracle}));
}
await persist();process.exit(0);
