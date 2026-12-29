type TourWorker = (action: string, body: Record<string, unknown>) => Promise<unknown>;

// The public managed Supabase route is behind Cloudflare. Do not accept JSON IPs,
// caller-prepended X-Forwarded-For chains, or a guessed internal proxy address.
export function managedClientIp(request: Request, projectUrl: string): string | null {
  if (new URL(projectUrl).hostname !== 'pemnpcomfhlbflxkaiur.supabase.co') return null;
  const value = request.headers.get('cf-connecting-ip')?.trim() || '';
  if (!value || value.length > 45 || /[,\s%]/.test(value)) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    return value.split('.').every(part => Number(part) <= 255) ? value : null;
  }
  if (!/^[\da-fA-F:.]+$/.test(value) || !value.includes(':')) return null;
  try { new URL('http://[' + value + ']/'); return value; } catch { return null; }
}

export function tourHandler(deps: {
  worker: TourWorker;
  observe?: (request:Request,ip:string,outcome:string,vid:string)=>void;
  ip: (request: Request) => string | null;
  response: (request: Request, body: unknown, status?: number) => Response;
  cors: (request: Request) => HeadersInit;
}) {
  return async (request: Request): Promise<Response> => {
    const reply = (body: unknown, status = 200) => deps.response(request, body, status);
    if (request.method === 'OPTIONS') return new Response(null, {headers: deps.cors(request)});
    if (request.method !== 'POST') return reply({error: 'METHOD_NOT_ALLOWED'}, 405);
    let body: {action?: string; token?: string;visit?:boolean;vid?:unknown};
    try { body = await request.json(); } catch { return reply({error: 'INVALID_REQUEST'}, 400); }
    if (!body || !['start', 'check'].includes(body.action || '')) return reply({error: 'INVALID_ACTION'}, 400);
    const ip = deps.ip(request);
    if (!ip) return reply({error: 'IP_UNAVAILABLE'}, 503);
    if (body.action === 'check' && (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token))) {
      return reply({error: 'TOUR_EXPIRED'}, 410);
    }
    // Browser visitor id: only for the "shared network" report, never for the limit itself.
    const vid=typeof body.vid==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(body.vid)?body.vid:'';
    const observe=(outcome:string)=>{if(body.action==='start'||body.visit===true)try{deps.observe?.(request,ip,outcome,vid)}catch{}};
    try {
      const result=await deps.worker(body.action === 'start' ? 'tour.start' : 'tour.check', {ip, token: body.token});observe(body.action==='start'?'started':'resumed');return reply(result);
    } catch (error) {
      const message = String((error as {message?: string})?.message || '');
      if (message.includes('TOUR_ALREADY_USED')){observe('already_used');return reply({error: 'TOUR_ALREADY_USED'}, 409);}
      if (message.includes('TOUR_EXPIRED')){observe('expired');return reply({error: 'TOUR_EXPIRED'}, 410);}
      // Infrastructure/configuration/database failures are never represented as a used tour.
      observe('unavailable');return reply({error: 'TOUR_UNAVAILABLE'}, 503);
    }
  };
}

