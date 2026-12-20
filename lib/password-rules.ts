// New-password rules, shared by every screen that sets a password and by the server (billing-enroll).
// Existing passwords keep working at sign-in; the rules apply only when a password is created or changed.
export const PASSWORD_MAX_BYTES=72; // bcrypt reads at most 72 bytes.
export type PasswordRule={id:'length'|'upper'|'lower'|'digit'|'symbol';ar:string;en:string;test:(p:string)=>boolean};
export const PASSWORD_RULES:PasswordRule[]=[
 {id:'length',ar:'10 أحرف على الأقل',en:'At least 10 characters',test:p=>p.length>=10},
 {id:'upper',ar:'حرف كبير بالإنجليزي (A-Z)',en:'An uppercase letter (A-Z)',test:p=>/[A-Z]/.test(p)},
 {id:'lower',ar:'حرف صغير بالإنجليزي (a-z)',en:'A lowercase letter (a-z)',test:p=>/[a-z]/.test(p)},
 {id:'digit',ar:'رقم (0-9)',en:'A number (0-9)',test:p=>/[0-9]/.test(p)},
 {id:'symbol',ar:'رمز مثل ! @ # $',en:'A symbol such as ! @ # $',test:p=>/[^A-Za-z0-9\s]/.test(p)}];
export function passwordProblem(p:string):string|null{if(typeof p!=='string')return 'length';for(const r of PASSWORD_RULES)if(!r.test(p))return r.id;if(new TextEncoder().encode(p).length>PASSWORD_MAX_BYTES)return 'tooLong';return null}
export const strongPassword=(p:string)=>passwordProblem(p)===null;
