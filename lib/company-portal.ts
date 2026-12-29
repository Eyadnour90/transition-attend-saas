export type CompanyBrand={id:string;name:string;theme:string;logo:string};
export const validCompanyId=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export const companyPath=(id:string,recovery=false)=>validCompanyId(id)?'/company/?id='+encodeURIComponent(id)+(recovery?'&mode=recovery':''):'/company/';
export function saveCompanyReturn(id:string,name=''){if(validCompanyId(id))localStorage.setItem('hodoory-company-return',JSON.stringify({id,name,expires:Date.now()+3600000}))}
export function takeCompanyReturn(){try{const raw=localStorage.getItem('hodoory-company-return');localStorage.removeItem('hodoory-company-return');const x=JSON.parse(raw||'null');return x&&validCompanyId(x.id)&&x.expires>Date.now()?x:null}catch{return null}}

export function companyUrl(id:string,origin='https://app.hodoory.com'){
 if(!validCompanyId(id))return '';
 try{const base=new URL(origin);if(!['https:','http:'].includes(base.protocol)||base.username||base.password)return '';return new URL(companyPath(id),base.origin).href}catch{return ''}
}
export function companySignOutPath(id:string|undefined,role?:string){
 return role==='platform_owner'||role==='support'?'/':id&&validCompanyId(id)?companyPath(id):'/';
}


// Employee link by company name. On the live app it is the short hodoory.com/<slug> (the website forwards it).
export const validSlug=(s:string)=>/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)&&s.length>=2&&s.length<=40;
export function companyLink(id:string,slug:string|undefined,origin='https://app.hodoory.com'){
 if(!slug||!validSlug(slug))return companyUrl(id,origin);
 try{const base=new URL(origin);if(base.origin==='https://app.hodoory.com')return 'https://hodoory.com/'+slug;return new URL('/'+slug,base.origin).href}catch{return companyUrl(id,origin)}
}
// The slug in the address of the employee sign-in page, when it was opened as /<slug>.
export function slugFromPath(path:string){const m=/^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(path.toLowerCase());return m&&m[1]!=='company'&&validSlug(m[1])?m[1]:''}

// Installed app opens the company's own link (not the public app.hodoory.com front page).
const HOME_KEY='hodoory-company-home';
export function companyHomePath(path:string,search:string){const slug=slugFromPath(path);if(slug)return '/'+slug;const id=new URLSearchParams(search).get('id')||'';return validCompanyId(id)?'/company/?id='+id:''}
export function rememberCompanyHome(home:string){try{if(home)localStorage.setItem(HOME_KEY,home)}catch{/* private mode */}}
export function companyManifest(home:string,name=''){
 if(!home||typeof document==='undefined')return;
 try{const o=location.origin,icon=(f:string)=>o+'/brand/'+f;
  const m={id:home,name:(name?name+' | ':'')+'Hodoory | حضوري',short_name:name&&name.length<=12?name:'حضوري',lang:'ar',dir:'rtl',start_url:o+home,scope:o+'/',display:'standalone',background_color:'#f5f5f1',theme_color:'#f5f5f1',
   icons:[{src:icon('hodoory-install-192-v2.png'),sizes:'192x192',type:'image/png',purpose:'any'},{src:icon('hodoory-install-512-v2.png'),sizes:'512x512',type:'image/png',purpose:'any'},{src:icon('hodoory-install-maskable-v2.png'),sizes:'512x512',type:'image/png',purpose:'maskable'}]};
  let link=document.querySelector('link[rel="manifest"]');if(!link){link=document.createElement('link');link.setAttribute('rel','manifest');document.head.appendChild(link)}
  link.setAttribute('href',URL.createObjectURL(new Blob([JSON.stringify(m)],{type:'application/manifest+json'})));
 }catch{/* keep the default manifest */}
}
