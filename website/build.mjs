// Builds hodoory.com as plain static files into website/dist (Arabic at /, English at /en/).
// No framework at runtime: one CSS file, one small script, real screenshots of the product.
import {mkdirSync, rmSync, cpSync, writeFileSync, readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {content, APP, SITE, SUPPORT_EMAIL} from './content.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, 'dist');
const config = JSON.parse(readFileSync(join(ROOT, '..', '.github', 'production-public.json'), 'utf8'));
const SUPA = config.NEXT_PUBLIC_SUPABASE_URL, KEY = config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/^https:\/\/[a-z]+\.supabase\.co$/.test(SUPA) || !KEY.startsWith('sb_publishable_')) throw Error('Bad public config');

const META = JSON.parse(readFileSync(join(ROOT, '..', 'config', 'meta.json'), 'utf8')).pixel || '';

rmSync(DIST, {recursive: true, force: true});
mkdirSync(DIST, {recursive: true});
cpSync(join(ROOT, 'assets'), join(DIST, 'assets'), {recursive: true});
// Cache-busting by content hash, so a new deploy is picked up at once while files stay cached for a year.
const ver = f => createHash('sha256').update(readFileSync(join(ROOT, 'assets', f))).digest('hex').slice(0, 10);
const CSS = '/assets/site.css?v=' + ver('site.css'), JS = '/assets/site.js?v=' + ver('site.js');
const HERO = existsSync(join(ROOT, 'assets', 'img', 'hero.webp'));

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const appLink = (path = '/') => APP + path;

const icon = {
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10H9l-5 4z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5l1.2-3.6A7.8 7.8 0 1 1 8.4 18.6z"/><path d="M9.2 8.6c.3 2.6 2.2 4.6 4.8 5.2l1.1-1.3 1.9.8-.4 1.6c-3.9.4-7.6-3.1-7.5-7.2l1.5-.5.9 1.9z"/></svg>',
};
const groupIcons = ['<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/>', '<path d="M7 4h10v16H7z"/><path d="M10 9h4M10 13h4"/>', '<path d="M4 7h16v10H4z"/><circle cx="12" cy="12" r="2.5"/>', '<circle cx="9" cy="9" r="3"/><circle cx="17" cy="10" r="2.4"/><path d="M3.5 19c.8-3.3 3-5 5.5-5s4.7 1.7 5.5 5M14.5 15.2c2.6-.6 4.9.6 5.9 3.8"/>', '<path d="M12 3l7 3v5c0 4.6-3 8.1-7 10-4-1.9-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/>', '<path d="M8 3h8v18H8z"/><path d="M11 18h2"/>'];

function head(c, {title, description, path}) {
  const alt = c.lang === 'ar' ? '/en' + (path === '/' ? '/' : path) : path.replace(/^\/en/, '') || '/';
  const ar = c.lang === 'ar' ? path : alt, en = c.lang === 'ar' ? alt : path;
  const ld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'Organization', name: 'Hodoory حضوري', url: SITE, logo: SITE + '/assets/img/app-icon.png', email: SUPPORT_EMAIL},
    {'@type': 'SoftwareApplication', name: 'Hodoory حضوري', applicationCategory: 'BusinessApplication', operatingSystem: 'Web, iOS, Android', url: SITE + path, inLanguage: c.lang,
      offers: [{'@type': 'Offer', name: 'Standard', price: '699', priceCurrency: 'EGP'}, {'@type': 'Offer', name: 'Premium', price: '999', priceCurrency: 'EGP'}]}]};
  return `<!doctype html>
<html lang="${c.lang}" dir="${c.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<link rel="alternate" hreflang="ar-EG" href="${SITE}${ar}">
<link rel="alternate" hreflang="en" href="${SITE}${en}">
<link rel="alternate" hreflang="x-default" href="${SITE}${ar}">
<meta name="theme-color" content="#f5f3ec">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Hodoory حضوري">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/assets/img/og-${c.lang}.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:locale" content="${c.lang === 'ar' ? 'ar_EG' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" href="/assets/img/app-icon.png">
<link rel="apple-touch-icon" href="/assets/img/app-icon.png">
<link rel="preload" href="/assets/fonts/el-messiri-${c.lang === "ar" ? "arabic" : "latin"}-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${CSS}">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<script defer src="${JS}"></script>
</head>`;
}

function header(c) {
  const home = c.path;
  return `<a class="skip" href="#main">${c.lang === 'ar' ? 'انتقل للمحتوى' : 'Skip to content'}</a>
<header class="top" data-top>
  <div class="wrap top-in">
    <a class="brand" href="${home}" aria-label="Hodoory حضوري"><img src="/assets/img/runner.webp" width="44" height="29" alt=""><span><b>حضوري</b><small>Hodoory</small></span></a>
    <nav class="nav" id="nav" aria-label="${c.lang === 'ar' ? 'الأقسام' : 'Sections'}">
      ${c.nav.map(([h, t]) => `<a href="${h.startsWith('#') ? home + h : h}">${esc(t)}</a>`).join('')}
      <a class="lang" href="${c.other}" hreflang="${c.lang === 'ar' ? 'en' : 'ar'}" lang="${c.lang === 'ar' ? 'en' : 'ar'}" title="${esc(c.otherName)}">${esc(c.otherLabel)}</a>
    </nav>
    <a class="btn btn-gold top-cta" href="${appLink()}" data-app data-track="visit_system_top">${esc(c.visit)}</a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="nav" data-menu aria-label="${c.lang === 'ar' ? 'القايمة' : 'Menu'}">${icon.menu}</button>
  </div>
</header>`;
}

function footer(c) {
  return `<footer class="foot">
  <div class="wrap foot-in">
    <a class="brand" href="${c.path}"><img src="/assets/img/runner.webp" width="44" height="29" alt=""><span><b>حضوري</b><small>Hodoory</small></span></a>
    <nav aria-label="${c.lang === 'ar' ? 'روابط' : 'Links'}">
      <a href="${c.path}#day">${esc(c.nav[0][1])}</a><a href="${c.path}#pricing">${esc(c.nav[1][1])}</a><a href="${c.nav[3][0]}">${esc(c.nav[3][1])}</a>
      <a href="${APP}/legal/privacy/">${esc(c.footer.privacy)}</a><a href="${APP}/legal/terms/">${esc(c.footer.terms)}</a>
      <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>
    </nav>
    <p><span>© ${new Date().getFullYear()} ${esc(c.footer.rights)}</span><a href="https://transitioneg.com" rel="noopener">${esc(c.footer.by)}</a></p>
  </div>
</footer>`;
}

function chat(c) {
  const t = c.chat;
  return `<div class="chat" data-chat data-lang="${c.lang}" hidden>
  <section class="chat-panel" role="dialog" aria-modal="false" aria-labelledby="chat-title" data-chat-panel hidden>
    <header><img src="/assets/img/app-icon.webp" width="34" height="34" alt=""><div><b id="chat-title">${esc(t.title)}</b><small>${esc(t.hint)}</small></div><button type="button" class="icon-btn" data-chat-close aria-label="${esc(t.close)}">${icon.close}</button></header>
    <div class="chat-log" data-chat-log aria-live="polite"></div>
    <form class="chat-start" data-chat-start>
      <label><span>${esc(t.name)}</span><input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>
      <label><span>${esc(t.contact)}</span><input name="contact" required maxlength="160" autocomplete="tel" inputmode="email"></label>
      <label><span>${esc(t.message)}</span><textarea name="body" required minlength="2" maxlength="2000" rows="3"></textarea></label>
      <p class="form-error" data-chat-error role="alert"></p>
      <button class="btn btn-gold" type="submit">${esc(t.start)}</button>
    </form>
    <form class="chat-send" data-chat-send hidden><textarea name="body" rows="1" maxlength="2000" placeholder="${esc(t.write)}" aria-label="${esc(t.write)}" required></textarea><button class="btn btn-gold" type="submit">${esc(t.send)}</button></form>
  </section>
  <button class="chat-fab" type="button" data-chat-open aria-expanded="false">${icon.chat}<span>${esc(t.open)}</span><i data-chat-dot hidden></i></button>
</div>`;
}

function shell(c, meta, body) {
  const cfg = {pixel: META, supa: SUPA, key: KEY, app: APP, lang: c.lang, errors: c.contactPage.errors};
  return `${head(c, meta)}
<body>
${header(c)}
<main id="main">
${body}
</main>
${footer(c)}
${chat(c)}
<script id="hd-config" type="application/json">${JSON.stringify(cfg).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;
}

function home(c) {
  const sfx = c.lang === 'en' ? '-en' : ''; // English pages show the app in English.
  const L = c.live, h = c.hero;
  const heroVisual = HERO
    ? `<img class="hero-photo" src="/assets/img/hero.webp" srcset="/assets/img/hero-760.webp 760w, /assets/img/hero.webp 1280w" sizes="(max-width:1240px) 100vw, 1200px" alt="${esc(h.alt)}" width="1280" height="486" fetchpriority="high">`
    : `<div class="hero-product"><img src="/assets/img/shot-overview${sfx}.webp" alt="" width="1600" height="1011" fetchpriority="high"><img class="hero-phone" src="/assets/img/phone-myday${sfx}.webp" alt="" width="600" height="1298"></div>`;
  return `
<section class="hero${HERO ? ' has-photo' : ''}">
  <div class="wrap hero-in">
    <div class="hero-copy">
      <h1><span>${esc(h.title[0])}</span><span>${esc(h.title[1])}</span></h1>
${HERO ? '' : `      <p class="lead">${esc(h.text)}</p>
      <div class="cta-row">
        <a class="btn btn-gold btn-lg" href="${appLink()}" data-app data-track="visit_system_hero">${esc(c.visit)}</a>
        <a class="btn btn-glass btn-lg" href="${c.nav[3][0]}" data-track="contact_hero">${esc(c.contact)}</a>
      </div>`}
    </div>
    <div class="hero-visual">
      ${heroVisual}
      <ol class="live" data-live aria-label="${esc(L.label)}">
        ${L.events.map(([t, a, b]) => `<li data-at="${t}"><time>${t}</time><div><b>${esc(a)}</b><small>${esc(b)}</small></div></li>`).join('')}
      </ol>
    </div>
  </div>
  <div class="wrap">
    <div class="day-rail" data-rail aria-hidden="true">
      <div class="rail-labels"><span>08:00 · ${esc(L.start)}</span><span class="rail-now" data-now>${esc(L.label)} <b data-clock>--:--</b></span><span>17:00 · ${esc(L.end)}</span></div>
      <div class="rail-track"><i class="rail-fill" data-fill></i>${L.events.map(([t]) => `<i class="rail-dot" data-p="${pos(t)}"></i>`).join('')}<i class="rail-marker" data-marker></i></div>
    </div>
  </div>
</section>

<section class="facts" aria-label="${c.lang === 'ar' ? 'ليه حضوري' : 'Why Hodoory'}">
  <div class="wrap facts-in">${c.facts.map(([a, b]) => `<div><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join('')}</div>
</section>

<section class="pain" aria-labelledby="pain-title">
  <div class="wrap">
    <h2 id="pain-title">${esc(c.pain.title)}</h2>
    <div class="pain-table" role="table">
      <div class="pain-row pain-head" role="row"><span role="columnheader">${esc(c.pain.before)}</span><span role="columnheader">${esc(c.pain.after)}</span></div>
      ${c.pain.rows.map(([a, b]) => `<div class="pain-row" role="row"><span role="cell" class="was">${esc(a)}</span><span role="cell" class="now">${icon.check}${esc(b)}</span></div>`).join('')}
    </div>
  </div>
</section>

<section class="day" id="day" aria-labelledby="day-title">
  <div class="wrap">
    <div class="sec-head"><h2 id="day-title">${esc(c.day.title)}</h2><p>${esc(c.day.text)}</p></div>
    <div class="day-grid">
      <div class="day-stage" aria-hidden="true">
        <div class="frame">
          <div class="frame-bar"><i></i><i></i><i></i><span>app.hodoory.com</span></div>
          <div class="frame-shots">${c.day.steps.map((s, i) => `<img src="/assets/img/shot-${s.img}${sfx}.webp" alt="" width="1600" height="1011" loading="lazy" data-shot="${i}"${i ? '' : ' class="on"'}>`).join('')}</div>
        </div>
        <div class="stage-phone">${c.day.steps.map((s, i) => s.phone ? `<img src="/assets/img/phone-${s.phone}${sfx}.webp" alt="" width="600" height="1298" loading="lazy" data-phone="${i}"${i ? '' : ' class="on"'}>` : '').join('')}</div>
      </div>
      <ol class="day-steps">
        ${c.day.steps.map((s, i) => `<li class="step${i ? '' : ' on'}" data-step="${i}">
          <span class="when">${esc(s.when)}</span>
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.text)}</p>
          <ul>${s.points.map(p => `<li>${icon.check}<span>${esc(p)}</span></li>`).join('')}</ul>
          <img class="step-shot" src="/assets/img/shot-${s.img}${sfx}.webp" alt="${esc(s.title)}" width="1600" height="1011" loading="lazy">
        </li>`).join('')}
      </ol>
    </div>
  </div>
</section>

<section class="all" aria-labelledby="all-title">
  <div class="wrap">
    <h2 id="all-title">${esc(c.all.title)}</h2>
    <div class="all-grid">${c.all.groups.map(([g, items], i) => `<div class="group"><h3><svg viewBox="0 0 24 24" aria-hidden="true">${groupIcons[i]}</svg>${esc(g)}</h3><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>
  </div>
</section>

<section class="roles" aria-labelledby="roles-title">
  <div class="wrap roles-in">
    <h2 id="roles-title">${esc(c.roles.title)}</h2>
    <ol class="role-list">${c.roles.items.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join('')}</ol>
  </div>
</section>

<section class="trust" aria-labelledby="trust-title">
  <div class="wrap">
    <h2 id="trust-title">${esc(c.trust.title)}</h2>
    <dl class="trust-grid">${c.trust.items.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
  </div>
</section>

<section class="pricing" id="pricing" aria-labelledby="pricing-title">
  <div class="wrap">
    <div class="sec-head"><h2 id="pricing-title">${esc(c.pricing.title)}</h2><p>${esc(c.pricing.text)}</p></div>
    <div class="plans">${c.pricing.plans.map(p => `<article class="plan${p.featured ? ' featured' : ''}">
      <header><h3>${p.name}</h3><span>${esc(p.tag)}</span></header>
      <p class="price"><b>${p.price}</b><span>${esc(c.pricing.month)}</span></p>
      <p class="trial">${esc(c.pricing.trial)}</p>
      <a class="btn ${p.featured ? 'btn-gold' : 'btn-glass'}" href="${appLink()}" data-app data-track="start_${p.name.toLowerCase()}">${esc(c.pricing.start)}</a>
      <ul>${p.items.map(x => `<li>${icon.check}<span>${esc(x)}</span></li>`).join('')}</ul>
    </article>`).join('')}</div>
    <p class="more"><a href="${c.nav[3][0]}">${esc(c.pricing.more)}</a></p>
  </div>
</section>

<section class="faq" id="faq" aria-labelledby="faq-title">
  <div class="wrap faq-in">
    <h2 id="faq-title">${esc(c.faq.title)}</h2>
    <div class="faq-list">${c.faq.items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
  </div>
</section>

<section class="final">
  <div class="wrap final-in">
    <img src="/assets/img/runner.webp" width="120" height="79" alt="">
    <h2>${esc(c.final.title)}</h2>
    <p>${esc(c.final.text)}</p>
    <div class="cta-row"><a class="btn btn-gold btn-lg" href="${appLink()}" data-app data-track="visit_system_final">${esc(c.visit)}</a><a class="btn btn-glass btn-lg" href="${c.nav[3][0]}" data-track="contact_final">${esc(c.contact)}</a></div>
  </div>
</section>`;
}

function pos(t) { const [h, m] = t.split(':').map(Number); return Math.max(0, Math.min(1, ((h * 60 + m) - 480) / 540)).toFixed(3); }

function contactBody(c) {
  const t = c.contactPage;
  return `<section class="contact">
  <div class="wrap contact-in">
    <div class="contact-copy">
      <h1>${esc(t.title)}</h1>
      <p class="lead">${esc(t.text)}</p>
      <p class="other">${esc(t.other)}</p>
      <ul class="direct">
        <li><button type="button" class="btn btn-glass" data-chat-trigger>${icon.chat}${esc(c.chat.start)}</button></li>
        <li><a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></li>
      </ul>
    </div>
    <form class="contact-form" data-contact novalidate>
      <div class="two"><label><span>${esc(t.name)}</span><input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>
      <label><span>${esc(t.company)}</span><input name="company" maxlength="120" autocomplete="organization"></label></div>
      <div class="two"><label><span>${esc(t.phone)}</span><input name="phone" required type="tel" inputmode="tel" maxlength="20" autocomplete="tel" dir="ltr"></label>
      <label><span>${esc(t.email)}</span><input name="email" type="email" maxlength="160" autocomplete="email" dir="ltr"></label></div>
      <fieldset><legend>${esc(t.size)}</legend><div class="sizes">${t.sizes.map((s, i) => `<label><input type="radio" name="size" value="${esc(s)}"${i === 1 ? ' checked' : ''}><span>${esc(s)}</span></label>`).join('')}</div></fieldset>
      <label><span>${esc(t.message)}</span><textarea name="message" required minlength="2" maxlength="1500" rows="5"></textarea></label>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <p class="form-error" role="alert" data-error></p>
      <button class="btn btn-gold btn-lg" type="submit" data-label="${esc(t.send)}" data-busy="${esc(t.sending)}">${esc(t.send)}</button>
      <p class="form-done" role="status" data-done hidden>${esc(t.done)}</p>
    </form>
  </div>
</section>`;
}

function notFound(c) {
  return `<section class="nf"><div class="wrap"><h1>${esc(c.notFound.title)}</h1><p class="lead">${esc(c.notFound.text)}</p><a class="btn btn-gold" href="${c.path}">${esc(c.notFound.back)}</a></div></section>`;
}

const pages = [];
for (const c of Object.values(content)) {
  const base = c.path;
  pages.push([base + 'index.html', shell(c, {title: c.title, description: c.description, path: base}, home(c)), base]);
  pages.push([base + 'contact/index.html', shell(c, {title: c.contactPage.title + ' | Hodoory', description: c.contactPage.text, path: base + 'contact/'}, contactBody(c)), base + 'contact/']);
}
pages.push(['404.html', shell(content.ar, {title: content.ar.notFound.title + ' | حضوري', description: content.ar.description, path: '/404.html'}, notFound(content.ar)), null]);
for (const [file, html] of pages) { const out = join(DIST, file); mkdirSync(dirname(out), {recursive: true}); writeFileSync(out, html); }

const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages.filter(p => p[2]).map(([, , path]) => { const ar = path.replace(/^\/en/, '') || '/', en = path.startsWith('/en') ? path : '/en' + path; return `<url><loc>${SITE}${path}</loc><lastmod>${today}</lastmod><xhtml:link rel="alternate" hreflang="ar-EG" href="${SITE}${ar}"/><xhtml:link rel="alternate" hreflang="en" href="${SITE}${en}"/></url>`; }).join('\n')}
</urlset>
`);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`);

// Analytics dashboard (hodoory.com/admin): static page that reads the hodoory_an_* functions as the signed-in owner.
{
  const A = join(ROOT, 'admin'), OUT = join(DIST, 'admin'); mkdirSync(OUT, {recursive: true});
  const h = f => createHash('sha256').update(readFileSync(join(A, f))).digest('hex').slice(0, 10);
  for (const f of ['admin.js', 'admin.css', 'supabase.js']) cpSync(join(A, f), join(OUT, f));
  cpSync(join(A, 'htaccess'), join(OUT, '.htaccess'));
  const html = readFileSync(join(A, 'index.html'), 'utf8').replace('__V_CSS__', h('admin.css')).replace('__V_JS__', h('admin.js')).replace('__V_SB__', h('supabase.js'))
    .replace('__CONFIG__', JSON.stringify({supa: SUPA, key: KEY}).replace(/</g, '\\u003c'));
  writeFileSync(join(OUT, 'index.html'), html);
}
cpSync(join(ROOT, '..', 'public', 'favicon.ico'), join(DIST, 'favicon.ico'));
cpSync(join(ROOT, 'htaccess'), join(DIST, '.htaccess'));
console.log('Built ' + pages.length + ' pages into website/dist' + (HERO ? ' (with hero photo)' : ' (product hero until the photo arrives)'));
