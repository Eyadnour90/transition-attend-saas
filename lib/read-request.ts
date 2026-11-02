// Bound reads only. Never time out and silently retry a write/payment command.
export async function readRequest<T>(read:(signal:AbortSignal)=>PromiseLike<T>,milliseconds=10000):Promise<T>{
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([Promise.resolve().then(()=>read(controller.signal)),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('READ_TIMEOUT'))},milliseconds)})])}
  finally{clearTimeout(timer)}
}
export function readSequence(){let current=0;return{next:()=>++current,isCurrent:(id:number)=>id===current,invalidate:()=>{current++}}}
