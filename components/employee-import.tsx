import {useState} from 'react';
import type {Lang,Snapshot,Command} from '../lib/types';
import {columns,previewRows} from '../lib/employee-import';
async function book(){
 const {default:Excel}=await import('exceljs/dist/exceljs.bare.min.js');
 return new Excel.Workbook();
}
export default function EmployeeImport({s,lang,save}:{s:Snapshot;lang:Lang;save:(rows:Command[])=>Promise<boolean>}){
 const [grid,set]=useState<string[][]>([]),[note,msg]=useState(''),[busy,lock]=useState(false);
 const t=(a:string,b:string)=>lang==='ar'?a:b;
 const errors:Record<string,string>={fields:t('راجع الاسم والمسمى والأعمدة','Check name, title and columns'),duplicate:t('بريد مكرر أو مسجل','Duplicate or existing email'),email:t('بريد غير صالح','Invalid email'),salary:t('راجع الراتب','Invalid salary'),branch:t('فرع غير معروف أو مكرر','Unknown or ambiguous branch'),limit:t('تجاوز حد الباقة','Plan limit exceeded')};
 const rows=grid.length?previewRows(grid,s):[],bad=rows.filter(r=>r.error).length;
 async function template(){
 lock(true);try{
 const wb=await book(),sheet=wb.addWorksheet('Employees'),list=wb.addWorksheet('Branches');
 sheet.addRow(columns[lang]);sheet.getColumn(2).numFmt='@';sheet.getRow(1).font={bold:true,color:{argb:'FF94722D'}};
 sheet.columns.forEach(c=>c.width=27);list.getColumn(1).width=35;
 s.branches.forEach(b=>list.addRow([b.name]));
 if(s.branches.length)for(let n=2;n<=101;n++)sheet.getCell('D'+n).dataValidation={type:'list',allowBlank:true,formulae:['Branches!$A$1:$A$'+s.branches.length]};
 const url=URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()])),a=document.createElement('a');
 a.href=url;a.download='Hodoory-employees.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }catch{msg(t('تعذر تحميل النموذج','Template unavailable'))}finally{lock(false)}
 }
 async function read(file:File){
 lock(true);set([]);msg('');
 try{
 if(file.size>1024*1024||!file.name.toLowerCase().endsWith('.xlsx'))throw Error();
 const wb=await book();await wb.xlsx.load(await file.arrayBuffer());const sh=wb.worksheets[0];
 if(!sh||sh.actualColumnCount>5||sh.rowCount>101)throw Error();
 const data:string[][]=[];
 sh.eachRow({includeEmpty:true},(r,n)=>{
 const row=Array.from({length:5},(_,i)=>{const v=r.getCell(i+1).value;if(i===1&&v&&typeof v==='object'&&'hyperlink' in v&&v.hyperlink.toLowerCase()==='mailto:'+v.text.toLowerCase())return v.text.trim();if(v!=null&&typeof v!=='string'&&typeof v!=='number')throw Error();return String(v??'').trim()});
 data[n-1]=row;
 });
 while(data.length&&data.at(-1)!.every(x=>!x))data.pop();
 previewRows(data,s);set(data);
 }catch{msg(t('استخدم النموذج بصيغة XLSX حتى ١ ميجا و١٠٠ موظف، دون معادلات أو روابط.','Use the XLSX template, up to 1 MB and 100 employees. Plain values only.'))}finally{lock(false)}
 }
 async function commit(){
 lock(true);msg('');
 try{
 const fresh=await save(rows.map(r=>r.body));set([]);
 msg(fresh?t('تمت إضافة الموظفين','Employees added')+' · '+rows.length:t('تم الحفظ. حدّث الصفحة لمشاهدة الموظفين.','Saved. Refresh to see employees.'));
 }catch(e){
 const code=String((e as Error).message),line=code.match(/IMPORT_ROW_(\d+)/)?.[1];
 msg(line?t('لم تُضف الدفعة. راجع الصف ','Batch cancelled. Check row ')+line+' · '+(code.includes('DUPLICATE')?errors.duplicate:code.includes('PLAN_LIMIT')?errors.limit:t('راجع البيانات والصلاحيات','Check data and permissions')):t('تعذر تأكيد الحفظ. حدّث القائمة قبل إعادة المحاولة.','Save not confirmed. Refresh before retrying.'));
 }finally{lock(false)}
 }
 return <details className="guide"><summary>{t('استيراد الموظفين من Excel','Import employees from Excel')}</summary>
 <p>{t('املأ الورقة الأولى. اختَر الفرع من القائمة واكتب الراتب الشهري بالأرقام. تُضاف الحسابات كموظفين بأرصدة الشركة الافتراضية دون تعديل الحسابات الحالية.','Fill the first sheet, select a branch and enter monthly pay. New employees inherit company allowances. Existing accounts stay unchanged.')}</p>
 <div className="guide-actions"><button className="button" disabled={busy} onClick={template}>{t('تحميل النموذج','Download template')}</button>
 <label className="button primary">{t('اختيار ملف','Choose file')}<input hidden type="file" accept=".xlsx" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/></label></div>
 {!!rows.length&&<><p>{t('عدد الصفوف','Rows')} {rows.length} · {t('أخطاء','Errors')} {bad}</p>
 <div className="table-scroll"><table><thead><tr><th>#</th>{columns[lang].map(c=><th key={c}>{c}</th>)}<th>{t('الحالة','Status')}</th></tr></thead>
 <tbody>{rows.map(({body:b,amount,branch,error},i)=><tr key={i}><td>{i+2}</td><td>{b.name}</td><td>{b.email}</td><td>{b.title}</td><td>{branch}</td><td>{amount}</td><td>{errors[error]||'✓'}</td></tr>)}</tbody></table></div>
 <div className="guide-actions"><button className="button primary" disabled={busy||!!bad} onClick={commit}>{t('تأكيد إضافة الدفعة','Confirm import')}</button><button className="button" disabled={busy} onClick={()=>set([])}>{t('إلغاء','Cancel')}</button></div></>}
 <span role="status">{busy?t('جارٍ التنفيذ…','Working…'):note}</span></details>
}
