/* hodoory.com: header, live Cairo working day, feature swapper, contact form, support chat, own analytics. */
(() => {
  'use strict';
  const cfg = JSON.parse(document.getElementById('hd-config').textContent);
  const ar = cfg.lang === 'ar';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const store = {get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- analytics (same `track` endpoint as the app, site = web) ---------- */
  const T = {on: false, q: [], sent: 0, scroll: 0, active: 0, last: Date.now(), visible: true, dirty: false, lastDur: 0, sid: '', vid: '', isNew: false};
  const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
  const uuid = () => { const h = rid(16); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`; };
  const endpoint = cfg.supa + '/functions/v1/track';
  function track(t, n, m, force) {
    if (!T.on) return;
    const e = {t, p: location.pathname.slice(0, 200)}; if (n) e.n = String(n).slice(0, 80); if (m) e.m = m;
    T.q.push(e); if (T.q.length >= 20 || force) flush();
  }
  function tick() { const now = Date.now(); if (T.visible) T.active += Math.min(now - T.last, 60000); T.last = now; }
  function flush(final) {
    if (!T.on) return; tick();
    const dur = Math.round(T.active / 1000);
    if (T.sent && !T.q.length && !T.dirty && !(final && dur > T.lastDur)) return;
    T.lastDur = dur; T.dirty = false;
    const p = {sid: T.sid, vid: T.vid, site: 'web', ev: T.q.splice(0, 40), scroll: T.scroll, dur};
    if (!T.sent) {
      const q = new URLSearchParams(location.search);
      let ref = document.referrer || '', host = ''; try { host = ref ? new URL(ref).hostname : ''; } catch {}
      if (host === location.hostname) { ref = ''; host = ''; }
      const click = ['fbclid', 'ttclid', 'ScCid', 'gclid', 'gbraid', 'wbraid'].find(k => q.get(k));
      Object.assign(p, {isNew: T.isNew, ref: ref.slice(0, 300), refHost: host, landing: (location.pathname + location.search).slice(0, 300), lang: navigator.language || '',
        utm: {source: q.get('utm_source') || '', medium: q.get('utm_medium') || '', campaign: q.get('utm_campaign') || '', content: q.get('utm_content') || '', term: q.get('utm_term') || ''}},
        click ? {click: {type: click, id: (q.get(click) || '').slice(0, 200)}} : {});
    }
    const body = JSON.stringify(p); T.sent = 1;
    try { if (!(navigator.sendBeacon && navigator.sendBeacon(endpoint, new Blob([body], {type: 'text/plain'})))) fetch(endpoint, {method: 'POST', body, keepalive: true, mode: 'cors', headers: {'content-type': 'text/plain'}}).catch(() => {}); } catch {}
  }
  function startTracking() {
    if (!window.__hdTrackTest && (navigator.webdriver || /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname))) return;
    if (store.get('hodoory-staff') === '1') return;
    T.on = true;
    T.vid = store.get('hodoory-vid') || '';
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(T.vid)) { T.vid = 'v' + rid(10); store.set('hodoory-vid', T.vid); T.isNew = true; }
    const q = new URLSearchParams(location.search), now = Date.now();
    let s = null; try { s = JSON.parse(sessionStorage.getItem('hodoory-visit') || 'null'); } catch {}
    const fresh = !s || now - s.last > 30 * 60000 || (q.get('utm_source') && q.get('utm_source') !== s.src);
    if (fresh) s = {id: uuid(), last: now, src: q.get('utm_source') || ''}; else T.sent = 1;
    s.last = now; T.sid = s.id; try { sessionStorage.setItem('hodoory-visit', JSON.stringify(s)); } catch {}
    T.visible = document.visibilityState === 'visible';
    document.addEventListener('click', ev => {
      const el = ev.target.closest && ev.target.closest('a,button,[data-track]'); if (!el || el.closest('[data-notrack]')) return;
      const h = (el.getAttribute('href') || '').toLowerCase();
      const name = el.getAttribute('data-track') || (/wa\.me/.test(h) ? 'whatsapp' : /^mailto:/.test(h) ? 'email' : /app\.hodoory\.com/.test(h) ? 'visit_system' : el.tagName === 'A' ? 'link' : 'button');
      track('click', name, {x: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50)});
    }, true);
    addEventListener('scroll', () => { const h = document.documentElement, sc = Math.min(100, Math.round((scrollY + innerHeight) / Math.max(h.scrollHeight, 1) * 100)); if (sc > T.scroll) { T.scroll = sc; T.dirty = true; } }, {passive: true});
    document.addEventListener('visibilitychange', () => { tick(); T.visible = document.visibilityState === 'visible'; if (!T.visible) flush(true); });
    addEventListener('pagehide', () => flush(true));
    track('page'); setTimeout(() => flush(), 1500);
    setInterval(() => { if (T.q.length || T.dirty) flush(); }, 15000);
    // Pricing seen = interest.
    const pr = $('#pricing');
    if (pr && 'IntersectionObserver' in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { track('view', 'plans'); meta('ViewContent', {content_name: 'pricing'}); io.disconnect(); } }, {threshold: .35}); io.observe(pr); }
  }
  /* ---------- Meta Pixel + Conversions API: same visitors as our analytics, each event sent twice with one id (Meta keeps one) ---------- */
  let fbReady = false;
  const cookie = n => { const m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : ''; };
  function meta(name, data, user) {
    try {
      if (!T.on || !/^\d{10,20}$/.test(cfg.pixel || '')) return;
      if (!fbReady) {
        fbReady = true;
        if (!window.fbq) {
          const n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
          window._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
          const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.appendChild(s);
        }
        window.fbq.disablePushState = true;
        window.fbq('set', 'autoConfig', false, cfg.pixel); // no automatic button or form collection
        window.fbq('init', cfg.pixel);
      }
      const id = uuid();
      window.fbq('track', name, data || {}, {eventID: id});
      const send = () => {
        let fbc = cookie('_fbc'); const c = new URLSearchParams(location.search).get('fbclid'); if (!fbc && c) fbc = 'fb.1.' + Date.now() + '.' + c;
        const body = JSON.stringify({event: name, event_id: id, url: location.origin + location.pathname, fbp: cookie('_fbp'), fbc, data: data || {}, user: user || {}}), url = cfg.supa + '/functions/v1/meta-events';
        if (!(navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], {type: 'text/plain'})))) fetch(url, {method: 'POST', body, keepalive: true, headers: {'content-type': 'text/plain'}}).catch(() => {});
      };
      if (cookie('_fbp')) send(); else setTimeout(send, 900);
    } catch {}
  }
  startTracking();
  meta('PageView');

  // Links to the app carry the visitor id, so a signup can be traced back to the ad that brought it.
  function appLinks() {
    const vid = store.get('hodoory-vid'); if (!vid) return;
    const q = new URLSearchParams(location.search), keep = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid'];
    $$('a[data-app]').forEach(a => { try { const u = new URL(a.href); u.searchParams.set('hd_vid', vid); keep.forEach(k => q.get(k) && u.searchParams.set(k, q.get(k))); a.href = u.toString(); } catch {} });
  }
  appLinks();

  /* ---------- header ---------- */
  const top = $('[data-top]'), menu = $('[data-menu]'), nav = $('#nav');
  const onScroll = () => top.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, {passive: true}); onScroll();
  function setMenu(open) { nav.classList.toggle('open', open); top.classList.toggle('menu-open', open); menu.setAttribute('aria-expanded', String(open)); }
  menu && menu.addEventListener('click', () => setMenu(nav.classList.contains('open') ? false : true));
  nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  document.addEventListener('click', e => { if (nav.classList.contains('open') && !e.target.closest('#nav,[data-menu]')) setMenu(false); });

  /* ---------- live working day in Cairo ---------- */
  const live = $('[data-live]');
  if (live) {
    const fmt = new Intl.DateTimeFormat('en-GB', {timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false});
    const items = $$('li', live), mins = items.map(li => { const [h, m] = li.dataset.at.split(':').map(Number); return h * 60 + m; });
    const dots = $$('.rail-dot'), fill = $('[data-fill]'), marker = $('[data-marker]'), clock = $('[data-clock]');
    dots.forEach(d => { d.style.insetInlineStart = (Number(d.dataset.p) * 100) + '%'; });
    // Before the day starts (or on a visitor's first second) the story plays once, so the ribbon is never empty.
    let demo = reduce ? -1 : 0;
    function paint() {
      const [h, m] = fmt.format(new Date()).split(':').map(Number), real = h * 60 + m;
      clock.textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
      // Outside working hours the ribbon shows the finished day.
      const target = real >= 480 && real <= 1020 ? Math.max(real, 540) : 1020;
      let now = target;
      if (demo >= 0) { now = 480 + demo; demo += 18; if (now >= target) { now = target; demo = -1; } }
      const p = Math.max(0, Math.min(1, (now - 480) / 540));
      fill.style.width = (p * 100) + '%'; marker.style.insetInlineStart = (p * 100) + '%';
      let cur = -1; mins.forEach((t, i) => { if (t <= now) cur = i; });
      items.forEach((li, i) => { li.classList.toggle('past', i < cur); li.classList.toggle('current', i === cur); });
      dots.forEach((d, i) => d.classList.toggle('hit', i <= cur));
      if (demo >= 0) setTimeout(paint, 60);
    }
    paint(); setInterval(() => { if (demo < 0) paint(); }, 30000);
  }

  /* ---------- the working day: swap the product screen with the step being read ---------- */
  const steps = $$('[data-step]');
  if (steps.length && 'IntersectionObserver' in window) {
    const shots = $$('[data-shot]'), phones = $$('[data-phone]'), phoneBox = $('.stage-phone');
    let active = 0;
    const show = i => {
      if (i === active) return; active = i;
      steps.forEach((s, k) => s.classList.toggle('on', k === i));
      shots.forEach(s => s.classList.toggle('on', Number(s.dataset.shot) === i));
      let hasPhone = false; phones.forEach(p => { const on = Number(p.dataset.phone) === i; p.classList.toggle('on', on); hasPhone = hasPhone || on; });
      phoneBox && phoneBox.classList.toggle('off', !hasPhone);
      track('view', 'feature_' + i);
    };
    const io = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting) show(Number(e.target.dataset.step)); }); }, {rootMargin: '-45% 0px -45% 0px'});
    steps.forEach(s => io.observe(s));
  }

  /* ---------- Supabase RPC (anon) ---------- */
  // A server that never answers must not leave a button on "sending" forever: stop after 20 seconds (headers and body).
  async function rpc(name, args) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(cfg.supa + '/rest/v1/rpc/' + name, {method: 'POST', signal: stop.signal, headers: {'content-type': 'application/json', apikey: cfg.key, authorization: 'Bearer ' + cfg.key}, body: JSON.stringify(args)});
      const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch {}
      if (!r.ok) { const msg = (data && (data.message || data.hint || data.code)) || String(r.status); throw new Error(msg); }
      return data;
    } catch (x) { throw stop.signal.aborted ? new Error('TIMEOUT') : x; }
    finally { clearTimeout(timer); }
  }
  const codeOf = err => { const m = String(err && err.message || '').match(/[A-Z][A-Z_]{3,}/); return m ? m[0] : ''; };
  const errText = code => cfg.errors[code] || cfg.errors.default;
  const contactSplit = v => { v = (v || '').trim(); return /@/.test(v) ? {email: v} : {phone: v.replace(/[^\d+]/g, '')}; };

  /* ---------- contact form: lands in the support desk as a visitor conversation ---------- */
  const form = $('[data-contact]');
  if (form) {
    const err = $('[data-error]', form), done = $('[data-done]', form), btn = $('button[type=submit]', form);
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      const d = Object.fromEntries(new FormData(form));
      if (d.website) return; // bots fill hidden fields
      if ((d.name || '').trim().length < 2) { err.textContent = errText('NAME_REQUIRED'); form.name.focus(); return; }
      const phone = (d.phone || '').replace(/[^\d+]/g, '');
      if (phone.replace(/\D/g, '').length < 7) { err.textContent = errText('INVALID_PHONE'); form.phone.focus(); return; }
      if ((d.message || '').trim().length < 2) { err.textContent = errText('INVALID_MESSAGE'); form.message.focus(); return; }
      const lines = [d.message.trim()];
      if ((d.company || '').trim()) lines.push((ar ? 'الشركة: ' : 'Company: ') + d.company.trim());
      if (d.size) lines.push((ar ? 'عدد الموظفين: ' : 'Employees: ') + d.size);
      lines.push(ar ? '(من فورم التواصل في الموقع)' : '(website contact form)');
      btn.disabled = true; btn.textContent = btn.dataset.busy;
      try {
        await rpc('hodoory_chat_start', {p: {name: d.name.trim(), phone, email: (d.email || '').trim() || null, body: lines.join('\n').slice(0, 2000), lang: cfg.lang, page: location.pathname, vid: T.vid || store.get('hodoory-vid') || null}});
        form.reset(); $$('input,textarea,fieldset,button', form).forEach(x => { if (x !== btn) x.disabled = true; });
        btn.hidden = true; done.hidden = false; done.focus && done.setAttribute('tabindex', '-1'); done.focus();
        track('contact_submit', 'contact_form', undefined, true); meta('Lead', {content_name: 'contact_form'}, {email: (d.email || '').trim(), phone});
      } catch (x) { err.textContent = errText(codeOf(x)); btn.disabled = false; btn.textContent = btn.dataset.label; }
    });
  }

  /* ---------- support chat ---------- */
  const chat = $('[data-chat]');
  if (chat) {
    chat.hidden = false;
    const panel = $('[data-chat-panel]', chat), fab = $('[data-chat-open]', chat), log = $('[data-chat-log]', chat), startF = $('[data-chat-start]', chat), sendF = $('[data-chat-send]', chat), cerr = $('[data-chat-error]', chat), dot = $('[data-chat-dot]', chat);
    const KEY = 'hodoory-chat';
    let saved = null; try { saved = JSON.parse(store.get(KEY) || 'null'); if (!saved || !saved.id || !saved.token) saved = null; } catch {}
    let after = 0, msgs = [], open = false, timer = 0, n = 0, busy = false;
    const time = at => { try { return new Date(at).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', {hour: 'numeric', minute: '2-digit'}); } catch { return ''; } };
    function render() {
      log.textContent = '';
      msgs.forEach(m => { const b = document.createElement('div'); b.className = 'msg ' + (m.from === 'visitor' ? 'me' : 'them'); b.textContent = m.body; const s = document.createElement('small'); s.textContent = time(m.at); b.appendChild(s); log.appendChild(b); });
      log.scrollTop = log.scrollHeight;
      startF.hidden = !!saved; sendF.hidden = !saved;
      const unread = saved ? msgs.filter(m => m.from === 'staff' && m.id > (saved.seen || 0)).length : 0;
      if (open && saved && msgs.length) { const topId = msgs[msgs.length - 1].id; if (topId > (saved.seen || 0)) { saved.seen = topId; store.set(KEY, JSON.stringify(saved)); } }
      dot.hidden = open || !unread;
    }
    function merge(items) { if (!items || !items.length) return; const ids = new Set(msgs.map(m => m.id)); items.forEach(m => { if (!ids.has(m.id)) msgs.push(m); }); after = Math.max(after, ...msgs.map(m => m.id)); render(); }
    async function poll() {
      if (!saved) return;
      try { const d = await rpc('hodoory_chat_poll', {p_id: saved.id, p_token: saved.token, p_after: after}); merge(d && d.messages); }
      catch (x) { if (codeOf(x) === 'NOT_FOUND') { saved = null; store.set(KEY, null); msgs = []; after = 0; render(); } }
    }
    function loop() { clearInterval(timer); if (!saved) return; timer = setInterval(() => { n++; if (document.visibilityState === 'visible' && (open || n % 11 === 0)) poll(); }, 4000); }
    function setOpen(v) {
      open = v; panel.hidden = !v; fab.setAttribute('aria-expanded', String(v));
      if (v) { track('chat_open', undefined, undefined, true); render(); poll(); const f = saved ? $('textarea', sendF) : $('input', startF); setTimeout(() => f && f.focus(), 30); }
      else fab.focus();
    }
    fab.addEventListener('click', () => setOpen(!open));
    $('[data-chat-close]', chat).addEventListener('click', () => setOpen(false));
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
    startF.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return; cerr.textContent = '';
      const d = Object.fromEntries(new FormData(startF)), c = contactSplit(d.contact);
      busy = true;
      try {
        const r = await rpc('hodoory_chat_start', {p: Object.assign({name: (d.name || '').trim(), body: (d.body || '').trim(), lang: cfg.lang, page: location.pathname, vid: T.vid || store.get('hodoory-vid') || null}, c)});
        saved = {id: r.id, token: r.token, seen: 0}; store.set(KEY, JSON.stringify(saved)); msgs = []; after = 0;
        merge(r.chat && r.chat.messages); render(); loop(); startF.reset();
        track('chat_start', undefined, undefined, true); meta('Lead', {content_name: 'support_chat'}, c);
        $('textarea', sendF).focus();
      } catch (x) { const code = codeOf(x); cerr.textContent = code === 'CONTACT_REQUIRED' ? errText('INVALID_PHONE') : errText(code); }
      finally { busy = false; }
    });
    const ta = $('textarea', sendF);
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendF.requestSubmit(); } });
    sendF.addEventListener('submit', async e => {
      e.preventDefault(); const body = ta.value.trim(); if (!body || busy || !saved) return; busy = true;
      try { await rpc('hodoory_chat_send', {p_id: saved.id, p_token: saved.token, p_body: body}); ta.value = ''; await poll(); }
      catch (x) { const s = document.createElement('div'); s.className = 'msg them'; s.textContent = errText(codeOf(x)); log.appendChild(s); }
      finally { busy = false; }
    });
    render(); if (saved) { poll(); loop(); }
    $$('[data-chat-trigger]').forEach(x => x.addEventListener('click', () => setOpen(true)));
    // Opening /?chat=1 (e.g. from an ad) opens the chat.
    if (/[?&]chat=1\b/.test(location.search)) setOpen(true);
  }
})();
