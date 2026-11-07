'use client';
import{memo,useState}from'react';
import{ChevronLeft,ChevronRight}from'lucide-react';
import type{ReportData}from'../lib/reports';
import type{Lang}from'../lib/types';
export default memo(function ReportTable({data,lang}:{data:ReportData;lang:Lang}){
 const[page,setPage]=useState(0),ar=lang==='ar',pages=Math.max(1,Math.ceil(data.rows.length/50)),current=Math.min(page,pages-1);
 return <><div className="table-scroll"><table><thead><tr>{data.headers.map((h,i)=><th key={i}scope="col">{h}</th>)}</tr></thead><tbody>{data.rows.slice(current*50,(current+1)*50).map((row,i)=><tr key={current*50+i}>{row.map((cell,j)=><td key={j}>{typeof cell==='number'?cell.toLocaleString(ar?'ar-EG':'en-GB',{maximumFractionDigits:2}):cell}</td>)}</tr>)}</tbody></table>{!data.rows.length&&<p className="empty">{ar?'لا توجد نتائج للفترة والفلاتر المحددة.':'No results for this period and filters.'}</p>}</div>{pages>1&&<div className="report-pagination"><button className="button small"disabled={!current}onClick={()=>setPage(current-1)}aria-label={ar?'الصفحة السابقة':'Previous page'}><ChevronRight size={16}/></button><span>{current+1} / {pages} · {data.rows.length} {ar?'سجل':'records'}</span><button className="button small"disabled={current+1>=pages}onClick={()=>setPage(current+1)}aria-label={ar?'الصفحة التالية':'Next page'}><ChevronLeft size={16}/></button></div>}</>;
});
