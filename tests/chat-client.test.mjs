import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteGrapheme, messageLabel, hasDraftContent } from '../web/chat-ui.js';
import { pcmWav } from '../web/voice-recorder.js';
import { sanitizeVoice } from '../server/chat-features.mjs';
import { PrivateMediaCache } from '../web/private-media-cache.js';

test('emoji delete preserves complete ZWJ, tone, flag, variation and selected text', () => {
  for (const emoji of ['👨‍👩‍👧‍👦','👍🏽','🇨🇳','❤️‍🩹','1️⃣']) {
    const text='你好'+emoji;
    assert.deepEqual(deleteGrapheme(text,text.length,text.length),{text:'你好',cursor:2});
  }
  assert.deepEqual(deleteGrapheme('前段❤️后段',2,4),{text:'前段后段',cursor:2});
  assert.deepEqual(deleteGrapheme('',0,0),{text:'',cursor:0});
});

test('a captionless rich draft or pending upload blocks an unrelated own-device snapshot overwrite', () => {
  for(const draft of [{text:'' ,stickerId:'hug'},{text:'',attachments:[{id:'pending-image'}]},{text:'',voiceBlob:new Blob(['pcm'])},{text:'',preparingAttachments:3},{text:'',reply:{id:'reply-target'}},{text:'',reference:{type:'topic',id:'quoted-topic'}},{text:' ' }])assert.equal(hasDraftContent(draft),true);
  assert.equal(hasDraftContent({text:'',stickerId:'',attachments:[]}),false);
});

test('recorded PCM at native 48k/44.1k rates produces interoperable bounded 16k voice', async () => {
  for (const rate of [48000,44100,16000]) {
    const samples=Float32Array.from({length:rate},(_,i)=>Math.sin(i/8));
    const wav=pcmWav([samples.subarray(0,Math.floor(rate/2)),samples.subarray(Math.floor(rate/2))],rate);
    const checked=sanitizeVoice(Buffer.from(await wav.arrayBuffer()));
    assert.equal(checked.durationMs,1000);assert.equal(checked.size,32044);assert.equal(checked.mime,'audio/wav');
  }
  const wav=pcmWav([new Float32Array(16000*61)],16000);
  assert.equal(sanitizeVoice(Buffer.from(await wav.arrayBuffer())).durationMs,60000);
});

test('chat rich message summaries remain readable without media pixels', () => {
  assert.equal(messageLabel({kind:'image',text:''}),'[图片]');
  assert.equal(messageLabel({kind:'voice',text:'今晚见'}),'今晚见');
  assert.match(messageLabel({stickerId:'hug',text:''}),/抱抱/);
});

test('chat media cache uses private chat endpoint and revokes on session replacement', async t => {
  let token='first';const calls=[];
  const cache=new PrivateMediaCache({token:()=>token,path:id=>`/api/chat/media/${encodeURIComponent(id)}`,fetchImpl:async(url,options)=>{calls.push([url,options.headers.Authorization]);return new Response(new Blob(['wave'],{type:'audio/wav'}));}});
  t.after(()=>cache.clear());const url=await cache.get('a/b');assert.equal(await(await fetch(url)).text(),'wave');
  assert.deepEqual(calls[0],['/api/chat/media/a%2Fb','Bearer first']);token='second';await cache.get('a/b');
  await assert.rejects(fetch(url));assert.deepEqual(calls[1],['/api/chat/media/a%2Fb','Bearer second']);
});

test('retrying one failed media item cancels its old load and cannot delete a newer request', async t => {
  let resolveOld,calls=0;
  const cache=new PrivateMediaCache({token:()=> 'account',fetchImpl:async()=>{calls++;if(calls===1)return new Promise(resolve=>{resolveOld=resolve;});return new Response(new Blob(['fresh']));}});
  t.after(()=>cache.clear());
  const old=cache.get('voice');const rejection=assert.rejects(old,/暂停/);await Promise.resolve();cache.forget('voice');
  const fresh=await cache.get('voice');resolveOld(new Response(new Blob(['obsolete'])));await rejection;
  assert.equal(await(await fetch(fresh)).text(),'fresh');assert.equal(await cache.get('voice'),fresh);assert.equal(calls,2);
  cache.forget('voice');await assert.rejects(fetch(fresh));
});
