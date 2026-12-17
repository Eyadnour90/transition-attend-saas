import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),ts=require('typescript'),code=ts.transpileModule(readFileSync('lib/live-camera.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2017}}).outputText;
class Target extends EventTarget{emit(name){this.dispatchEvent(new Event(name))}}
class Track extends Target{readyState='live';muted=false;stops=0;stop(){this.stops++;this.readyState='ended'}}
function harness(){
 let time=0,nextId=0;const timers=new Map(),requests=[],states=[],doc=new Target(),win=new Target();doc.visibilityState='visible';
 const video=new Target();Object.assign(video,{paused:true,readyState:0,videoWidth:0,videoHeight:0,srcObject:null,playCount:0,failPlay:false});
 video.pause=()=>{video.paused=true};video.play=()=>{video.playCount++;if(video.failPlay)return Promise.reject(new Error('autoplay blocked'));video.paused=false;return Promise.resolve()};
 const navigator={mediaDevices:{getUserMedia:constraints=>{assert.equal(constraints.audio,false);assert.equal(constraints.video.facingMode.ideal,'environment');return new Promise((resolve,reject)=>requests.push({resolve,reject}))}}};
 const exports={};new Function('exports','navigator','document','window','setTimeout','clearTimeout',code)(exports,navigator,doc,win,(callback,delay)=>{const id=++nextId;timers.set(id,{callback,due:time+delay});return id},id=>timers.delete(id));
 const api=exports.openLiveCamera(video,state=>states.push(state));
 return {api,requests,states,video,doc,win,timers,navigator,phase:()=>states.at(-1)?.phase,
  advance(ms){time+=ms;for(const [id,timer] of [...timers])if(timer.due<=time){timers.delete(id);timer.callback()}},
  frame(){video.readyState=2;video.videoWidth=1280;video.videoHeight=720;video.emit('loadeddata');video.emit('playing')},
  hidden(){doc.visibilityState='hidden';doc.emit('visibilitychange')},visible(){doc.visibilityState='visible';doc.emit('visibilitychange')},
  stream(){const track=new Track();return {track,getTracks:()=>[track],getVideoTracks:()=>[track]}}
 };
}
const flush=async()=>{for(let i=0;i<6;i++)await Promise.resolve()};
// Waiting longer than the old 15-second limit must still accept subsequent permission.
let h=harness();h.advance(30000);assert.equal(h.phase(),'permission');assert.equal(h.requests.length,1);const slow=h.stream();h.requests[0].resolve(slow);await flush();h.frame();assert.equal(h.phase(),'ready');assert.equal(h.api.canCapture(),true);assert.equal(slow.track.stops,0);h.api.stop();assert.equal(slow.track.stops,1);assert.equal(h.timers.size,0);
// Playback failures can be retried with the same stream directly from a user click.
h=harness();h.video.failPlay=true;const blocked=h.stream();h.requests[0].resolve(blocked);await flush();assert.equal(h.phase(),'error');assert.equal(h.api.canCapture(),false);h.video.failPlay=false;h.api.retry();h.frame();await flush();assert.equal(h.api.canCapture(),true);assert.equal(h.requests.length,1);assert.equal(h.video.playCount,2);h.api.stop();
// Backgrounding releases the camera; returning acquires one new session, not two.
h=harness();const first=h.stream();h.requests[0].resolve(first);await flush();h.frame();h.hidden();assert.equal(first.track.stops,1);assert.equal(h.api.canCapture(),false);h.visible();h.win.emit('pageshow');assert.equal(h.requests.length,2);const resumed=h.stream();h.requests[1].resolve(resumed);await flush();h.frame();assert.equal(h.api.canCapture(),true);first.track.emit('ended');assert.equal(h.phase(),'ready');h.api.stop();assert.equal(resumed.track.stops,1);assert.equal(h.timers.size,0);
// Permission rejection is not retried automatically through focus/visibility events.
h=harness();h.requests[0].reject({name:'NotAllowedError'});await flush();assert.equal(h.phase(),'error');h.hidden();h.visible();h.win.emit('pageshow');assert.equal(h.requests.length,1);h.api.retry();assert.equal(h.requests.length,2);const allowed=h.stream();h.requests[1].resolve(allowed);await flush();h.frame();assert.equal(h.api.canCapture(),true);h.api.stop();
// Preview timeout begins only after permission. No late event can mark a released stream ready.
h=harness();const noFrames=h.stream();h.requests[0].resolve(noFrames);await flush();h.advance(15000);assert.equal(h.phase(),'error');assert.equal(noFrames.track.stops,1);h.frame();assert.equal(h.api.canCapture(),false);h.api.retry();assert.equal(h.requests.length,2);h.api.stop();
// Cancel while the system prompt is pending; a late camera grant is stopped with no UI writes.
h=harness();const before=h.states.length;h.api.stop();const cancelled=h.stream();h.requests[0].resolve(cancelled);await flush();assert.equal(cancelled.track.stops,1);assert.equal(h.states.length,before);h.visible();h.win.emit('pageshow');assert.equal(h.requests.length,1);
// System interruption cannot produce a capture from a muted or ended track.
h=harness();const interrupted=h.stream();h.requests[0].resolve(interrupted);await flush();h.frame();interrupted.track.muted=true;interrupted.track.emit('mute');assert.equal(h.api.canCapture(),false);h.frame();assert.equal(h.phase(),'preview');interrupted.track.muted=false;interrupted.track.emit('unmute');await flush();h.frame();assert.equal(h.api.canCapture(),true);interrupted.track.readyState='ended';interrupted.track.emit('ended');assert.equal(h.phase(),'error');assert.equal(h.api.canCapture(),false);h.api.stop();
// Returning while the original prompt is pending must never create concurrent camera requests.
h=harness();h.hidden();h.visible();h.api.retry();assert.equal(h.requests.length,1);const pending=h.stream();h.requests[0].resolve(pending);await flush();h.frame();assert.equal(h.api.canCapture(),true);h.api.stop();
console.log('PASS: slow permission prompts, direct playback retry, pause/resume, no duplicate requests, denied permission handling, post-grant preview timeout, cancellation and resource cleanup; muted/ended cameras cannot capture.');
h=harness();h.advance(35000);assert.equal(h.phase(),'error');h.api.retry();assert.equal(h.requests.length,2);
const abandoned=h.stream();h.requests[0].resolve(abandoned);await flush();assert.equal(abandoned.track.stops,1);
const fresh=h.stream();h.requests[1].resolve(fresh);await flush();h.frame();assert.ok(h.api.canCapture());h.api.stop();
