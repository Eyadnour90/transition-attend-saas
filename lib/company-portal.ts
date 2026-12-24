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
