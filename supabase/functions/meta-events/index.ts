// Meta Conversions API for Hodoory (one pixel for hodoory.com and app.hodoory.com).
//   POST (browser beacon, text/plain) {event,event_id,url,fbp,fbc,data,user:{email,phone,eh}}: sent to Meta right away
//        with the same event_id as the browser pixel, so Meta counts it once. `eh` ties the ad click to the signup.
//   POST ?a=flush (pg_cron, worker secret): sends queued server events (StartTrial and Purchase from confirmed payments).
//   POST ?a=check (worker secret): is the token set and valid for the pixel.
// The access token is the Edge Function secret META_CAPI_TOKEN. Email and phone are SHA-256 hashed before they leave.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { cronAuthorized } from "../_shared/runtime.ts";

const ORIGINS = new Set(["https://app.hodoory.com", "https://hodoory.com", "https://www.hodoory.com"]);
const EVENTS = new Set(["PageView", "ViewContent", "Lead", "InitiateCheckout"]);
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|headless|lighthouse|curl|wget|python|axios|node-fetch|go-http|java\//i;
const API = "https://graph.facebook.com/v25.0";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const rpc = async (action: string, body: unknown = {}) => { const r = await db.rpc("hodoory_meta_service", { p_action: action, p_body: body }); if (r.error) throw r.error; return r.data; };

async function sha(v: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v.trim().toLowerCase()));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function phone(v: unknown) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^01\d{9}$/.test(d)) d = "2" + d;
  return d.length >= 10 && d.length <= 15 ? d : "";
}
async function send(c: { pixel: string; test: string | null }, data: unknown[]) {
  const token = Deno.env.get("META_CAPI_TOKEN");
  if (!token) return { ok: false, status: 0, body: "NO_TOKEN" };
  const r = await fetch(`${API}/${c.pixel}/events`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data, ...(c.test ? { test_event_code: c.test } : {}) }), signal: AbortSignal.timeout(15000),
  });
  return { ok: r.ok, status: r.status, body: (await r.text()).slice(0, 400) };
}

Deno.serve(async (req: Request) => {
  const a = new URL(req.url).searchParams.get("a"), origin = req.headers.get("origin") || "";
  const cors: Record<string, string> = { "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://hodoory.com", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Vary": "Origin" };
  const done = (status = 204) => new Response(null, { status, headers: cors });
  if (req.method === "OPTIONS") return done();
  if (req.method !== "POST") return done(405);

  if (a === "flush" || a === "check") {
    if (!await cronAuthorized(req)) return new Response("forbidden", { status: 403 });
    const token = Deno.env.get("META_CAPI_TOKEN"), c = await rpc("config");
    if (!token || !c.pixel) return Response.json({ token: !!token, pixel: !!c.pixel });
    if (a === "check") {
      const r = await fetch(`${API}/${c.pixel}?fields=id,name`, { headers: { Authorization: `Bearer ${token}` } });
      return Response.json({ token: true, pixel: true, status: r.status, body: (await r.text()).slice(0, 300) });
    }
    const list = (await rpc("claim")) as Array<{ id: number } & Record<string, unknown>>;
    let sent = 0;
    for (const { id, ...e } of list) {
      let r; try { r = await send(c, [{ ...e, action_source: "website" }]); } catch { r = { ok: false, status: 0, body: "NETWORK" }; }
      await rpc("done", { id, ok: r.ok, error: r.ok ? null : `${r.status} ${r.body}` });
      if (r.ok) sent++;
    }
    return Response.json({ sent, of: list.length });
  }

  if (!ORIGINS.has(origin)) return done();
  try {
    const raw = await req.text(); if (raw.length > 6000) return done();
    const p = JSON.parse(raw), ua = (req.headers.get("user-agent") || "").slice(0, 300);
    if (!ua || BOT.test(ua) || !EVENTS.has(p.event) || !/^[\w-]{8,64}$/.test(String(p.event_id || ""))) return done();
    const ip = (req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0] || "").trim();
    const fbp = /^fb\.\d\.\d+\.\d+$/.test(String(p.fbp || "")) ? String(p.fbp) : undefined;
    const fbc = /^fb\.\d\.\d+\..{5,400}$/.test(String(p.fbc || "")) ? String(p.fbc) : undefined;
    const page = /^https:\/\/(app\.|www\.)?hodoory\.com\//.test(String(p.url || "")) ? String(p.url).split("?")[0].slice(0, 300) : "https://hodoory.com/";
    const u = p.user || {}, d = p.data || {};
    const c = await rpc("web", { ip, ua, fbp, fbc, url: page, eh: p.event === "InitiateCheckout" && /^[0-9a-f]{16}$/.test(String(u.eh || "")) ? u.eh : null });
    if (!c.ok || !c.pixel) return done();
    const user_data: Record<string, unknown> = { client_ip_address: ip || undefined, client_user_agent: ua, fbp, fbc };
    if (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(u.email || "").trim())) user_data.em = [await sha(String(u.email))];
    const ph = phone(u.phone); if (ph) user_data.ph = [await sha(ph)];
    const cc = (req.headers.get("cf-ipcountry") || "").toLowerCase(); if (/^[a-z]{2}$/.test(cc) && cc !== "xx") user_data.country = [await sha(cc)];
    const custom_data: Record<string, unknown> = {};
    if (typeof d.value === "number" && d.value >= 0 && d.value < 100000) { custom_data.value = d.value; custom_data.currency = "EGP"; }
    if (d.content_name) custom_data.content_name = String(d.content_name).slice(0, 80);
    const r = await send(c, [{ event_name: p.event, event_id: p.event_id, event_time: Math.floor(Date.now() / 1000), action_source: "website", event_source_url: page, user_data, custom_data }]);
    if (!r.ok && r.body !== "NO_TOKEN") console.error("meta", r.status, r.body);
  } catch (_e) { /* ads measurement never breaks the page */ }
  return done();
});
