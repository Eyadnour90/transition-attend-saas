// Match the database and UI: trials have no grace, paid subscriptions have three days.
export function mediaSubscriptionActive(company:{expiresAt?:string;billingStatus?:string},now=Date.now()){
 const expires=Date.parse(company.expiresAt||'');
 return company.billingStatus!=='pending_verification'&&Number.isFinite(expires)&&expires+(company.billingStatus==='trial'?0:3*86400000)>now;
}
