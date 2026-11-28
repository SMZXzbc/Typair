import test from 'node:test';
import assert from 'node:assert/strict';
import {resampleTrail,sampleTrail} from '../web/sticker-flight.js';
import {nativeClient} from '../harmony/tests/native-runtime.mjs';
test('trajectory resampling preserves a drawn arc and native/browser playback agree',()=>{
 const points=Array.from({length:120},(_,i)=>({x:i/119,y:.8-.6*Math.sin(Math.PI*i/119)})),path=resampleTrail(points);
 assert.equal(path.length,48);assert.deepEqual(path[0],points[0]);assert.ok(Math.abs(path.at(-1).y-points.at(-1).y)<1e-8);assert.ok(sampleTrail(path,.5).y<.21);
 const native=nativeClient().loadSource('model/StickerFlight'),nativePath=native.resampleTrail(points);
 for(const p of [0,.1,.25,.5,.75,.9,1]){const a=sampleTrail(path,p),b=native.sampleTrail(nativePath,p);assert.ok(Math.abs(a.x-b.x)<1e-8&&Math.abs(a.y-b.y)<1e-8);}
});
test('native drag supports own and peer targets with bounded trace, and cancellation cannot send',()=>{
 const {StickerDragState}=nativeClient().loadSource('model/StickerDragState'),drag=new StickerDragState(),scene={x:0,y:0,width:400,height:800},peer={x:20,y:50,width:360,height:300},own={x:20,y:430,width:360,height:260};
 drag.begin('jelly-hug','room','me','emoji');for(let i=0;i<300;i++)drag.moveBetween(peer,own,scene,30+i,550+Math.sin(i/25)*80);
 const point=drag.take('room','me');assert.equal(point.target,'sender');assert.ok(point.trail.length>=2&&point.trail.length<=64);assert.ok(point.trail.every(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1));
 drag.begin('doodle-hug','room','me','emoji');drag.moveBetween(peer,own,scene,170,180);assert.equal(drag.take('room','me').target,'recipient');
 drag.begin('jelly-hug','room','me','emoji');drag.moveBetween(peer,own,scene,5,5);assert.equal(drag.take('room','me'),null);
});
