'use client';
// Any screen that fails to render shows a calm recovery card instead of a blank page,
// and the error is reported with its details.
import{useEffect}from'react';
import{reportError}from'../lib/error-reporter';
export default function RouteError({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
 useEffect(()=>{reportError('react',error?.message||'Render failed',{stack:error?.stack})},[error]);
 return <main dir="rtl"style={{minHeight:'70vh',display:'grid',placeItems:'center',padding:24}}><section style={{maxWidth:440,textAlign:'center',display:'grid',gap:14}}>
  <h1 style={{fontSize:22,margin:0}}>حصلت مشكلة في عرض الصفحة</h1>
  <p style={{margin:0,lineHeight:1.9,color:'#5f645e',fontSize:14}}>اتسجّلت المشكلة عندنا عشان نصلّحها. جرّب تاني، ولو فضلت حدّث الصفحة.<br/>Something went wrong showing this page. It has been reported.</p>
  <div style={{display:'flex',gap:8,justifyContent:'center',flexWrap:'wrap'}}><button className="button primary"style={{width:'auto'}}onClick={()=>reset()}>حاول تاني · Try again</button><button className="button"style={{width:'auto'}}onClick={()=>location.reload()}>تحديث الصفحة · Reload</button></div>
 </section></main>;
}
