'use client';
import {useState} from 'react';
import {ArrowUpRight,Building2,FolderOpen,Play,RefreshCw,Search} from 'lucide-react';
import TourVisits from './tour-visits';
import AppActions from './app-actions';
import{RunnerMark}from'./brand';
import{getClient}from'../lib/client';
import type {Lang} from '../lib/types';
export type PlatformIdentity={role?:string;companies?:{id:string;name:string;plan:string}[]};
export default function OwnerPortal({lang,identity,openCompany,reload}:{lang:Lang;identity:PlatformIdentity;openCompany:(id:string)=>Promise<void>;reload:()=>Promise<void>}){
  const [view,setView]=useState<'home'|'companies'|'visits'>('home'),[search,setSearch]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const[visitRefresh,setVisitRefresh]=useState(0);
  const say=(ar:string,en:string)=>lang==='ar'?ar:en;
  const companies=(identity.companies||[]).filter(c=>c.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  async function action(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await fn()}catch{setError(say('تعذر فتح الحساب أو تحديث القائمة. حاول مرة أخرى.','Unable to open the account or refresh the list. Please retry.'))}finally{setBusy(false)}}
  return <section className="owner-portal"><AppActions lang={lang}notificationHint={say('افتح حساب الشركة من السيستمز، وبعدها فعّل التنبيهات من داخلها.','Open a company workspace, then enable notifications inside it.')}onInstall={()=>localStorage.removeItem('hodoory-company-last')}onBack={()=>setView('home')}onRefresh={async()=>{if(view==='visits')setVisitRefresh(n=>n+1);else await reload()}}onSignOut={async()=>{const result=await getClient()?.auth.signOut();if(result?.error)throw result.error;localStorage.removeItem('hodoory-company-last');location.replace('/')}}/><div className="owner-heading"><RunnerMark/><span className="entry-kicker">HODOORY ADMIN</span><h1>{say('أهلًا إياد، دي منصتك.','Welcome Eyad. Your platform.')}</h1><p>{say('كل حسابات الشركات، ومساحة عرض خاصة بيك.','Company workspaces and your private presentation space.')}</p></div>
    {view==='visits'?<TourVisits lang={lang}refreshKey={visitRefresh}/>:view==='home'?<><div className="owner-options">
      <button className="owner-option"onClick={()=>setView('companies')}><span className="owner-option-icon"><FolderOpen size={27}/></span><h2>{say('الدخول على السيستمز','Open company systems')}</h2><p>{say('حسابات الشركات المسجّلة، في مكان واحد. أي شركة جديدة تظهر تلقائيًا.','All registered company accounts. New companies appear automatically.')}</p><span className="owner-option-link">{say('عرض الحسابات','View accounts')} · {identity.companies?.length||0}<ArrowUpRight size={18}/></span></button>
      <a className="owner-option"href="/owner-demo/"><span className="owner-option-icon"><Play size={27}/></span><h2>{say('جرّب السيستم','Try the system')}</h2><p>{say('نسخة فاضية للعروض والتجربة، من غير عدّاد العشر دقايق. منفصلة تمامًا عن بيانات العملاء.','An empty presentation workspace with no ten-minute countdown, separate from customer data.')}</p><span className="owner-option-link">{say('افتح نسخة العرض','Open presentation workspace')}<ArrowUpRight size={18}/></span></a>
    </div><button className="button owner-visits-link"onClick={()=>setView('visits')}>{say('شوف مين زار','See who visited')}</button></>:<><div className="owner-list-toolbar"><label className="search-input"><Search size={17}/><input aria-label={say('ابحث عن شركة','Search companies')}placeholder={say('ابحث باسم الشركة…','Search company name…')}value={search}onChange={e=>setSearch(e.target.value)}/></label></div><div className="owner-companies">{companies.map(co=><button className="owner-company"key={co.id}disabled={busy}onClick={()=>void action(()=>openCompany(co.id))}><span className="owner-option-icon"><Building2 size={23}/></span><h2>{co.name}</h2><span>{co.plan==='premium'?'Premium':'Standard'}</span><span className="owner-option-link">{say('فتح السيستم','Open workspace')}<ArrowUpRight size={16}/></span></button>)}</div>{!companies.length&&<p className="owner-empty">{search?say('مفيش شركة بالاسم ده.','No matching company.'):say('لسه مفيش شركات مسجّلة. أول شركة تتسجّل هتظهر هنا تلقائيًا.','No companies yet. New companies will appear here automatically.')}</p>}</>}{error&&<p className="form-error"role="alert">{error}</p>}
  </section>
}

