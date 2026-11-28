import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { nativeClient } from './native-runtime.mjs';
import { createApp } from '../../server/app.mjs';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for(let i=0;i<200;i++){if(check())return;await delay(20);}assert.fail('Timed out'); }
async function fixture(t) {
  const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),runtime=nativeClient();
  t.after(async()=>{runtime.faults.release?.();runtime.loadSource('model/ChatMediaStore').chatMedia.clear();runtime.social.dispose();runtime.chat.dispose();await delay(30);await app.close();});
  await runtime.chat.initialize();await runtime.chat.saveServer(`http://127.0.0.1:${port}`);await runtime.chat.authenticate('gallery_'+port,'password123','图片测试',true);await until(()=>runtime.chat.connected);await runtime.chat.createRoom();
  const bytes=await sharp({create:{width:90,height:60,channels:3,background:'#a392c8'}}).jpeg().toBuffer();
  return {...runtime,bytes:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
}
test('native image holder preserves native object identity and its non-enumerable methods',async()=>{
  const runtime=nativeClient(),{ImageFrame}=runtime.loadSource('model/ImageFrame'),frame=new ImageFrame();
  const pixel={};Object.defineProperty(pixel,'getImageInfo',{value:async()=>({size:{width:8,height:6}})});
  frame.set(pixel);assert.equal(frame.bitmap,pixel);assert.equal((await frame.bitmap.getImageInfo()).size.width,8);frame.set(null);assert.equal(frame.bitmap,null);assert.equal(frame.revision,2);runtime.social.dispose();runtime.chat.dispose();
});
test('native own uploaded chat images open repeatedly and boundary swipes do not close the gallery',{timeout:15000},async t=>{
  const runtime=await fixture(t),{chat}=runtime,gallery=runtime.loadSource('model/ChatMediaStore').chatMedia;
  await chat.uploadChatMedia(runtime.bytes,'image');const id=chat.attachmentDrafts[0].id;await chat.send();
  for(let i=0;i<20;i++){await gallery.open([id],0);assert.equal(gallery.bitmap,gallery.frame.bitmap);assert.equal(typeof gallery.frame.bitmap.getImageInfo,'function');assert.equal(gallery.ids[0],id);await gallery.open([id],-1);assert.equal(gallery.ids[0],id);gallery.close();assert.equal(gallery.frame.bitmap,null);}
  assert.ok(runtime.metrics.decodedPixels<=2,'Thumbnail and full preview decode must be reused');
});
test('native closing an own-image preview while its bytes are delayed never reopens a stale image',{timeout:15000},async t=>{
  const runtime=await fixture(t),{chat,faults}=runtime,gallery=runtime.loadSource('model/ChatMediaStore').chatMedia;
  await chat.uploadChatMedia(runtime.bytes,'image');const id=chat.attachmentDrafts[0].id;await chat.send();
  faults.holdMethod='GET';faults.holdPath='/api/chat/media/'+id;
  const pending=gallery.open([id],0);await until(()=>faults.held);gallery.close();faults.release();await pending;
  assert.equal(gallery.frame.bitmap,null);assert.deepEqual([...gallery.ids],[]);assert.equal(gallery.loading,false);
  await gallery.open([id],0);assert.ok(gallery.frame.bitmap);gallery.clear();assert.equal(gallery.frame.bitmap,null);
});
test('native own profile media uses the same reference-safe frame and clears it on close',{timeout:15000},async t=>{
  const runtime=await fixture(t),media=await runtime.social.upload(runtime.bytes,'avatar');
  for(let i=0;i<6;i++){await runtime.social.openMedia([media.id],0);assert.ok(runtime.social.viewerFrame.bitmap);assert.equal(runtime.social.viewerFrame.bitmap,runtime.social.viewerBitmap);runtime.social.closeMedia();assert.equal(runtime.social.viewerFrame.bitmap,null);}
});
test('native confirmed location retains typing drafts and retries one immutable formal message',{timeout:15000},async t=>{
  const {chat}=await fixture(t),point={latitude:23.123456,longitude:113.123456,accuracy:25,label:'我的位置'};
  chat.changeText('这句话还在输入');await chat.sendLocation(point,'native-location-retry');await chat.sendLocation(point,'native-location-retry');
  assert.equal(chat.ownText,'这句话还在输入');assert.equal(chat.ownSent,false);assert.equal(chat.latestOwn.kind,'location');assert.deepEqual({...chat.latestOwn.location},point);
  const result=await chat.socialRequest(`/conversations/${chat.current.id}/messages?limit=20`);assert.equal(result.messages.filter(m=>m.clientMessageId==='native-location-retry').length,1);
  const found=await chat.socialRequest(`/conversations/${chat.current.id}/search?q=${encodeURIComponent('位置')}`);assert.equal(found.messages.length,1);
});
