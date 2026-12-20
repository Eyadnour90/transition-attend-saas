// The signup secret lives in this browser only (24 hours), so the result can be checked
// even when Paymob does not send the visitor back (declined card, closed tab, back button).
const KEY='hodoory-enrollment',LEGACY='hodoory-enrollment-token',TTL=24*3600000,TOKEN=/^([0-9a-f-]{36}){2}$/;
export function saveEnrollment(token:string){if(!TOKEN.test(token))return;try{localStorage.setItem(KEY,JSON.stringify({token,at:Date.now()}))}catch{}try{sessionStorage.setItem(LEGACY,token)}catch{}}
export function readEnrollment():string{try{const v=JSON.parse(localStorage.getItem(KEY)||'null');if(v&&TOKEN.test(v.token)&&Date.now()-v.at<TTL)return v.token;localStorage.removeItem(KEY)}catch{}try{const s=sessionStorage.getItem(LEGACY)||'';if(TOKEN.test(s))return s}catch{}return ''}
export function clearEnrollment(){try{localStorage.removeItem(KEY)}catch{}try{sessionStorage.removeItem(LEGACY)}catch{}}
