'use client';
import{useEffect,useRef,useState}from'react';
import PaymentResult,{type PaymentState}from'../../../components/payment-result';
import{verifiedCheckout}from'../../../lib/billing';
import{getClient}from'../../../lib/client';
import{readEnrollment,clearEnrollment}from'../../../lib/enrollment';
import{readRequest}from'../../../lib/read-request';
import{authErrorText}from'../../../lib/auth-errors';
import{confirmedPayment,paymentSeconds,paymentTransaction,paymentWorkspace,type PaymentReceipt}from'../../../lib/payment-return';
import type{Lang}from'../../../lib/types';
export default function PaymentReturn(){
 const[lang,setLang]=useState<Lang>('ar'),[state,setState]=useState<PaymentState>('checking'),[receipt,setReceipt]=useState<PaymentReceipt|null>(null),[version,setVersion]=useState(0),[deadline,setDeadline]=useState(0),[seconds,setSeconds]=useState(5),[opening,setOpening]=useState(false),[error,setError]=useState(''),[authBusy,setAuthBusy]=useState(false);const failedEnrollment=useRef(''),restoring=useRef(false),transaction=useRef(''),generation=useRef(0),confirmedUser=useRef(''),openingLock=useRef(false),loginLock=useRef(false);
 useEffect(()=>{try{if(localStorage.getItem('attend-lang')==='en')setLang('en')}catch{}const client=getClient();const sub=client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&!restoring.current)){generation.current++;confirmedUser.current='';setReceipt(null);setDeadline(0);setVersion(v=>v+1)}}).data.subscription;return()=>sub?.unsubscribe()},[]);
 useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';try{localStorage.setItem('attend-lang',lang)}catch{}},[lang]);
 useEffect(()=>{let active=true,timer:ReturnType<typeof setTimeout>;const started=Date.now(),client=getClient();transaction.current=paymentTransaction(location.search);history.replaceState(null,'',location.pathname+(transaction.current?'?id='+encodeURIComponent(transaction.current):''));setReceipt(null);setDeadline(0);setState('checking');setError('');const actorGeneration=generation.current;
  async function check(){if(!transaction.current&&!readEnrollment()){setState('invalid');return}try{if(!client)throw Error('NOT_CONNECTED');const enrollment=readEnrollment();
if(enrollment){
const handoff=await readRequest(signal=>client.functions.invoke('billing-enroll',{body:{action:'finish',token:enrollment,transactionId:transaction.current},signal}));
if(!active||generation.current!==actorGeneration)return;if(handoff.error)throw handoff.error;
if(handoff.data?.state==='confirmed'&&handoff.data.session){
restoring.current=true;
try{
 const signed=await client.auth.setSession(handoff.data.session);
 if(signed.error||!signed.data.session)throw Error('SIGNIN_REQUIRED');
}catch{
 if(active&&generation.current===actorGeneration){
  failedEnrollment.current=enrollment;setState('signin');
  setError(lang==='ar'?'تم تأكيد الدفع. سجّل الدخول لاستكمال فتح حسابك من غير ما تدفع تاني.':'Payment confirmed. Sign in to continue without paying again.');
 }
 return;
}finally{restoring.current=false}
if(!active||generation.current!==actorGeneration)return;
if(readEnrollment()===enrollment)clearEnrollment();
try{sessionStorage.removeItem('hodoory-profile-draft')}catch{}
setVersion(v=>v+1);return;
}
if(handoff.data?.state==='signin'){clearEnrollment();setState('signin');return}
if(['failed','reversed','review','expired'].includes(handoff.data?.state)){setState(handoff.data.state==='expired'?'failed':handoff.data.state);return}
if(Date.now()-started>=90000){setState('unconfirmed');return}setState(handoff.data?.state==='activating'?'activating':'waiting');timer=setTimeout(()=>void check(),2000);return;
}
const auth=await readRequest(()=>client.auth.getUser());if(!active||generation.current!==actorGeneration)return;if(!auth.data.user){setState('signin');return}if(auth.error)throw auth.error;const result=await readRequest(signal=>client.rpc('hodoory_payment_status',{p_transaction_id:transaction.current}).abortSignal(signal));if(!active||generation.current!==actorGeneration)return;if(result.error)throw result.error;const verified=confirmedPayment(result.data,transaction.current);if(verified){confirmedUser.current=auth.data.user.id;setReceipt(verified);setState('confirmed');setSeconds(5);setDeadline(Date.now()+5000);return}if(['failed','reversed','review'].includes(result.data?.status)){setState(result.data.status as PaymentState);return}if(Date.now()-started>=90000){setState('unconfirmed');return}setState(result.data?.status==='activating'?'activating':'waiting');timer=setTimeout(()=>void check(),2000)}catch{if(active&&generation.current===actorGeneration)setState('error')}}
  void check();return()=>{active=false;clearTimeout(timer)};
 },[version]);
 async function openWorkspace(){if(!receipt||openingLock.current)return;openingLock.current=true;setOpening(true);const actorGeneration=generation.current;try{const c=getClient();if(!c)throw Error();const auth=await readRequest(()=>c.auth.getUser());if(auth.error||!auth.data.user||auth.data.user.id!==confirmedUser.current||actorGeneration!==generation.current)throw Error();const result=await readRequest(signal=>c.rpc('hodoory_payment_status',{p_transaction_id:receipt.transactionId}).abortSignal(signal));const verified=confirmedPayment(result.data,receipt.transactionId);if(result.error||!verified||verified.tenantId!==receipt.tenantId||actorGeneration!==generation.current)throw Error();try{localStorage.setItem('hodoory-company-last',verified.tenantId)}catch{}location.replace(paymentWorkspace(verified))}catch{if(actorGeneration===generation.current){setReceipt(null);setDeadline(0);setState('error')}}finally{openingLock.current=false;setOpening(false)}}
 useEffect(()=>{if(!deadline||!receipt)return;const timer=setInterval(()=>{const remaining=paymentSeconds(deadline);setSeconds(remaining);if(remaining===0){clearInterval(timer);void openWorkspace()}},100);return()=>clearInterval(timer)},[deadline,receipt]);
 async function login(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(loginLock.current)return;loginLock.current=true;setAuthBusy(true);setError('');const form=new FormData(e.currentTarget);try{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const result=await c.auth.signInWithPassword({email:String(form.get('email')||'').trim(),password:String(form.get('password')||'')});if(result.error)throw result.error;if(result.data.session&&failedEnrollment.current&&readEnrollment()===failedEnrollment.current){clearEnrollment();failedEnrollment.current='';}setVersion(v=>v+1)}catch(reason){setError(authErrorText(reason,lang,'subscriber'))}finally{loginLock.current=false;setAuthBusy(false)}}
 async function retryPayment(){if(loginLock.current)return;const token=readEnrollment();if(!token){location.assign('/');return}loginLock.current=true;setAuthBusy(true);setError('');try{const c=getClient();if(!c)throw Error('NOT_CONNECTED');const result=await c.functions.invoke('billing-enroll',{body:{action:'retry',token}});if(result.data?.state==='expired'||result.data?.state==='signin'){clearEnrollment();location.assign('/');return}if(result.error||!result.data?.url)throw Error(result.data?.error||'PAYMOB_UNAVAILABLE');location.assign(verifiedCheckout(result.data))}catch(reason){setError(authErrorText(reason,lang,'subscriber'))}finally{loginLock.current=false;setAuthBusy(false)}}
 return <PaymentResult lang={lang}state={state}receipt={receipt}seconds={seconds}opening={opening}error={error}authBusy={authBusy}onPaymentRetry={()=>void retryPayment()}onLanguage={()=>setLang(lang==='ar'?'en':'ar')}onRetry={()=>setVersion(v=>v+1)}onOpen={()=>void openWorkspace()}onLogin={e=>void login(e)}/>;
}

