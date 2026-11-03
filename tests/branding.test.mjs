import{test}from'node:test';import assert from'node:assert/strict';
import{brandIdentity,companyFavicon,BRAND_ASSETS}from'../lib/branding.ts';
test('a renamed company never inherits a Hodoory logo, caption or favicon',()=>{const b=brandIdentity('NOVA');assert.equal(b.platform,false);assert.equal(b.image,'');assert.equal(b.initial,'N');assert(!companyFavicon('NOVA').includes('hodoory'));});
test('a company logo overrides the default brand even before the company is renamed',()=>{const logo='https://example.invalid/logo.png';assert.equal(brandIdentity('حضوري',logo).image,logo);assert.equal(brandIdentity('حضوري',logo).platform,false);assert.equal(companyFavicon('حضوري',logo),logo);assert.equal(companyFavicon('حضوري'),BRAND_ASSETS.favicon);});
test('company initials cannot inject SVG into the tab icon',()=>{const svg=decodeURIComponent(companyFavicon('<name>').split(',')[1]);assert(svg.includes('&lt;'));assert(!svg.includes('<name>'));});
