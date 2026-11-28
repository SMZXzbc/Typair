import test from 'node:test';
import assert from 'node:assert/strict';
import {DraftPump,writingChange,writingUnits} from '../web/writing-core.js';
import {nativeClient} from '../harmony/tests/native-runtime.mjs';
import {createApp} from '../server/app.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('writing edits retain unchanged runs and whole emoji/combining clusters in native and browser',()=>{
 const native=nativeClient().loadSource('model/WritingCore');
 for(const [before,after] of [['今天看到很漂亮的灯。','今天看到很像月亮的灯。'],['一起👨‍👩‍👧‍👦看🇨🇳','一起👩🏽‍💻看🇨🇳'],['cafe\u0301','cafe\u0301!'],['想你',''],['','第一句话'],['换行\r\n下一句','换行\r\n另一句']]){
  const change=writingChange(before,after);assert.equal(change.prefix+change.changed+change.suffix,after);assert.deepEqual(JSON.parse(JSON.stringify(native.writingChange(before,after))),change);assert.deepEqual([...native.writingUnits(after)],writingUnits(after));
 }
 assert.deepEqual(writingUnits('👨‍👩‍👧‍👦👩🏽‍💻🇨🇳e\u0301'),['👨‍👩‍👧‍👦','👩🏽‍💻','🇨🇳','e\u0301']);
 assert.deepEqual(writingChange('很漂亮的灯','很像月亮的灯'),{prefix:'很',changed:'像月',suffix:'亮的灯'});
});
test('continuous typing publishes before a pause and coalesces slow requests to the newest draft',async()=>{
 for(const Pump of [DraftPump,nativeClient().loadSource('model/WritingCore').DraftPump]){
  let text='',active=0,maxActive=0;const sent=[];
  const pump=new Pump(async()=>{active++;maxActive=Math.max(maxActive,active);sent.push(text);await delay(70);active--;},15);
  for(let i=0;i<18;i++){text+='字';pump.request();await delay(10);}
  assert.ok(sent.length>=2,'continuous input must publish before it stops');await delay(180);assert.equal(sent.at(-1),text);assert.equal(maxActive,1);assert.ok(sent.length<8);pump.reset();
 }
});
test('reset drops queued drafts and old completion cannot restart a cancelled publisher',async()=>{
 for(const Pump of [DraftPump,nativeClient().loadSource('model/WritingCore').DraftPump]){let count=0,release;const pump=new Pump(async()=>{count++;await new Promise(resolve=>release=resolve);},5);pump.request(true);await delay(15);pump.request();pump.reset();release();await delay(30);assert.equal(count,1);pump.request();pump.reset();await delay(15);assert.equal(count,1);}
});
test('writing preferences default safely, validate enums and expose author style without changing content',async t=>{
 const app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());const origin=`http://127.0.0.1:${port}/api`;
 async function api(path,account,body,method=body?'POST':'GET'){const response=await fetch(origin+path,{method,headers:{...(account?{Authorization:'Bearer '+account.token}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const value=await response.json();return{status:response.status,...value};}
 const a=(await api('/auth/register',null,{username:'writing_api',nickname:'甲',password:'password123'})).data;
 let prefs=(await api('/chat/preferences',a)).data;assert.equal(prefs.writerFont,'hand');assert.equal(prefs.readerFont,'original');
 for(const body of [{writerFont:'remote-font'},{writerInk:'#000'},{readerFont:'https://font.invalid'}])assert.equal((await api('/chat/preferences',a,body,'PATCH')).status,400);
 prefs=(await api('/chat/preferences',a,{writerFont:'book',writerInk:'blue',readerFont:'clear'},'PATCH')).data;assert.equal(prefs.writerFont,'book');
 const room=(await api('/rooms',a,{privacyVersion:1,})).data;const sent=(await api(`/conversations/${room.id}/messages`,a,{text:'文字仍然是原文',clientMessageId:'writing-style-message'})).data;assert.deepEqual(sent.writingStyle,{font:'book',ink:'blue'});assert.equal(sent.text,'文字仍然是原文');
 await api('/chat/preferences',a,{stickerPack:'doodle'},'PATCH');prefs=(await api('/chat/preferences',a)).data;assert.equal(prefs.writerFont,'book');assert.equal(prefs.readerFont,'clear');
});
