// pg Pool.end() can resolve before the final client socket's remove event.
// Wait for public remove events before stopping the disposable PostgreSQL server.
export function trackPoolDrain(pool){
 const clients=new Set();let notify=()=>{};
 const connected=client=>clients.add(client),removed=client=>{clients.delete(client);notify()};
 pool.on('connect',connected);pool.on('remove',removed);
 return async function close(){let timer;const drained=new Promise((resolve,reject)=>{notify=()=>{if(!clients.size)resolve()};notify();timer=setTimeout(()=>reject(Error('QA_POOL_DRAIN_TIMEOUT')),5000)});
  try{await Promise.all([pool.end(),drained])}finally{clearTimeout(timer);pool.off('connect',connected);pool.off('remove',removed)}
 };
}
