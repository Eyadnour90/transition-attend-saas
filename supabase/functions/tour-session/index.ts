import {worker, cors, response, url} from '../_shared/runtime.ts';
import {managedClientIp, tourHandler} from '../_shared/tour-handler.ts';

Deno.serve(tourHandler({worker, cors, response, ip: request => managedClientIp(request, url())}));
