'use client';
import{useId,useState}from'react';
import{Eye,EyeOff}from'lucide-react';
import type{Lang}from'../lib/types';
export default function PasswordField({name,label,lang,extra={}}:{name:string;label:string;lang:Lang;extra?:Record<string,unknown>}){
 const id=useId(),[visible,setVisible]=useState(false),ar=lang==='ar';
 const action=visible?(ar?'إخفاء':'Hide'):(ar?'إظهار':'Show');
 return <div className="entry-field"><label htmlFor={id}>{label}</label><div className="password-control"><input id={id}name={name}type={visible?'text':'password'}required {...extra}/><button type="button"className="password-toggle"aria-label={action+' '+label}aria-controls={id}aria-pressed={visible}onClick={()=>setVisible(value=>!value)}>{visible?<EyeOff size={18}aria-hidden="true"/>:<Eye size={18}aria-hidden="true"/>}<span>{action}</span></button></div></div>;
}

