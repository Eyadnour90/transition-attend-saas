// Match the database and UI: two grace days after the end date, trial and paid.
export function mediaSubscriptionActive(company:{expiresAt?:string;billingStatus?:string},now=Date.now()){
 const expires=Date.parse(company.expiresAt||'');
 return company.billingStatus!=='pending_verification'&&Number.isFinite(expires)&&expires+2*86400000>now;
}
