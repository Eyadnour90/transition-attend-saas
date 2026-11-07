import type{ReportData}from'./reports';
import type{ExportContext}from'./report-export';
// One PDF contains the cover table and every section, with independent pagination.
export async function createReportPDF(report:ReportData,ctx:ExportContext,logo:string){
 const[{jsPDF},{default:html2canvas}]=await Promise.all([import('jspdf'),import('html2canvas')]);
 await document.fonts.ready;const pdf=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
 const root=document.createElement('div');root.id='hodoory-pdf-'+crypto.randomUUID();root.dir=ctx.lang==='ar'?'rtl':'ltr';root.style.cssText='position:absolute;left:-20000px;top:0;width:1120px;padding:26px;background:#fff;color:#20252a;font:14px "Hodoory Arabic",Arial,sans-serif;line-height:1.7;z-index:-1;';document.body.append(root);
 const add=(tag:string,text:string,parent:HTMLElement=root)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el};
 let page=0;
 const header=async(title:string)=>{root.replaceChildren();const h=add('div','');h.style.cssText='display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #b18a36;padding-bottom:10px;margin-bottom:12px';const titles=add('div','',h);add('h2',ctx.company,titles);add('h3',title,titles);if(title!==report.title)add('div',report.title,titles);if(logo){const image=document.createElement('img');image.src=logo;image.style.cssText='max-width:100px;max-height:55px;object-fit:contain';h.append(image);await image.decode().catch(()=>{})}add('div',ctx.from+' — '+ctx.to+' | '+ctx.filters);add('div',(ctx.lang==='ar'?'تاريخ الإصدار: ':'Generated: ')+new Date(ctx.generatedAt).toLocaleString(ctx.lang==='ar'?'ar-EG':'en-GB')+' | '+report.currency)};
 const capture=async()=>{const footer=add('div',(ctx.lang==='ar'?'صفحة ':'Page ')+(page+1)+' | Hodoory');footer.style.cssText='margin-top:12px;border-top:1px solid #ddd;padding-top:7px';const canvas=await html2canvas(root,{scale:1.5,backgroundColor:'#ffffff',logging:false,windowWidth:1280,scrollX:0,scrollY:0,onclone:doc=>{const target=doc.getElementById(root.id);if(target){target.style.left='0';target.style.zIndex='1'}}});if(page)pdf.addPage();const width=Math.min(277,190*canvas.width/canvas.height);pdf.addImage(canvas.toDataURL('image/png'),'PNG',10,10,width,canvas.height*width/canvas.width,undefined,'FAST');page++};
 try{
 for(const part of [report,...(report.sections||[])]){
  let offset=0;do{
   await header(part.title);const summary=add('div',part.summary.map(s=>s.label+': '+s.value).join('  |  '));summary.style.cssText='padding:10px 0;font-weight:bold';
   const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px';root.append(table);const head=document.createElement('thead'),hr=document.createElement('tr');head.append(hr);table.append(head);
   const cell=(tag:string,value:string|number,parent:HTMLElement)=>{const c=add(tag,String(value),parent);c.style.cssText='border:1px solid #d5d8da;padding:7px 5px;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap;'+(tag==='th'?'background:#b18a36;color:white;font-weight:bold':'background:white;color:#20252a')};
   part.headers.forEach(h=>cell('th',h,hr));const body=document.createElement('tbody');table.append(body);let count=0;
   while(offset<part.rows.length){const tr=document.createElement('tr');part.rows[offset].forEach(v=>cell('td',v,tr));body.append(tr);if(root.scrollHeight>650&&count>0){tr.remove();break}offset++;count++;if(root.scrollHeight>650)break}
   if(!part.rows.length)add('p',ctx.lang==='ar'?'لا توجد نتائج لهذه الفلاتر.':'No results for these filters.');
   await capture();
  }while(offset<part.rows.length);
 }
 const notes=[...new Set([report,...(report.sections||[])].flatMap(p=>p.notes))];let offset=0;
 while(offset<notes.length){await header(ctx.lang==='ar'?'تعريفات وملاحظات التقرير':'Report definitions and notes');let count=0;while(offset<notes.length){const p=add('p',notes[offset]);p.style.cssText='font-size:14px;line-height:1.9;margin:12px 0';if(root.scrollHeight>650&&count>0){p.remove();break}offset++;count++;if(root.scrollHeight>650)break}await capture()}
 pdf.setProperties({title:report.title,author:ctx.company,creator:'Hodoory'});return pdf;
 }finally{root.remove()}
}
