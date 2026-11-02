// Read-only invalidations: bound bursts without starving a continuously changing workspace.
// Explicit user refreshes and all write commands bypass this scheduler.
export function backgroundRefresh(run:()=>Promise<unknown>,options:{interval?:number;debounce?:number;now?:()=>number;setTimer?:(fn:()=>void,ms:number)=>unknown;clearTimer?:(timer:unknown)=>void}={}){
 const interval=options.interval??5000,debounce=options.debounce??350,now=options.now??(()=>performance.now());
 const setTimer=options.setTimer??((fn,ms)=>setTimeout(fn,ms)),clearTimer=options.clearTimer??(timer=>clearTimeout(timer as ReturnType<typeof setTimeout>));
 let timer:unknown,scheduled=false,running=false,dirty=false,stopped=false,last=-Infinity;
 function schedule(){if(stopped||running||scheduled||!dirty)return;scheduled=true;timer=setTimer(flush,Math.max(debounce,last+interval-now()));}
 function flush(){scheduled=false;timer=undefined;if(stopped||!dirty)return;dirty=false;running=true;last=now();
  void Promise.resolve().then(()=>{if(!stopped)return run()}).catch(()=>{/* background reads retain the existing workspace on error */}).finally(()=>{running=false;schedule()});
 }
 return{request(){if(stopped)return;dirty=true;schedule()},stop(){stopped=true;dirty=false;if(scheduled)clearTimer(timer);scheduled=false;timer=undefined}};
}
