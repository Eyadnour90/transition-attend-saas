import {worker, cors, response, url} from '../_shared/runtime.ts';
import {managedClientIp, tourHandler} from '../_shared/tour-handler.ts';

import{recordTourVisit}from '../_shared/tour-analytics.ts';
declare const EdgeRuntime:{waitUntil:(task:Promise<unknown>)=>void};
Deno.serve(tourHandler({worker, cors, response, ip: request => managedClientIp(request, url()),observe:(request,ip,outcome,vid)=>EdgeRuntime.waitUntil(recordTourVisit(worker,ip,outcome,request.headers.get('cf-ipcountry')||'',fetch,vid))}));

