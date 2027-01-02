// A follow-up written in the admin dashboard: plain text in Hodoory's frame, from the support mailbox, replies reach it.
const SUPPORT='support@hodoory.com',APP='https://app.hodoory.com';
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function leadMail(to:string,subject:string,body:string){
 const s=subject.replace(/\s+/g,' ').trim(),t=body.replace(/\r\n?/g,'\n').trim();
 const content=esc(t).replace(/(^|[^\w./@])app\.hodoory\.com(?![\w/])/g,`$1<a href="${APP}" style="color:#a8822b">app.hodoory.com</a>`).replace(/\n/g,'<br>');
 const html=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s)}</title></head><body style="margin:0;padding:0;background:#f5f5f1;font-family:'El Messiri',Tahoma,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f1"><tr><td align="center" style="padding:28px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td align="center" style="padding:0 0 18px"><img src="${APP}/brand/hodoory-install-192-v2.png" width="56" height="56" alt="Hodoory" style="display:block;border:0;border-radius:14px"></td></tr><tr><td dir="rtl" style="background:#ffffff;border:1px solid #ecebe3;border-radius:18px;padding:30px 28px;font-size:16px;line-height:1.9;color:#24282d;text-align:right">${content}</td></tr></table></td></tr></table></body></html>`;
 return{from:`دعم حضوري <${SUPPORT}>`,to:[to],reply_to:SUPPORT,subject:s,html,text:t};
}
