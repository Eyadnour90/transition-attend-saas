// The importer retains the withdrawn request after its approved rule is inserted.
// The rule is authoritative. Retain actual rejections and the restricted audit history.
export function displayRequest(r:{legacyId?:string;status:string;decision?:string}){
 return !(r.legacyId&&r.status==='rejected'&&r.decision==='تم سحب أو مراجعة الطلب في النظام السابق');
}
