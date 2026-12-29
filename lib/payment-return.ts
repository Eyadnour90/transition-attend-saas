import{companyPath,validCompanyId}from'./company-portal.ts';
export type PaymentReceipt={status:'confirmed';mode:'test'|'live';transactionId:string;tenantId:string;companyName:string;amountMinor:number;currency:'EGP';confirmedAt:string;purpose?:'setup'|'renew'};
export function paymentTransaction(search:string){const id=new URLSearchParams(search).get('id')||'';return /^[1-9][0-9]{0,31}$/.test(id)?id:''}
export function confirmedPayment(data:unknown,transactionId:string):PaymentReceipt|null{
 if(!/^[1-9][0-9]{0,31}$/.test(transactionId)||!data||typeof data!=='object')return null;const r=data as Record<string,unknown>;
 return r.status==='confirmed'&&(r.mode==='test'||r.mode==='live')&&r.transactionId===transactionId&&typeof r.tenantId==='string'&&validCompanyId(r.tenantId)&&typeof r.companyName==='string'&&r.companyName.length>0&&r.currency==='EGP'&&Number.isSafeInteger(r.amountMinor)&&Number(r.amountMinor)>0&&typeof r.confirmedAt==='string'&&Number.isFinite(Date.parse(r.confirmedAt))?r as PaymentReceipt:null;
}
export const paymentWorkspace=(receipt:PaymentReceipt)=>companyPath(receipt.tenantId);
export const paymentSeconds=(deadline:number,now=Date.now())=>Math.max(0,Math.min(5,Math.ceil((deadline-now)/1000)));
