export const BRAND_ASSETS={full:'/brand/hodoory-logo.png',runner:'/brand/hodoory-runner.png',app:'/brand/hodoory-app.png',favicon:'/favicon.png?v=hodoory-brand-1'};
export function platformBrand(name=''){return /^(حضوري|Hodoory)(?:\s*·\s*(?:حضوري|Hodoory))?$/i.test(name.trim())}
export function brandIdentity(name='حضوري',logo=''){
 const label=name.trim()||'حضوري',platform=platformBrand(label)&&!logo;
 return{label,platform,initial:Array.from(label)[0]?.toLocaleUpperCase()||'',image:logo||(platform?BRAND_ASSETS.full:'')};
}
export function companyFavicon(name:string,logo=''){
 const b=brandIdentity(name,logo);if(logo)return logo;if(b.platform)return BRAND_ASSETS.favicon;
 const initial=b.initial.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
 return 'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#eef0eb"/><text x="32" y="44" text-anchor="middle" font-family="sans-serif" font-size="36" fill="#39443d">${initial}</text></svg>`);
}
