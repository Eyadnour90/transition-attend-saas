import type{ReportData}from './reports';
import type{Lang}from './types';
export type ExportContext={company:string;logo:string;lang:Lang;from:string;to:string;generatedAt:string;filters:string};
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function logoData(url:string){if(!url)return '';try{const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!response.ok)return '';const blob=await response.blob();if(!['image/png','image/jpeg','image/webp'].includes(blob.type)||blob.size>2e6)return '';const data=await new Promise<string>((resolve)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>resolve('');reader.readAsDataURL(blob)});if(blob.type!=='image/webp')return data;const image=new Image();image.src=data;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const context=canvas.getContext('2d');if(!context)return '';context.drawImage(image,0,0);return canvas.toDataURL('image/png')}catch{return ''}}
export async function reportExcelBuffer(report:ReportData,ctx:ExportContext){
 const{default:ExcelJS}=await import('exceljs');const workbook=new ExcelJS.Workbook();workbook.creator='Hodoory';workbook.created=new Date(ctx.generatedAt);
 const sheet=workbook.addWorksheet(ctx.lang==='ar'?'التقرير':'Report',{views:[{rightToLeft:ctx.lang==='ar',state:'frozen',ySplit:7}]});
 sheet.addRow([ctx.company]);sheet.addRow([report.title]);sheet.addRow([ctx.from+' — '+ctx.to,ctx.filters]);sheet.addRow([ctx.lang==='ar'?'تاريخ الإصدار':'Generated at',new Date(ctx.generatedAt).toLocaleString(ctx.lang==='ar'?'ar-EG':'en-GB'),report.currency]);sheet.addRow(report.summary.map(s=>s.label+': '+s.value));sheet.addRow([]);
 sheet.addRow(report.headers);for(const row of report.rows)sheet.addRow(row);
 const lastDataRow=sheet.rowCount;sheet.autoFilter={from:{row:7,column:1},to:{row:Math.max(7,lastDataRow),column:report.headers.length}};
 sheet.addRow([]);for(const note of report.notes)sheet.addRow([note]);
 sheet.columns.forEach((column,index)=>{column.width=index<2?25:20});
 sheet.eachRow((row,index)=>{row.eachCell(cell=>{cell.font={name:'Arial',size:11,...(index===1||index===2||index===7?{bold:true}:{})};cell.alignment={vertical:'middle',horizontal:ctx.lang==='ar'?'right':'left',wrapText:true};if(index===7){cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFB18A36'}};cell.font={name:'Arial',bold:true,color:{argb:'FFFFFFFF'}}}else if(index>7&&index<=lastDataRow&&index%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF5F5F1'}}});row.height=index===7?32:index===5?60:30});
 for(let i=lastDataRow+2;i<=sheet.rowCount;i++){sheet.mergeCells(i,1,i,report.headers.length);sheet.getRow(i).height=48}
 sheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:7'};
 const logo=await logoData(ctx.logo);if(logo){const id=workbook.addImage({base64:logo,extension:logo.startsWith('data:image/png')?'png':'jpeg'});sheet.addImage(id,{tl:{col:Math.max(1,report.headers.length-2),row:0},ext:{width:90,height:50}})}
 return workbook.xlsx.writeBuffer();
}
export async function exportReportExcel(report:ReportData,ctx:ExportContext){const buffer=await reportExcelBuffer(report,ctx);download(new Blob([buffer as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'hodoory-report-'+ctx.from+'-'+ctx.to+'.xlsx')}
export async function exportReportPDF(report:ReportData,ctx:ExportContext){
 const[{jsPDF},{default:html2canvas}]=await Promise.all([import('jspdf'),import('html2canvas')]);
 await document.fonts.ready;const logo=await logoData(ctx.logo),pdf=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
 const root=document.createElement('div');root.id='hodoory-pdf-'+crypto.randomUUID();root.dir=ctx.lang==='ar'?'rtl':'ltr';root.style.cssText='position:absolute;left:-20000px;top:0;width:1120px;padding:26px;background:#fff;color:#20252a;font:14px "Hodoory Arabic",Arial,sans-serif;line-height:1.7;z-index:-1;';document.body.append(root);
 const add=(tag:string,text:string,parent:HTMLElement=root)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el};
 let offset=0,page=0;
 try{do{root.replaceChildren();const header=add('div','');header.style.cssText='display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #b18a36;padding-bottom:10px;margin-bottom:12px';
 const titles=add('div','',header);add('h2',ctx.company,titles);add('h3',report.title,titles);if(logo){const image=document.createElement('img');image.src=logo;image.style.cssText='max-width:100px;max-height:55px;object-fit:contain';header.append(image);await image.decode().catch(()=>{})}
 add('div',ctx.from+' — '+ctx.to+' | '+ctx.filters);add('div',(ctx.lang==='ar'?'تاريخ الإصدار: ':'Generated: ')+new Date(ctx.generatedAt).toLocaleString(ctx.lang==='ar'?'ar-EG':'en-GB')+' | '+report.currency);
 const summary=add('div',report.summary.map(s=>s.label+': '+s.value).join('  |  '));summary.style.cssText='padding:10px 0;font-weight:bold';
 const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px';root.append(table);const head=document.createElement('thead'),hr=document.createElement('tr');head.append(hr);table.append(head);
 const cell=(tag:string,value:string|number,parent:HTMLElement)=>{const c=add(tag,String(value),parent);c.style.cssText='border:1px solid #d5d8da;padding:7px 5px;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap;'+(tag==='th'?'background:#b18a36;color:white;font-weight:bold':'background:white;color:#20252a');return c};
 report.headers.forEach(h=>cell('th',h,hr));const body=document.createElement('tbody');table.append(body);let count=0;
 while(offset<report.rows.length){const tr=document.createElement('tr');report.rows[offset].forEach(v=>cell('td',v,tr));body.append(tr);if(root.scrollHeight>650&&count>0){tr.remove();break}offset++;count++;if(root.scrollHeight>650)break}
 if(!report.rows.length)add('p',ctx.lang==='ar'?'لا توجد نتائج لهذه الفلاتر.':'No results for these filters.');
 const footer=add('div',(ctx.lang==='ar'?'صفحة ':'Page ')+(page+1)+' | Hodoory');footer.style.cssText='margin-top:12px;border-top:1px solid #ddd;padding-top:7px';
 const canvas=await html2canvas(root,{scale:1.5,backgroundColor:'#ffffff',logging:false,windowWidth:1280,scrollX:0,scrollY:0,onclone:doc=>{const target=doc.getElementById(root.id);if(target){target.style.left='0';target.style.zIndex='1'}}});if(page)pdf.addPage();const width=Math.min(277,190*canvas.width/canvas.height),height=canvas.height*width/canvas.width;pdf.addImage(canvas.toDataURL('image/png'),'PNG',10,10,width,height,undefined,'FAST');page++;
 }while(offset<report.rows.length);
 // Keep definitions in a separate final page so every table page stays unclipped.
 root.replaceChildren();add('h2',report.title);add('h3',ctx.company);add('p',ctx.from+' — '+ctx.to);report.notes.forEach(n=>{const p=add('p',n);p.style.cssText='font-size:16px;line-height:2;margin:16px 0'});const canvas=await html2canvas(root,{scale:1.5,backgroundColor:'#ffffff',logging:false,windowWidth:1280,scrollX:0,scrollY:0,onclone:doc=>{const target=doc.getElementById(root.id);if(target){target.style.left='0';target.style.zIndex='1'}}});pdf.addPage();const notesWidth=Math.min(277,190*canvas.width/canvas.height);pdf.addImage(canvas.toDataURL('image/png'),'PNG',10,10,notesWidth,canvas.height*notesWidth/canvas.width,undefined,'FAST');pdf.setProperties({title:report.title,author:ctx.company,creator:'Hodoory'});pdf.save('hodoory-report-'+ctx.from+'-'+ctx.to+'.pdf');
 }finally{root.remove()}
}
