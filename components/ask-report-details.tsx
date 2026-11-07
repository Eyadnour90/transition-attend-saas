'use client';
import{memo,useState}from'react';
import type{ReportData}from'../lib/reports';
import ReportTable from'./report-table';
export default memo(function AskReportDetails({data}:{data:ReportData}){const[open,setOpen]=useState(false);return <details className="ask-details"onToggle={e=>setOpen(e.currentTarget.open)}><summary>{data.title} · {data.rows.length} سجل</summary>{open&&<><ReportTable data={data}lang="ar"/>{data.notes.map((note,i)=><p className="report-note"key={i}>{note}</p>)}</>}</details>});
