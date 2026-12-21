// Support desk (support.hodoory.com) client and types. A separate Auth session ('hodoory-desk-auth') with the
// implicit flow, so invite and recovery links (tokens in the URL hash) sign the agent in on any device.
import{createClient,processLock,type SupabaseClient}from'@supabase/supabase-js';

let desk:SupabaseClient|null=null;
export function deskClient(){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;if(!url||!key)return null;
  if(!desk)desk=createClient(url,key,{auth:{lock:processLock,storageKey:'hodoory-desk-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
  return desk;
}
export type Kind='c'|'t';
export type Item={kind:Kind;id:string;title:string;sub:string;status:'open'|'closed';unread:number;lastAt:string;lastFrom:'visitor'|'staff';createdAt:string;
  assignee:string|null;assigneeName:string|null;last:string|null;waitingSince:string|null;email?:string|null;phone?:string|null;tenant?:string;plan?:string;author?:string|null};
export type Stats={open:number;unread:number;waiting:number;today:number;firstResponseMin:number|null;unanswered7d:number};
export type Agent={id:string;name:string};
export type Msg={id:string;from:'customer'|'staff'|'bot'|'note';name:string;body:string;at:string;image?:string|null};
export type Thread={messages:Msg[];notes:Msg[];subject?:string;
  contact:{name?:string;email?:string|null;phone?:string|null;lang?:string;page?:string|null;createdAt:string;status:'open'|'closed';assignee:string|null;role?:string|null};
  visit?:{channel?:string;landing?:string;ref?:string|null;device?:string;os?:string;browser?:string;country?:string|null;utm?:Record<string,string>;startedAt?:string;visits?:number;actions?:{t:string;n?:string|null;at:string}[]}|null;
  customer?:{tenant:string;company:string;plan:string;role:string}|null;
  company?:{id:string;name:string;plan:string;billingStatus:string|null;expiresAt:string|null;live:boolean;setupDone:boolean;createdAt:string;employees:number;members:number;lastAttendance:string|null;errors7d:number;ownerName:string|null;ownerEmail:string|null;ownerPhone:string|null};
  history:{kind:Kind;id:string;title:string;status:string;lastAt:string}[]};
export type Snippet={id:number;title:string;body:string};
export type TeamMember={id:string;name:string;email:string;active:boolean;lastSeenAt:string|null;createdAt:string};
export type ClientError={message:string;page:string|null;source:string|null;line:number|null;hits:number;lastAt:string;role:string|null;release:string|null;company:string|null;ua:string|null};

export async function deskCall<T=Record<string,unknown>>(action:string,body:Record<string,unknown>={}):Promise<T>{
  const c=deskClient();if(!c)throw Error('NOT_CONNECTED');
  const{data,error}=await c.rpc('hodoory_desk',{p_action:action,p_body:body});if(error)throw Error(error.message);return data as T;
}

const ERR:Record<string,string>={FORBIDDEN:'الحساب ده مالوش صلاحية على لوحة الدعم.',INVALID_MESSAGE:'اكتب الرسالة الأول.',INVALID_INPUT:'راجع البيانات.',NOT_FOUND:'المحادثة دي مش موجودة.',
  AGENT_IS_CUSTOMER:'الإيميل ده تبع حساب عميل، ماينفعش يبقى حساب دعم. استخدم إيميل تاني.',ALREADY_REGISTERED:'الإيميل ده متسجّل قبل كده.',INVITE_FAILED:'تعذر إرسال الدعوة. حاول تاني.',
  'Invalid login credentials':'البريد أو كلمة المرور غير صحيحة.',RATE_LIMITED:'محاولات كتير. استنى شوية وجرّب تاني.'};
export const deskError=(e:unknown)=>{const m=e instanceof Error?e.message:String(e||'');const k=Object.keys(ERR).find(x=>m.includes(x));return k?ERR[k]:'حصلت مشكلة. اتأكد من الاتصال وحاول تاني.'};

export const CHANNELS:Record<string,string>={facebook_ads:'إعلان فيسبوك',instagram_ads:'إعلان إنستجرام',tiktok_ads:'إعلان تيك توك',snapchat_ads:'إعلان سناب',google_ads:'إعلان جوجل',campaign:'حملة (UTM)',
  google_search:'بحث جوجل',search:'محرك بحث',facebook:'فيسبوك',instagram:'إنستجرام',tiktok:'تيك توك',snapchat:'سناب',youtube:'يوتيوب',linkedin:'لينكدإن',x:'إكس',whatsapp:'واتساب',
  hodoory:'موقع حضوري',referral:'موقع تاني',facebook_link:'لينك جوه فيسبوك',instagram_link:'لينك جوه إنستجرام',tiktok_link:'لينك جوه تيك توك',snapchat_link:'لينك جوه سناب',returning:'زائر راجع',link:'لينك اتبعت أو كتب الرابط'};
export const ROLES:Record<string,string>={owner:'صاحب الشركة',hr:'موارد بشرية',manager:'مدير فرع',employee:'موظف'};
export const EVENTS:Record<string,string>={view:'فتح',signup_start:'بدأ التسجيل والدفع',login:'سجّل دخول',tour:'جرّب الجولة',chat_start:'بدأ المحادثة'};
export const VIEWS:Record<string,string>={plans:'الأسعار',register:'التسجيل',login:'الدخول',reset:'استعادة كلمة المرور'};

/** Egyptian mobile to an international WhatsApp number. */
export function waNumber(phone?:string|null){if(!phone)return'';let p=phone.replace(/[^\d+]/g,'');if(p.startsWith('+'))return p.slice(1);if(p.startsWith('00'))return p.slice(2);if(/^01\d{9}$/.test(p))return'2'+p;return p}
export function fillSnippet(body:string,vars:{name?:string;company?:string}){const first=(vars.name||'').trim().split(/\s+/)[0]||'';return body.replaceAll('{name}',first).replaceAll('{company}',vars.company||'').replace(/\s+([،,.])/g,'$1').replace(/ {2,}/g,' ').trim()}
export function ago(at:string|null|undefined,now=Date.now()){if(!at)return'';const m=Math.max(0,Math.round((now-new Date(at).getTime())/60000));if(m<1)return'دلوقتي';if(m<60)return m+' د';const h=Math.floor(m/60);if(h<24)return h+' س';const d=Math.floor(h/24);return d+' يوم'}
export function waitLevel(at:string|null|undefined,now=Date.now()){if(!at)return'';const m=(now-new Date(at).getTime())/60000;return m<5?'ok':m<15?'warn':'late'}
