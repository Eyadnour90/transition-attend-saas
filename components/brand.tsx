'use client';
import{useEffect}from'react';
import{BRAND_ASSETS,brandIdentity,companyFavicon}from'../lib/branding';
export function HodooryLogo({className=''}:{className?:string}){return <img className={'hodoory-logo '+className}src={BRAND_ASSETS.full}alt="Hodoory | حضوري"width={640}height={521}decoding="async"/>}
export function RunnerMark({className=''}:{className?:string}){return <img className={'hodoory-runner '+className}src={BRAND_ASSETS.runner}alt=""aria-hidden="true"width={360}height={237}decoding="async"/>}
export default function Brand({name='حضوري',logo='',small}:{name?:string;logo?:string;small?:string}){
 const b=brandIdentity(name,logo);return <div className={'brand '+(b.platform?'brand-platform':'brand-company')}>{b.platform?<><HodooryLogo/>{small&&<small className="brand-caption">{small}</small>}</>:<>{b.image?<img className="company-logo"src={b.image}alt=""/>:<span className="brand-mark company-monogram">{b.initial}</span>}<div><b>{b.label}</b>{small&&<small>{small}</small>}</div></>}</div>;
}
export function BrowserBrand({name,logo=''}:{name?:string;logo?:string}){
 useEffect(()=>{if(!name)return;const title=document.title,links=Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"],link[rel="shortcut icon"]'));const saved=links.map(link=>({link,href:link.href,type:link.type,sizes:link.getAttribute('sizes')}));const icon=document.createElement('link');icon.rel='icon';icon.href=companyFavicon(name,logo);const wantedTitle=brandIdentity(name,logo).platform?'Hodoory | حضوري':name;document.title=wantedTitle;const titleObserver=new MutationObserver(()=>{if(document.title!==wantedTitle)document.title=wantedTitle});titleObserver.observe(document.head,{childList:true,subtree:true,characterData:true});links.forEach(link=>link.remove());document.head.appendChild(icon);
 return()=>{titleObserver.disconnect();icon.remove();document.title=title;saved.forEach(({link,href,type,sizes})=>{link.href=href;link.type=type;if(sizes)link.setAttribute('sizes',sizes);document.head.appendChild(link)})};},[name,logo]);return null;
}
