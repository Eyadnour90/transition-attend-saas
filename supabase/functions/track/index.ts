// Hodoory's own visitor analytics (no third party). The page sends small batches with navigator.sendBeacon
// (text/plain, so no CORS preflight); this adds the IP, country and device, drops bots, and hands the batch
// to public.hodoory_track_service (service role only). Tracking never breaks the page: it always answers 204.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const ORIGINS = new Set(["https://app.hodoory.com", "https://hodoory.com", "https://www.hodoory.com"]);
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|meta-externalagent|whatsapp|telegram|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\/|semrush|ahrefs|bytespider|gptbot|claude|perplexity|bingpreview/i;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

function parseUA(ua: string) {
  const device = /ipad|tablet/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "mobile" : "desktop";
  const os = /iphone|ipad|ios/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "Other";
  const browser = /edg\//i.test(ua) ? "Edge" : /samsungbrowser/i.test(ua) ? "Samsung" : /opr\/|opera/i.test(ua) ? "Opera" : /instagram/i.test(ua) ? "Instagram" : /fban|fbav|fb_iab/i.test(ua) ? "Facebook" : /snapchat/i.test(ua) ? "Snapchat" : /tiktok|musical_ly|bytedance/i.test(ua) ? "TikTok" : /crios|chrome/i.test(ua) ? "Chrome" : /fxios|firefox/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Other";
  return { device, os, browser };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const cors: Record<string, string> = { "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://app.hodoory.com", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Vary": "Origin" };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: cors });
  if (origin && !ORIGINS.has(origin)) return new Response(null, { status: 204, headers: cors });
  try {
    const raw = await req.text();
    if (raw.length > 16000) return new Response(null, { status: 204, headers: cors });
    const p = JSON.parse(raw);
    const ua = (req.headers.get("user-agent") || "").slice(0, 300);
    if (!ua || BOT.test(ua) || typeof p !== "object" || !p) return new Response(null, { status: 204, headers: cors });
    const ip = (req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0] || "").trim();
    const cc = (req.headers.get("cf-ipcountry") || "").slice(0, 2);
    await db.rpc("hodoory_track_service", { p: { ...p, ip, cc, ...parseUA(ua) } });
  } catch (_e) { /* ignore */ }
  return new Response(null, { status: 204, headers: cors });
});
