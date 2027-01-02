/* hodoory.com/admin — analytics dashboard (website + system), the same idea as Dawami's /admin. */
(function () {
"use strict";
const CFG = JSON.parse(document.getElementById("hd-admin").textContent);
const sb = window.supabase.createClient(CFG.supa, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, storageKey: "hodoory-admin-auth", lock: (n, t, fn) => fn()}});
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const TZ = "Africa/Cairo";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const num = n => Number(n || 0).toLocaleString("en-US");
const egp = n => Number(n || 0).toLocaleString("en-US", {maximumFractionDigits: 2}) + " ج.م";
const pct = (a, b) => b ? Math.round(a * 100 / b) : 0;
const dayStr = d => new Intl.DateTimeFormat("en-CA", {timeZone: TZ}).format(d);
const fDT = s => s ? new Intl.DateTimeFormat("ar-EG-u-nu-latn", {timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit"}).format(new Date(s)) : "—";
const fD = s => s ? new Intl.DateTimeFormat("ar-EG-u-nu-latn", {timeZone: TZ, day: "numeric", month: "short", year: "numeric"}).format(new Date(s)) : "—";
const fT = s => new Intl.DateTimeFormat("en-GB", {timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit"}).format(new Date(s));
const dur = s => { s = Number(s || 0); if (s < 60) return s + " ث"; const m = Math.floor(s / 60); return m < 60 ? m + " د" + (s % 60 ? " " + (s % 60) + " ث" : "") : Math.floor(m / 60) + " س " + (m % 60) + " د"; };
let regionName = null; try { regionName = new Intl.DisplayNames(["ar"], {type: "region"}); } catch (e) {}
const SHORT = {EG: "مصر", SA: "السعودية", AE: "الإمارات", KW: "الكويت", QA: "قطر", BH: "البحرين", OM: "عُمان", JO: "الأردن", US: "أمريكا", GB: "بريطانيا"};
const country = c => !c ? "غير معروف" : (SHORT[c] || (regionName && regionName.of(c)) || c);
const SRC = {
  facebook_ads: "إعلان فيسبوك", instagram_ads: "إعلان إنستجرام", tiktok_ads: "إعلان تيك توك", snapchat_ads: "إعلان سناب شات", google_ads: "إعلان جوجل", campaign: "حملة (رابط UTM)",
  google_search: "بحث جوجل", search: "بحث (بينج/غيره)", facebook: "فيسبوك", instagram: "إنستجرام", tiktok: "تيك توك", snapchat: "سناب شات", youtube: "يوتيوب", linkedin: "لينكدإن",
  x: "X (تويتر)", whatsapp: "واتساب", hodoory: "من موقع حضوري", referral: "مواقع أخرى", google: "جوجل",
  facebook_link: "لينك من فيسبوك (مش إعلان)", instagram_link: "لينك من إنستجرام (مش إعلان)", tiktok_link: "لينك من تيك توك (مش إعلان)", snapchat_link: "لينك من سناب (مش إعلان)",
  returning: "زائر رجع تاني", link: "لينك اتبعتله (واتساب/رسالة) أو كتب الرابط"
};
const src = k => SRC[k] || k || "—";
const CLICK = {visit_system_top: "«زور السيستم» فوق", visit_system_hero: "«زور السيستم» في أول الصفحة", visit_system_final: "«زور السيستم» آخر الصفحة", visit_system: "لينك للسيستم",
  contact_hero: "«تواصل معنا»", contact_final: "«تواصل معنا» آخر الصفحة", start_standard: "«ابدأ» باقة Standard", start_premium: "«ابدأ» باقة Premium", whatsapp: "واتساب", email: "إيميل", link: "روابط تانية", button: "زراير تانية"};
const VIEW = {login: "فتح الدخول", register: "فتح التسجيل", plans: "شاف الأسعار", reset: "استعادة كلمة المرور"};
const TYP = {click: "ضغط", view: "فتح", chat_open: "فتح الدعم", chat_start: "بدأ محادثة دعم", contact_submit: "بعت فورم التواصل", tour: "جرّب الجولة", signup_start: "بدأ التسجيل والدفع", login: "سجّل دخول", page: "فتح صفحة"};
const actLabel = a => a.t === "click" ? (CLICK[a.k] || a.k || "ضغط") : a.t === "view" ? (a.k === "plans" && false ? "" : (VIEW[a.k] || "فتح " + (a.k || ""))) : (TYP[a.t] || a.t);
const DEV = {mobile: "موبايل", desktop: "كمبيوتر", tablet: "تابلت"};
const ST = {trial: "فترة البداية", active: "نشط", cancelled: "ملغي", expired: "منتهي", special: "خاصة", pending_verification: "مستني التحقق"};
const PLAN = p => p === "premium" ? "Premium" : "Standard";
const toast = m => { const t = $("#toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), 2600); };
const S = {view: "home", days: 7, from: null, to: null, visits: {q: "", off: 0}, busy: false, me: null};

function setRange(days) { S.days = days; const to = new Date(); S.to = dayStr(to); S.from = dayStr(new Date(to.getTime() - (days - 1) * 864e5)); $("#fromD").value = S.from; $("#toD").value = S.to; $$("#ranges button").forEach(b => b.classList.toggle("on", +b.dataset.r === days)); }
async function rpc(n, a) { const {data, error} = await sb.rpc(n, a || {}); if (error) throw error; return data; }

/* ---------- charts ---------- */
function areaChart(rows, series, opt = {}) {
  const W = 800, H = opt.h || 220, P = {l: 40, r: 10, t: 14, b: 26}; if (!rows.length) return '<p class="empty">مفيش بيانات</p>';
  const max = Math.max(1, ...rows.flatMap(r => series.map(s => +r[s.k] || 0))); const n = rows.length;
  const x = i => n === 1 ? (W + P.l - P.r) / 2 : P.l + i * (W - P.l - P.r) / (n - 1), y = v => H - P.b - (v / max) * (H - P.t - P.b);
  let g = ""; for (let i = 0; i <= 4; i++) { const v = Math.round(max * i / 4), yy = y(v); g += `<line x1="${P.l}" x2="${W - P.r}" y1="${yy}" y2="${yy}" stroke="#ece5d3"/><text x="${P.l - 8}" y="${yy + 4}" font-size="11" fill="#8b9094" text-anchor="end">${v}</text>`; }
  const step = Math.max(1, Math.ceil(n / 8)); let xl = ""; rows.forEach((r, i) => { if (i % step === 0 || i === n - 1) xl += `<text x="${x(i)}" y="${H - 6}" font-size="11" fill="#8b9094" text-anchor="middle">${esc(String(r.d).slice(5, 10).replace("-", "/"))}</text>`; });
  let paths = ""; series.forEach((s, si) => {
    const pts = rows.map((r, i) => [x(i), y(+r[s.k] || 0)]); const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    if (si === 0) paths += `<path d="${line} L${x(n - 1)} ${H - P.b} L${x(0)} ${H - P.b} Z" fill="url(#ga)"/>`;
    paths += `<path d="${line}" fill="none" stroke="${s.c}" stroke-width="${si ? 2 : 3}" stroke-linejoin="round" ${si ? 'stroke-dasharray="5 4"' : ''}/>`;
    pts.forEach((p, i) => { paths += `<circle cx="${p[0]}" cy="${p[1]}" r="${n > 40 ? 2 : 3.5}" fill="${s.c}"><title>${esc(rows[i].d)}: ${num(rows[i][s.k])} ${esc(s.l)}</title></circle>`; });
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.label || "رسم بياني")}"><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6cf8a" stop-opacity=".6"/><stop offset="1" stop-color="#e6cf8a" stop-opacity="0"/></linearGradient></defs>${g}${xl}${paths}</svg></div>` +
    (series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.c}"></i>${esc(s.l)}</span>`).join("")}</div>` : "");
}
function barsList(items, lab, opt = {}) {
  if (!items || !items.length) return '<p class="empty">مفيش بيانات لسه</p>'; const max = Math.max(1, ...items.map(i => +i.n || 0));
  return `<div class="bars">${items.slice(0, opt.limit || 10).map(i => `<div class="r"><span title="${esc(lab(i))}">${esc(lab(i))}</span><div class="t"><i style="width:${Math.max(2, (+i.n || 0) * 100 / max)}%"></i></div><span class="n">${num(i.n)}</span></div>`).join("")}</div>`;
}
function funnel(steps) { const top = Math.max(1, steps[0].n); return `<div class="funnel">${steps.map((s, i) => `<div class="s"><span>${esc(s.l)}</span><div class="t"><i style="width:${Math.max(4, s.n * 100 / top)}%">${num(s.n)}</i></div><span class="p">${i ? pct(s.n, steps[i - 1].n) + "% من اللي قبلها" : "100%"}</span></div>`).join("")}</div>`; }
function kpi(l, v, prev, fmt = num) {
  let d = ""; if (prev != null) { const ch = prev ? Math.round((v - prev) * 100 / prev) : (v ? 100 : 0); d = `<small class="${ch > 0 ? "up" : ch < 0 ? "down" : "flat"}">${ch > 0 ? "▲" : ch < 0 ? "▼" : "●"} ${Math.abs(ch)}% عن الفترة اللي قبلها</small>`; }
  return `<div class="kpi"><span>${esc(l)}</span><b>${fmt(v)}</b>${d}</div>`;
}
function hours(h) { const m = {}; (h || []).forEach(x => m[x.h] = x.n); const max = Math.max(1, ...Object.values(m)); let a = "", l = ""; for (let i = 0; i < 24; i++) { a += `<i style="height:${Math.max(2, (m[i] || 0) * 100 / max)}%" title="${i}:00 · ${m[i] || 0} زيارة"></i>`; l += `<span>${i % 3 === 0 ? i : ""}</span>`; } return `<div class="hours">${a}</div><div class="hours-l">${l}</div>`; }

/* ---------- tour closed by a shared network ---------- */
function tourAdvice(t) {
  const n = t.blockedNew, share = n ? Math.round(n * 100 / (t.opened + n)) : 0;
  if (!n) return {share, c: "c-ok", tag: "تمام", text: "مفيش حد جديد اتقفلت عليه الجولة بسبب غيره في الفترة دي. سيب الحد زي ما هو."};
  if (n < 5 || share < 10) return {share, c: "c-mut", tag: "تحت المتابعة", text: "بيحصل بس قليل. سيب الحد زي ما هو وتابع الرقم."};
  if (n < 20 && share < 25) return {share, c: "c-warn", tag: "محتاج تعديل", text: `زوّد الحد من ${num(t.limit)} لـ 5 جولات لكل شبكة.`};
  return {share, c: "c-bad", tag: "لازم يتغيّر", text: "الشبكات المشتركة بتقفل على ناس كتير. خلّي الحد مرتين لكل جهاز، ومعاه سقف أعلى لكل شبكة."};
}
function tourHTML(t) {
  const a = tourAdvice(t), since = t.since && dayStr(new Date(t.since)) > S.from ? ` · التسجيل بدأ ${fDT(t.since)}` : "";
  return `<h3 class="sec">الجولة والشبكات المشتركة</h3>
  <div class="card" id="tourBox"><h3><span>أول مرة يدخل ولقى الجولة مقفولة بسبب غيره <small>الحد دلوقتي ${num(t.limit)} لكل شبكة${esc(since)}</small></span><span class="chip ${a.c}">${esc(a.tag)}</span></h3>
  <div class="grid kpis k6">${kpi("اتقفلت على شخص جديد", t.blockedNew)}${kpi("نسبتهم من اللي طلبوا الجولة", a.share, null, v => v + "%")}${kpi("شبكات حصل فيها كده", t.networks)}${kpi("منهم جايين من إعلان", t.fromAds)}${kpi("منهم اشتركوا برضه", t.paid)}${kpi("فتحوا الجولة عادي", t.opened)}</div>
  <p style="margin:14px 0"><b>المطلوب:</b> ${esc(a.text)}</p>
  ${t.rows.length ? `<div class="tbl"><table><thead><tr><th>امتى</th><th>الشبكة (IP)</th><th>المكان</th><th>جاي منين</th><th>ناس تانية فتحوها من نفس الشبكة</th><th>حاول كام مرة</th><th>اشترك؟</th></tr></thead><tbody>${t.rows.map(r => `<tr${r.sid ? ` data-tsid="${esc(r.sid)}" style="cursor:pointer"` : ""}><td>${esc(fDT(r.at))}</td><td dir="ltr">${esc(r.ip)}</td><td>${esc([r.city, r.country && country(r.country)].filter(Boolean).join(" · ") || "—")}</td><td>${esc(r.source ? src(r.source) : "—")}${r.campaign ? `<br><small>${esc(r.campaign)}</small>` : ""}</td><td>${r.others ? num(r.others) : "من قبل التسجيل"}</td><td>${num(r.presses)}</td><td>${r.paid ? '<span class="chip c-ok">اشترك</span>' : "لأ"}</td></tr>`).join("")}</tbody></table></div>` : ""}
  <p class="flat"><small>اللي استخدم الجولة قبل كده ورجع واتقفلت عليه: ${num(t.blockedRepeat)} (ده الحد شغّال صح). متصفح مابيسمحش نعرفه: ${num(t.blockedUnknown)}. الشخص بيتعرف من المتصفح، فاللي يفتح من متصفح خفي أو يمسح بياناته بيتحسب شخص جديد.</small></p></div>`;
}
function bindTour() { $$("#tourBox [data-tsid]").forEach(r => r.onclick = () => openSession(r.dataset.tsid)); }

/* ---------- traffic (web + app) ---------- */
function trafficHTML(d, site) {
  const k = d.kpi, f = d.funnel, isApp = site === "app";
  const acts = (d.actions || []).map(a => ({...a, n: a.v}));
  return `<div class="grid kpis k6">
    ${kpi("الزوار", k.visitors, k.prevVisitors)}${kpi("الزيارات", k.sessions, k.prevSessions)}${kpi("زوار جداد", k.newVisitors)}
    ${kpi("مشاهدات الصفحات", k.pageviews)}${kpi("متوسط مدة الزيارة", k.avgDuration, null, dur)}${kpi("خرجوا على طول", k.bounce, null, v => v + "%")}
  </div>
  <div class="grid two">
    <div class="card"><h3>الزوار يوم بيوم <small>${esc(S.from)} ← ${esc(S.to)}</small></h3>${areaChart(d.daily, [{k: "v", l: "زائر", c: "#a8822b"}, {k: "s", l: "زيارة", c: "#24282d"}], {label: "الزوار يوميًا"})}</div>
    <div class="card"><h3>رحلة الزائر <small>من أول ما دخل لحد ما دفع</small></h3>${funnel(isApp ? [
      {l: "دخلوا السيستم", n: f.visitors}, {l: "فتحوا التسجيل", n: f.tried}, {l: "بدأوا التسجيل والدفع", n: f.signups}, {l: "دفعوا", n: f.paid}] : [
      {l: "زاروا الموقع", n: f.visitors}, {l: "نزلوا لنص الصفحة", n: f.scrolled}, {l: "داسوا «زور السيستم»", n: f.tried}, {l: "بدأوا التسجيل والدفع", n: f.signups}, {l: "دفعوا واشتركوا", n: f.paid}])}</div>
  </div>
  <h3 class="sec">الإعلانات والحملات</h3>
  <div class="card tbl">${campaignsTable(d.campaigns, isApp)}</div>
  <div class="grid three">
    <div class="card"><h3>جايين منين <small>عدد الزيارات</small></h3>${barsList(d.sources, i => src(i.k), {limit: 12})}</div>
    <div class="card"><h3>الدول</h3>${barsList(d.countries, i => country(i.k))}</div>
    <div class="card"><h3>المدن</h3>${barsList(d.cities, i => i.k + " · " + country(i.c))}</div>
    <div class="card"><h3>الزراير والأفعال <small>عدد الزوار</small></h3>${barsList(acts, actLabel, {limit: 12})}</div>
    <div class="card"><h3>أكتر الصفحات</h3>${barsList(d.pages, i => i.k)}</div>
    <div class="card"><h3>الأجهزة والمتصفحات</h3>${barsList(d.devices, i => DEV[i.k] || i.k || "غير معروف")}<div style="height:12px"></div>${barsList(d.browsers, i => i.k)}</div>
    <div class="card"><h3>نزلوا في الصفحة لحد فين</h3>${barsList([{k: "ربع الصفحة", n: d.scroll.s25}, {k: "نص الصفحة", n: d.scroll.s50}, {k: "تلات أرباع", n: d.scroll.s75}, {k: "لآخر الصفحة", n: d.scroll.s100}], i => i.k)}</div>
    <div class="card"><h3>ساعات الزيارة <small>بتوقيت القاهرة</small></h3>${hours(d.hours)}</div>
  </div>
  <h3 class="sec">كل زيارة لوحدها</h3>
  <div class="card"><h3><span>الزيارات <small>دوس على أي زيارة تشوف عمل إيه خطوة بخطوة</small></span><span class="search"><input id="vq" type="search" placeholder="ابحث بـ IP أو بلد أو مدينة أو حملة" value="${esc(S.visits.q)}" aria-label="بحث في الزيارات"></span></h3><div id="visits" class="tbl"><div class="skel"></div></div></div>
  ${isApp ? "" : utmBuilder()}`;
}
function campaignsTable(c, isApp) {
  if (!c || !c.length) return `<p class="empty">لسه مفيش زيارات من إعلانات. ${isApp ? "" : "حط روابط UTM في إعلاناتك (من «صانع روابط الإعلانات» تحت)."}</p>`;
  return `<table><thead><tr><th>المنصة</th><th>الحملة</th><th>الإعلان</th><th>زيارات</th><th>زوار</th><th>${isApp ? "فتحوا التسجيل" : "داسوا «زور السيستم»"}</th><th>بدأوا الدفع</th><th>دفعوا</th><th>التحويل</th></tr></thead><tbody>${c.map(r => `<tr><td><span class="chip c-gold">${esc(src(r.source))}</span></td><td>${esc(r.campaign || "—")}</td><td>${esc(r.content || "—")}</td><td>${num(r.visits)}</td><td>${num(r.visitors)}</td><td>${num(r.tried)}</td><td>${num(r.signups)}</td><td><b>${num(r.paid)}</b></td><td>${pct(r.paid, r.visitors)}%</td></tr>`).join("")}</tbody></table>`;
}
function utmBuilder() {
  return `<h3 class="sec">صانع روابط الإعلانات</h3><div class="card"><p class="empty" style="margin-top:0">اعمل رابط لكل إعلان، عشان تعرف بالظبط كل إعلان جاب كام زيارة وكام اشتراك.</p>
  <div class="utm"><label>المنصة<select id="uSrc"><option value="facebook">فيسبوك</option><option value="instagram">إنستجرام</option><option value="tiktok">تيك توك</option><option value="snapchat">سناب شات</option><option value="google">جوجل</option><option value="whatsapp">واتساب</option><option value="linkedin">لينكدإن</option></select></label>
  <label>اسم الحملة<input id="uCamp" placeholder="مثلًا: launch-jan"></label><label>اسم الإعلان<input id="uCont" placeholder="مثلًا: video1"></label>
  <label>الصفحة<select id="uPage"><option value="https://hodoory.com/">الرئيسية</option><option value="https://hodoory.com/contact/">التواصل</option><option value="https://hodoory.com/en/">الإنجليزي</option><option value="https://app.hodoory.com/">السيستم مباشرة</option></select></label></div>
  <div class="out"><input id="uOut" readonly aria-label="الرابط"><button class="btn gold sm" id="uCopy" type="button">نسخ</button></div></div>`;
}
function bindUtm() {
  const f = () => { const p = $("#uPage"); if (!p) return; const u = new URL(p.value); const c = $("#uCamp").value.trim().replace(/\s+/g, "-"), t = $("#uCont").value.trim().replace(/\s+/g, "-"); u.searchParams.set("utm_source", $("#uSrc").value); u.searchParams.set("utm_medium", "paid"); if (c) u.searchParams.set("utm_campaign", c); if (t) u.searchParams.set("utm_content", t); $("#uOut").value = u.toString(); };
  ["#uSrc", "#uCamp", "#uCont", "#uPage"].forEach(s => { const e = $(s); if (e) e.oninput = e.onchange = f; }); f();
  const b = $("#uCopy"); if (b) b.onclick = () => navigator.clipboard.writeText($("#uOut").value).then(() => toast("اتنسخ الرابط ✓"));
}
async function loadVisits(site) {
  const box = $("#visits"); if (!box) return;
  try {
    const d = await rpc("hodoory_an_visits", {p_site: site, p_from: S.from, p_to: S.to, p_q: S.visits.q, p_limit: 50, p_offset: S.visits.off});
    if (!d.rows.length) { box.innerHTML = '<p class="empty">مفيش زيارات في الفترة دي.</p>'; return; }
    const chips = r => [r.tried && '<span class="chip c-gold">داس «زور السيستم»</span>', r.register && '<span class="chip c-gold">فتح التسجيل</span>', r.tour && '<span class="chip c-gold">الجولة</span>',
      r.chat && '<span class="chip c-blue">الدعم</span>', r.form && '<span class="chip c-blue">فورم التواصل</span>', r.login && '<span class="chip c-mut">دخل حسابه</span>',
      r.signup && '<span class="chip c-warn">بدأ الدفع</span>', r.paid && '<span class="chip c-ok">دفع</span>', r.customer && `<span class="chip c-mut">عميل عندنا: ${esc(r.customer)}</span>`].filter(Boolean).join("") || '<span class="flat">—</span>';
    box.innerHTML = `<table><thead><tr><th>الوقت</th><th>IP</th><th>المكان</th><th>الجهاز</th><th>جاي منين</th><th>صفحات</th><th>نزل لحد</th><th>المدة</th><th>عمل إيه</th></tr></thead><tbody>${d.rows.map(r => `<tr class="click" tabindex="0" data-sid="${esc(r.id)}"><td>${fDT(r.at)}${r.new ? ' <span class="chip c-blue">جديد</span>' : ""}</td><td class="mono">${esc(r.ip || "—")}</td><td>${esc([r.city, country(r.country)].filter(Boolean).join("، "))}</td><td>${esc((DEV[r.device] || r.device || "") + " · " + (r.os || ""))}<br><small class="flat">${esc(r.browser || "")}</small></td><td>${esc(src(r.source))}${r.campaign ? `<br><small class="flat">${esc(r.campaign)}${r.content ? " / " + esc(r.content) : ""}</small>` : ""}</td><td>${num(r.pages)}</td><td>${r.scroll || 0}%</td><td>${dur(r.dur)}</td><td>${chips(r)}</td></tr>`).join("")}</tbody></table>
    <div class="pager">${num(S.visits.off + 1)}–${num(S.visits.off + d.rows.length)} من ${num(d.total)} ${S.visits.off ? '<button class="btn ghost sm" data-pg="-1" type="button">الأحدث</button>' : ""}${S.visits.off + d.rows.length < d.total ? '<button class="btn ghost sm" data-pg="1" type="button">الأقدم</button>' : ""}</div>`;
    box.querySelectorAll("tr[data-sid]").forEach(tr => { tr.onclick = () => openSession(tr.dataset.sid); tr.onkeydown = e => { if (e.key === "Enter") openSession(tr.dataset.sid); }; });
    box.querySelectorAll("[data-pg]").forEach(b => b.onclick = () => { S.visits.off = Math.max(0, S.visits.off + 50 * +b.dataset.pg); loadVisits(site); });
  } catch (e) { box.innerHTML = `<p class="msg">${esc(errMsg(e))}</p>`; }
}
function eventLabel(e) {
  if (e.t === "page") return "فتح " + (e.p || "/");
  return actLabel({t: e.t, k: e.n});
}
async function openSession(id) {
  const dr = $("#drawer"), b = $("#drawerBody"); b.innerHTML = '<div class="skel"></div>'; dr.classList.remove("hidden");
  try {
    const d = await rpc("hodoory_an_session", {p_id: id}); const s = d.session, u = s.utm || {};
    b.innerHTML = `<h2 style="margin:0 0 12px">تفاصيل الزيارة <small class="flat">${s.site === "app" ? "السيستم" : "الموقع"}</small></h2><dl class="kv">
      <dt>الوقت</dt><dd>${fDT(s.started_at)}</dd><dt>IP</dt><dd class="mono">${esc(s.ip || "—")}</dd>
      <dt>المكان</dt><dd>${esc([s.city, s.region, country(s.country)].filter(Boolean).join("، "))}</dd>
      <dt>الجهاز</dt><dd>${esc([DEV[s.device] || s.device, s.os, s.browser].filter(Boolean).join(" · "))}</dd><dt>اللغة</dt><dd>${esc(s.lang || "—")}</dd>
      <dt>جاي منين</dt><dd>${esc(src(s.source))}${s.ref_host ? ` <small class="flat">(${esc(s.ref_host)})</small>` : ""}</dd>
      <dt>الحملة</dt><dd>${esc([u.source, u.campaign, u.content, u.term].filter(Boolean).join(" / ") || "—")}</dd>
      ${s.click_type ? `<dt>كود الإعلان</dt><dd class="mono">${esc(s.click_type)}</dd>` : ""}
      <dt>أول صفحة</dt><dd class="mono">${esc(s.landing || "/")}</dd><dt>المدة</dt><dd>${dur(s.duration_s)} · نزل ${s.max_scroll}%</dd>
      ${d.lead ? `<dt>سجّل</dt><dd><b>${esc(d.lead.company || "")}</b> · ${esc(d.lead.name || "")} ${d.lead.paid ? '<span class="chip c-ok">دفع</span>' : '<span class="chip c-warn">ماكمّلش</span>'}</dd>` : ""}
      ${d.chats.length ? `<dt>الدعم</dt><dd>${d.chats.map(c => `${esc(c.name)} · ${fDT(c.at)}`).join("<br>")} <a href="https://support.hodoory.com/" target="_blank" rel="noopener">افتح لوحة الدعم</a></dd>` : ""}
    </dl>
    <h3 style="margin:18px 0 0">اللي عمله خطوة بخطوة</h3><div class="tl">${d.events.map(e => `<div class="e"><time>${fT(e.at)}</time><div><b>${esc(eventLabel(e))}</b>${e.m && e.m.x ? `<br><small class="flat">«${esc(e.m.x)}»</small>` : ""}</div></div>`).join("") || '<p class="empty">مفيش أحداث</p>'}</div>
    ${d.others.length ? `<h3 style="margin:18px 0 6px">زيارات تانية لنفس الشخص</h3><div class="tl">${d.others.map(o => `<div class="e"><time>${fD(o.at)}</time><div><button class="btn ghost sm" type="button" data-sid="${esc(o.id)}">${o.site === "app" ? "السيستم" : "الموقع"} · ${esc(src(o.source))} · ${num(o.pages)} صفحة</button></div></div>`).join("")}</div>` : ""}`;
    b.querySelectorAll("[data-sid]").forEach(x => x.onclick = () => openSession(x.dataset.sid));
    $(".drawer-card .x").focus();
  } catch (e) { b.innerHTML = `<p class="msg">${esc(errMsg(e))}</p>`; }
}

/* ---------- system business ---------- */
function waLink(phone, text) { let d = String(phone || "").replace(/\D/g, ""); if (!d) return ""; if (/^0\d{10}$/.test(d)) d = "2" + d; return `https://wa.me/${d}?text=${encodeURIComponent(text)}`; }
const leadMsg = l => `أهلًا ${l.owner || ""}، معاك فريق حضوري. لاحظنا إنك بدأت تسجّل «${l.company || ""}» وماكمّلتش الاشتراك، تحب نساعدك في أي حاجة؟`;
function bizHTML(b, leads) {
  const sg = b.signups, rv = b.revenue, tn = b.tenants, tc = b.trialConversion;
  return `<div class="grid kpis k4">
    ${kpi("الإيراد في الفترة", rv.period, null, egp)}${kpi("إيراد النهارده", rv.today, null, egp)}${kpi("إيراد الشهر ده", rv.month, null, egp)}${kpi("الدخل الشهري المتكرر (MRR)", b.mrr, null, egp)}
    ${kpi("بدأوا التسجيل", sg.started)}${kpi("دفعوا جنيه التجربة", sg.paid)}${kpi("الدفع فشل", sg.failed)}${kpi("ماكمّلوش الدفع", sg.abandoned)}
  </div>
  <div class="grid kpis k4">
    ${kpi("في فترة البداية (15 يوم)", tn.trial)}${kpi("مشتركين بالسعر الكامل", tn.active)}${kpi("لغوا (شغّالين لحد الانتهاء)", tn.cancelled)}${kpi("منتهية", tn.expired)}
    ${kpi("Premium / Standard", tn.premium, null, v => num(v) + " / " + num(tn.standard))}${kpi("تحويل التجربة لدفع", pct(tc.converted, tc.ended), null, v => tc.ended ? v + "%" : "لسه")}${kpi("موظفين على السيستم", b.usage.employees)}${kpi("تسجيلات حضور النهارده", b.usage.checkinsToday)}
  </div>
  <div class="grid two">
    <div class="card"><h3>التسجيلات يوم بيوم</h3>${areaChart(b.daily, [{k: "started", l: "بدأوا", c: "#a8822b"}, {k: "paid", l: "دفعوا", c: "#2f7a52"}], {label: "التسجيلات"})}</div>
    <div class="card"><h3>الإيراد يوم بيوم <small>بالجنيه</small></h3>${areaChart(b.daily, [{k: "revenue", l: "جنيه", c: "#a8822b"}], {label: "الإيراد"})}</div>
  </div>
  <h3 class="sec">عملاء محتملين ماكمّلوش <span class="chip c-warn">${num(leads.length)}</span> <small class="flat">بيتشالوا بعد 30 يوم</small></h3>
  <div class="card tbl" id="leads">${leadsTable(leads)}</div>
  <div class="grid two">
    <div class="card tbl"><h3>اشتراكهم بيخلص خلال 7 أيام <small>كلّمهم قبلها</small></h3>${expiringTable(b.expiring)}</div>
    <div class="card"><h3>الإلغاءات وأسبابها</h3>${barsList(b.reasons, i => i.k)}${b.cancellations.length ? `<div class="tl" style="margin-top:10px">${b.cancellations.slice(0, 8).map(c => `<div class="e"><time>${fD(c.at)}</time><div><b>${esc(c.name)}</b> · ${esc(c.reason || "")}${c.note ? `<br><small class="flat">«${esc(c.note)}»</small>` : ""}</div></div>`).join("")}</div>` : ""}</div>
  </div>
  <h3 class="sec">الشركات</h3><div class="card tbl">${companiesTable(b.companies)}</div>
  <div class="grid kpis k6">
    ${kpi("تذاكر دعم مفتوحة", b.tickets)}${kpi("محادثات زوار مفتوحة", b.chats)}${kpi("تنبيهات مشاكل مفتوحة", b.health.openAlerts)}${kpi("تجديد تلقائي فشل (7 أيام)", b.health.autoFailed7d)}${kpi("أخطاء عند المستخدمين (24 ساعة)", b.health.clientErrors24h)}${kpi("إجمالي الإيراد من البداية", rv.all, null, egp)}
  </div>`;
}
const LST = {failed: ["الدفع فشل", "c-bad"], abandoned: ["ساب صفحة الدفع", "c-warn"], in_progress: ["بيدفع دلوقتي", "c-blue"]};
function leadsTable(leads) {
  if (!leads.length) return '<p class="empty">مفيش حد ساب التسجيل. ممتاز.</p>';
  return `<table><thead><tr><th>الشركة</th><th>المسؤول</th><th>الموبايل</th><th>الإيميل</th><th>الحالة</th><th>آخر محاولة</th><th>جاي منين</th><th>تواصل</th><th>ملاحظة</th></tr></thead><tbody>${leads.map((l, i) => {
    const st = LST[l.status] || [l.status, "c-mut"];
    return `<tr><td><b>${esc(l.company || "—")}</b><br><small class="flat">${PLAN(l.plan)}${l.city ? " · " + esc(l.city) : ""}${l.attempts > 1 ? " · " + l.attempts + " محاولات" : ""}</small></td><td>${esc(l.owner || "—")}</td><td class="mono">${esc(l.phone || "—")}</td><td class="mono">${esc(l.email)}</td>
      <td><span class="chip ${st[1]}">${esc(st[0])}</span></td><td>${fDT(l.last)}</td>
      <td>${l.from ? `<button class="linkish" type="button" data-sid="${esc(l.from.sid)}">${esc(src(l.from.source))}</button>${l.from.campaign ? `<br><small class="flat">${esc(l.from.campaign)}</small>` : ""}` : "—"}</td>
      <td><div class="acts">${l.phone ? `<a class="wa" href="${esc(waLink(l.phone, leadMsg(l)))}" target="_blank" rel="noopener">واتساب</a><a href="tel:${esc(l.phone)}">اتصال</a>` : ""}<button class="linkish" type="button" data-lm="${i}">إيميل</button></div>
        <label class="check"><input type="checkbox" data-lc="${i}" ${l.contacted ? "checked" : ""}> اتكلّمنا</label></td>
      <td><textarea class="note" data-ln="${i}" rows="1" placeholder="اكتب ملاحظة…" aria-label="ملاحظة">${esc(l.note || "")}</textarea></td></tr>`;
  }).join("")}</tbody></table>`;
}
// Ready follow-up email for someone who started the signup and did not pay. Editable before sending.
// MAIL_DIRECT: send from support@hodoory.com at once, through the lead-mail function. While false, the ready text opens in the mail app.
const MAIL_DIRECT = true;
function leadMail(l) {
  const hi = `أهلًا${l.owner ? " " + l.owner : ""}،`, co = l.company ? ` لشركة «${l.company}»` : "", fresh = Date.now() - new Date(l.last).getTime() < 22 * 3600e3;
  const back = fresh ? "ادخل على app.hodoory.com من نفس الجهاز اللي سجّلت منه، وهتلاقي زرار «أعد المحاولة بنفس البيانات»." : "ادخل على app.hodoory.com وسجّل تاني، الفورم قصير ومش هياخد دقيقة.";
  const end = "لو وقفت معاك أي حاجة، رد على الإيميل ده وهنكمّل معاك لحد ما حسابك يشتغل.\n\nفريق دعم حضوري\napp.hodoory.com";
  if (l.status === "failed") return {subject: "دفع الـ 10 جنيه ماكملش، وده الحل", body: `${hi}\n\nشفنا إنك حاولت تشترك في حضوري${co}، بس دفع الـ 10 جنيه ماكملش.\n\nجرّب كده:\n1. ${back}\n2. لو بتدفع بالمحفظة: اتأكد إن الرصيد مكفي، وإن الرقم عليه محفظة مفعّلة، وأكّد العملية أول ما تظهرلك.\n3. لو ماعدّتش، جرّب كارت بنك أو Apple Pay.\n\nأول ما الدفع يتم، حسابك بيتفتح على طول ومعاك 15 يوم تجرّب السيستم.\n\n${end}`};
  return {subject: "فاضلك خطوة واحدة وحسابك على حضوري يشتغل", body: `${hi}\n\nشفنا إنك بدأت تسجّل في حضوري${co}، وفاضل بس دفع الـ 10 جنيه عشان حسابك يتفتح ومعاك 15 يوم تجرّب السيستم.\n\nعشان تكمّل: ${back}\nتقدر تدفع بكارت بنك أو محفظة موبايل أو Apple Pay.\n\nلو عندك سؤال قبل ما تبدأ، إحنا موجودين.\n\n${end}`};
}
function openMail(l) {
  const m = leadMail(l), b = $("#drawerBody");
  b.innerHTML = `<h2>إيميل جاهز</h2><div class="mailbox"><p class="flat">إلى: <b class="mono">${esc(l.email)}</b>${MAIL_DIRECT ? '<br>من: <b class="mono">support@hodoory.com</b>' : ""}</p>
    <label>العنوان<input id="mSub" maxlength="150"></label><label>الرسالة<textarea id="mBody" rows="18" maxlength="4000"></textarea></label>
    <div class="mailacts">${MAIL_DIRECT ? '<button id="mSend" type="button" class="btn gold">إرسال</button>' : '<a id="mOpen" class="btn gold">افتحه جاهز في الإيميل</a>'}<button id="mCopy" type="button" class="linkish">نسخ الرسالة</button></div><p id="mMsg" class="msg" role="status"></p></div>`;
  $("#mSub").value = m.subject; $("#mBody").value = m.body; $("#drawer").classList.remove("hidden");
  $("#mCopy").onclick = async () => { try { await navigator.clipboard.writeText($("#mBody").value); toast("اتنسخت ✓"); } catch (e) { $("#mBody").select(); } };
  const open = $("#mOpen"), send = $("#mSend");
  if (open) { const sync = () => { open.href = `mailto:${encodeURIComponent(l.email).replace("%40", "@")}?subject=${encodeURIComponent($("#mSub").value)}&body=${encodeURIComponent($("#mBody").value.replace(/\n/g, "\r\n"))}`; }; sync(); $("#mSub").oninput = $("#mBody").oninput = sync; open.focus(); }
  if (send) { send.focus(); send.onclick = async () => {
    send.disabled = true; $("#mMsg").textContent = "جاري الإرسال…";
    try {
      const r = await sb.functions.invoke("lead-mail", {body: {email: l.email, subject: $("#mSub").value, body: $("#mBody").value}});
      if (r.error) throw new Error((await r.error.context?.json?.().catch(() => null))?.error || r.error.message);
      $("#drawer").classList.add("hidden"); toast("اتبعت ✓"); load(false);
    } catch (e) { send.disabled = false; $("#mMsg").textContent = /RATE_LIMITED/.test(e.message) ? "اتبعتله إيميل من شوية، استنى 10 دقايق." : /ALREADY_PAID/.test(e.message) ? "ده دفع خلاص، مش محتاج متابعة." : /ADDRESS_REJECTED/.test(e.message) ? "ماتبعتش: عنوان الإيميل ده مش صحيح." : /INVALID_MAIL/.test(e.message) ? "العنوان أو الرسالة فاضيين أو أطول من اللازم." : /FORBIDDEN|UNAUTH/.test(e.message) ? errMsg(e) : "ماتبعتش، جرّب تاني."; }
  }; }
}
function bindLeads(leads) {
  $$("[data-lc]").forEach(c => c.onchange = () => saveLead(leads[+c.dataset.lc], c.checked, $(`[data-ln="${c.dataset.lc}"]`).value));
  $$("[data-ln]").forEach(t => t.onchange = () => saveLead(leads[+t.dataset.ln], $(`[data-lc="${t.dataset.ln}"]`).checked, t.value));
  $$("[data-lm]").forEach(b => b.onclick = () => openMail(leads[+b.dataset.lm]));
  $$("#leads [data-sid]").forEach(x => x.onclick = () => openSession(x.dataset.sid));
}
async function saveLead(l, contacted, note) { try { await rpc("hodoory_an_lead_note", {p_email: l.email, p_contacted: contacted, p_note: note}); l.contacted = contacted; l.note = note; toast("اتحفظ ✓"); } catch (e) { toast(errMsg(e)); } }
function expiringTable(x) {
  if (!x.length) return '<p class="empty">مفيش اشتراكات بتخلص الأسبوع ده.</p>';
  return `<table style="min-width:520px"><thead><tr><th>الشركة</th><th>بينتهي</th><th>الحالة</th><th>تواصل</th></tr></thead><tbody>${x.map(t => `<tr><td><b>${esc(t.name)}</b><br><small class="flat">${esc(t.owner || "")}</small></td><td>${fD(t.exp)}</td><td><span class="chip ${t.status === "cancelled" ? "c-bad" : "c-gold"}">${esc(ST[t.status] || t.status)}</span>${t.auto && t.status !== "cancelled" ? ' <span class="chip c-ok">تجديد تلقائي</span>' : ""}</td><td><div class="acts">${t.phone ? `<a class="wa" href="${esc(waLink(t.phone, `أهلًا ${t.owner || ""}، معاك فريق حضوري. اشتراك «${t.name}» بينتهي ${fD(t.exp)}، تحب نساعدك في التجديد؟`))}" target="_blank" rel="noopener">واتساب</a><a href="tel:${esc(t.phone)}">اتصال</a>` : ""}</div></td></tr>`).join("")}</tbody></table>`;
}
function health(c) { if (c.special) return ["خاصة", "c-gold"]; if (c.status === "expired") return ["منتهية", "c-mut"]; if (c.checkins7 > 0) return ["نشطة", "c-ok"]; if (c.employees <= 1 || !c.setup) return ["لسه بتجهّز", "c-blue"]; return ["محتاجة متابعة", "c-warn"]; }
function companiesTable(c) {
  if (!c.length) return '<p class="empty">مفيش شركات لسه.</p>';
  return `<table><thead><tr><th>الشركة</th><th>الباقة</th><th>الاشتراك</th><th>بينتهي</th><th>موظفين</th><th>حسابات</th><th>حضور آخر 7 أيام</th><th>آخر نشاط</th><th>جت منين</th><th>الحالة</th><th>تواصل</th></tr></thead><tbody>${c.map(t => {
    const h = health(t);
    return `<tr><td><b>${esc(t.name)}</b><br><small class="flat">${esc(t.owner || "")} · من ${fD(t.created)}</small></td><td>${PLAN(t.plan)}</td><td>${esc(ST[t.status] || t.status)}</td><td>${t.special ? "—" : fD(t.exp)}</td><td>${num(t.employees)}</td><td>${num(t.members)}</td><td>${num(t.checkins7)}</td><td>${t.lastActivity ? fDT(t.lastActivity) : "—"}</td><td>${t.from ? esc(src(t.from.source)) + (t.from.campaign ? `<br><small class="flat">${esc(t.from.campaign)}</small>` : "") : "—"}</td><td><span class="chip ${h[1]}">${h[0]}</span></td><td><div class="acts">${t.phone ? `<a class="wa" href="${esc(waLink(t.phone, `أهلًا ${t.owner || ""}، معاك فريق حضوري`))}" target="_blank" rel="noopener">واتساب</a>` : ""}${t.email ? `<a href="mailto:${esc(t.email)}">إيميل</a>` : ""}</div></td></tr>`;
  }).join("")}</tbody></table>`;
}

/* ---------- navigation + loading ---------- */
function errMsg(e) { const m = String(e?.message || e || ""); if (/FORBIDDEN/.test(m)) return "الحساب ده مالوش صلاحية على لوحة التحليلات."; if (/JWT|session|auth/i.test(m)) return "انتهت الجلسة، سجّل دخول تاني."; return "حصلت مشكلة في التحميل، جرّب تاني."; }
function go(v) {
  S.view = v; $$("#seg button").forEach(b => b.classList.toggle("on", b.dataset.go === v)); $("#home").classList.toggle("hidden", v !== "home"); $("#view").classList.toggle("hidden", v === "home");
  if (v !== "home") { $("#viewTitle").textContent = v === "web" ? "تحليلات الموقع" : "تحليلات السيستم"; S.visits = {q: "", off: 0}; load(true); } else homeTiles();
  try { history.replaceState(null, "", "#" + v); } catch (e) {}
}
async function homeTiles() {
  try {
    const t = dayStr(new Date());
    const [w, a] = await Promise.all([rpc("hodoory_an_traffic", {p_site: "web", p_from: t, p_to: t}), rpc("hodoory_an_system", {p_from: t, p_to: t})]);
    $("#tileWeb").textContent = `النهارده: ${num(w.kpi.visitors)} زائر · ${num(w.kpi.live)} موجودين دلوقتي`;
    $("#tileApp").textContent = `النهارده: ${num(a.signups.paid)} اشتراك جديد · ${egp(a.revenue.today)}`;
  } catch (e) {}
}
async function load(first) {
  if (S.busy) return; S.busy = true; const v = S.view, body = $("#body");
  if (first) body.innerHTML = '<div class="grid kpis k6">' + '<div class="skel" style="height:86px"></div>'.repeat(6) + '</div><div class="skel" style="margin-top:14px;height:260px"></div>';
  try {
    if (v === "web") {
      const d = await rpc("hodoory_an_traffic", {p_site: "web", p_from: S.from, p_to: S.to}); if (S.view !== v) return; $("#liveN").textContent = num(d.kpi.live);
      if (!first && document.activeElement && document.activeElement.closest && document.activeElement.closest("#body input,#body select")) return;
      body.innerHTML = trafficHTML(d, "web") + foot(); bindUtm(); bindVisitSearch("web"); loadVisits("web");
    } else if (v === "app") {
      const [d, b, l, t] = await Promise.all([rpc("hodoory_an_traffic", {p_site: "app", p_from: S.from, p_to: S.to}), rpc("hodoory_an_system", {p_from: S.from, p_to: S.to}), rpc("hodoory_an_leads"), rpc("hodoory_an_tour", {p_from: S.from, p_to: S.to})]); if (S.view !== v) return;
      $("#liveN").textContent = num(d.kpi.live);
      if (!first && document.activeElement && document.activeElement.closest && document.activeElement.closest("#body input,#body textarea")) return;
      body.innerHTML = `<h3 class="sec" style="margin-top:0">الفلوس والاشتراكات</h3>` + bizHTML(b, l) + tourHTML(t) + `<h3 class="sec">زوار السيستم <small class="flat">قبل تسجيل الدخول</small></h3>` + trafficHTML(d, "app") + foot();
      bindLeads(l); bindTour(); bindVisitSearch("app"); loadVisits("app");
    }
  } catch (e) { body.innerHTML = `<div class="card"><p class="msg">${esc(errMsg(e))}</p></div>`; if (/JWT|session/i.test(String(e?.message))) showLogin(); }
  finally { S.busy = false; }
}
function bindVisitSearch(site) { const q = $("#vq"); if (!q) return; let t; q.oninput = () => { clearTimeout(t); t = setTimeout(() => { S.visits.q = q.value; S.visits.off = 0; loadVisits(site); }, 350); }; }
const foot = () => `<p class="foot">بيانات الزيارات بتتحفظ 90 يوم، والعملاء المحتملين 30 يوم. المكان من الـ IP تقريبي · <a href="https://db-ip.com" target="_blank" rel="noopener">IP Geolocation by DB-IP</a></p>`;

/* ---------- auth ---------- */
function showLogin(msg) { document.body.classList.remove("booting"); $("#app").classList.add("hidden"); $("#login").classList.remove("hidden"); $("#loginMsg").textContent = msg || ""; }
async function enter() {
  const me = await rpc("hodoory_an_whoami");
  if (!me || !me.ok) { await sb.auth.signOut(); showLogin("الحساب ده مالوش صلاحية على لوحة التحليلات."); return; }
  S.me = me; $("#whoEmail").textContent = me.email || ""; document.body.classList.remove("booting"); $("#login").classList.add("hidden"); $("#app").classList.remove("hidden");
  const h = location.hash.slice(1); go(h === "web" || h === "app" ? h : "home");
}
$("#loginForm").onsubmit = async ev => {
  ev.preventDefault(); const f = new FormData(ev.currentTarget), btn = ev.currentTarget.querySelector("button"); btn.disabled = true; $("#loginMsg").textContent = "جاري الدخول…";
  const {error} = await sb.auth.signInWithPassword({email: String(f.get("email")).trim().toLowerCase(), password: String(f.get("password"))}); btn.disabled = false;
  if (error) { $("#loginMsg").textContent = "البريد أو كلمة المرور غير صحيحة."; return; }
  $("#loginMsg").textContent = ""; try { await enter(); } catch (e) { showLogin(errMsg(e)); }
};
$("#logout").onclick = async () => { await sb.auth.signOut(); location.hash = ""; showLogin(); };
$$("[data-go]").forEach(b => b.onclick = e => { e.preventDefault(); go(b.dataset.go); });
$$("#ranges button").forEach(b => b.onclick = () => { setRange(+b.dataset.r); load(true); });
$("#fromD").onchange = $("#toD").onchange = () => { const f = $("#fromD").value, t = $("#toD").value; if (f && t && f <= t) { S.from = f; S.to = t; $$("#ranges button").forEach(b => b.classList.remove("on")); load(true); } };
$("#drawer").onclick = e => { if (e.target.id === "drawer" || e.target.closest("[data-close]")) $("#drawer").classList.add("hidden"); };
document.addEventListener("keydown", e => { if (e.key === "Escape") $("#drawer").classList.add("hidden"); });
setInterval(() => { if (document.visibilityState === "visible" && S.me && S.view !== "home" && $("#drawer").classList.contains("hidden")) load(false); }, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.me && S.view !== "home") load(false); });
setRange(7);
sb.auth.getSession().then(({data}) => { if (data.session) enter().catch(e => showLogin(errMsg(e))); else showLogin(); });
})();
