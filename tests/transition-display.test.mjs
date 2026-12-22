import test from 'node:test';
import assert from 'node:assert/strict';
import {displayRequest} from '../lib/transition/display.ts';
import {attendanceLocation} from '../lib/attendance-location.ts';
test('Suppress only retired import shadows, preserve real rejections',()=>{
 const shadow={legacyId:'q',status:'rejected',decision:'تم سحب أو مراجعة الطلب في النظام السابق'};
 assert.equal(displayRequest(shadow),false);
 assert.equal(displayRequest({...shadow,decision:'رفض المدير'}),true);
 assert.equal(displayRequest({...shadow,legacyId:undefined}),true);
});
test('Attendance drops stale and imprecise fixes and releases the GPS watch on cancellation',async()=>{
 let deliver,closed=0;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:{watchPosition(fn){deliver=fn;return 4},clearWatch(id){assert.equal(id,4);closed++}}}});
 const c=new AbortController(),p=attendanceLocation(c.signal);
 const fix=(accuracy,age)=>({timestamp:Date.now()-age,coords:{accuracy,latitude:30,longitude:31}});
 deliver(fix(80,0));deliver(fix(5,50000));assert.equal(closed,0);
 deliver(fix(6,0));assert.equal((await p).coords.accuracy,6);assert.equal(closed,1);
 const next=attendanceLocation(c.signal);c.abort();await assert.rejects(next,/INVALID_LOCATION/);assert.equal(closed,2);
});
