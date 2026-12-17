import type{ReportData}from './reports';
import type{Lang}from './types';
export type ExportContext={company:string;logo:string;lang:Lang;from:string;to:string;generatedAt:string;filters:string};
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function logoData(url:string){if(!url)return '';try{const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!response.ok)return '';const blob=await response.blob();if(!['image/png','image/jpeg','image/webp'].includes(blob.type)||blob.size>2e6)return '';const data=await new Promise<string>((resolve)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>resolve('');reader.readAsDataURL(blob)});if(blob.type!=='image/webp')return data;const image=new Image();image.src=data;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const context=canvas.getContext('2d');if(!context)return '';context.drawImage(image,0,0);return canvas.toDataURL('image/png')}catch{return ''}}
export async function reportExcelBuffer(report:ReportData,ctx:ExportContext){
 const{default:ExcelJS}=await import('exceljs/dist/exceljs.bare.min.js');const workbook=new ExcelJS.Workbook();workbook.creator='Hodoory';workbook.created=new Date(ctx.generatedAt);
 const logo=await logoData(ctx.logo);const parts=[report,...(report.sections||[])];
 for(const [index,part]of parts.entries()){
 const sheetName=index===0?(ctx.lang==='ar'?'التقرير':'Report'):(String(index)+' '+part.title.replace(/[\\/\[\]:*?]/g,' ')).slice(0,31);
 const sheet=workbook.addWorksheet(sheetName,{views:[{rightToLeft:ctx.lang==='ar',state:'frozen',ySplit:7}]});
 sheet.addRow([ctx.company]);sheet.addRow([part.title]);sheet.addRow([ctx.from+' — '+ctx.to,ctx.filters]);sheet.addRow([ctx.lang==='ar'?'تاريخ الإصدار':'Generated at',new Date(ctx.generatedAt).toLocaleString(ctx.lang==='ar'?'ar-EG':'en-GB'),report.currency]);sheet.addRow(part.summary.map(s=>s.label+': '+s.value));sheet.addRow([]);
 sheet.addRow(part.headers);for(const row of part.rows)sheet.addRow(row);
 const lastDataRow=sheet.rowCount;sheet.autoFilter={from:{row:7,column:1},to:{row:Math.max(7,lastDataRow),column:part.headers.length}};
 sheet.addRow([]);for(const note of part.notes)sheet.addRow([note]);
 sheet.columns.forEach((column,index)=>{column.width=index<2?25:20});
 sheet.eachRow((row,index)=>{row.eachCell(cell=>{cell.font={name:'Arial',size:11,...(index===1||index===2||index===7?{bold:true}:{})};cell.alignment={vertical:'middle',horizontal:ctx.lang==='ar'?'right':'left',wrapText:true};if(index===7){cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFB18A36'}};cell.font={name:'Arial',bold:true,color:{argb:'FFFFFFFF'}}}else if(index>7&&index<=lastDataRow&&index%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF5F5F1'}}});row.height=index===7?32:index===5?60:30});
 for(let i=lastDataRow+2;i<=sheet.rowCount;i++){sheet.mergeCells(i,1,i,part.headers.length);sheet.getRow(i).height=48}
 sheet.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:7'};
 if(logo){const id=workbook.addImage({base64:logo,extension:logo.startsWith('data:image/png')?'png':'jpeg'});sheet.addImage(id,{tl:{col:Math.max(1,part.headers.length-2),row:0},ext:{width:90,height:50}})}
 }
 return workbook.xlsx.writeBuffer();
}
export async function exportReportExcel(report:ReportData,ctx:ExportContext){const buffer=await reportExcelBuffer(report,ctx);download(new Blob([buffer as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'hodoory-report-'+ctx.from+'-'+ctx.to+'.xlsx')}
export async function exportReportPDF(report:ReportData,ctx:ExportContext){const{createReportPDF}=await import('./report-pdf');const pdf=await createReportPDF(report,ctx,await logoData(ctx.logo));pdf.save('hodoory-report-'+ctx.from+'-'+ctx.to+'.pdf')}
