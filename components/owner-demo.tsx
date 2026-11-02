'use client';
import {useEffect,useState} from 'react';
import Workspace from './workspace';
import AppActions from './app-actions';
import {getClient} from '../lib/client';
import {requirePlatformOwner} from '../lib/platform';

export default function OwnerDemo(){
  const [userId,setUserId]=useState<string|null>(null),[checked,setChecked]=useState(false),[error,setError]=useState(false),[version,setVersion]=useState(0);
  useEffect(()=>{
    let active=true,request=0;const client=getClient();
    async function check(){const current=++request;try{const id=await requirePlatformOwner(client);if(active&&current===request){setUserId(id);setError(false)}}catch{if(active&&current===request){setUserId(null);setError(true)}}finally{if(active&&current===request)setChecked(true)}}
    void check();const timer=setInterval(()=>void check(),60000);
    const subscription=client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){request++;setUserId(null);setError(true)}else if(event==='TOKEN_REFRESHED')setTimeout(()=>{if(active)void check()},0)}).data.subscription;
    return()=>{active=false;clearInterval(timer);subscription?.unsubscribe()};
  },[]);
  if(!checked)return <main className="auth-page"><p>جاري التحقق من حسابك… / Checking your account…</p></main>;
  if(error||!userId)return <main className="auth-page"><section className="auth-box"><AppActions lang="ar"device={false}/><h1>نسخة عرض صاحب المنصة</h1><p>سجّل دخولك بحساب صاحب المنصة لفتح النسخة الخاصة.</p><p>Sign in with the platform owner account to open this workspace.</p><a className="button primary"href="/">تسجيل الدخول / Sign in</a></section></main>;
  const storageKey='hodoory-owner-demo:'+userId;
  return <><header className="owner-demo-toolbar"><div><strong>نسخة عرض خاصة / Private presentation</strong><small>بيانات تجريبية محلية · بدون عدّاد / Local demo data · No countdown</small></div><div><button className="button"onClick={()=>{sessionStorage.removeItem(storageKey);setVersion(v=>v+1)}}>عرض جديد فاضي / New empty demo</button><a className="button"href="/">لوحة المنصة / Dashboard</a></div></header><Workspace key={version}review reviewStorageKey={storageKey}ownerDemo/></>;
}
