import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeClient} from './native-runtime.mjs';
import {createApp} from '../../server/app.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,why){for(let i=0;i<220;i++){if(check())return;await delay(20);}assert.fail(why);}
const json=value=>JSON.parse(JSON.stringify(value));
test('actual native controllers sync caret-only changes, composed text, all marks, private state and immutable rich sends',async t=>{
 const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),ar=nativeClient(),br=nativeClient(),a=ar.chat,b=br.chat;
 t.after(async()=>{ar.faults.release?.();br.faults.release?.();a.dispose();b.dispose();ar.social.dispose();br.social.dispose();await app.close();});
 for(const [client,name]of [[a,'native_pen_a'],[b,'native_pen_b']]){await client.initialize();await client.saveServer(`http://127.0.0.1:${port}`);await client.authenticate(name,'password123',name,true);}
 const request=await a.socialRequest('/friends/requests',JSON.stringify({userId:b.user.id}));await b.socialRequest('/friends/requests/'+request.id+'/accept','{}');await a.openFriend(b.user.id);await b.openFriend(a.user.id);await until(()=>a.bothPresent&&b.bothPresent,'not together');
 const text='今天一起看月亮👩🏽‍💻';a.changeText(text);a.changeSelection(2,2,true);await until(()=>b.peerText===text&&b.peerSelection?.start===2,'caret missing');
 a.changeSelection(3,3,true);await until(()=>b.peerSelection?.start===3,'cursor-only update missing');assert.equal(b.peerText,text);
 for(const kind of ['highlight','underline','circle','strike']){a.changeSelection(2,4,true);a.markText(kind,'purple');await until(()=>b.peerTextMarks.some(m=>m.kind===kind),'missing '+kind);}
 const original=json(a.ownTextMarks);a.changeText('嗯，'+text);await until(()=>b.peerText==='嗯，'+text,'prefix missing');assert.ok(b.peerTextMarks.every(m=>m.start===4&&m.end===6));
 a.changeSelection(4,6,true);a.markText('clear');await until(()=>b.peerTextMarks.length===0,'clear missing');a.undoTextMark();await until(()=>b.peerTextMarks.length===4,'undo missing');
 const before=b.peerText;a.changeText(before+'wo xiang ni',true);await delay(180);assert.equal(b.peerText,before);a.changeText(before+'我想你',false);await until(()=>b.peerText.endsWith('我想你'),'IME commit missing');assert.equal(b.peerTextMarks.length,4);
 await a.setDraftSharing(false);await until(()=>!b.peerTyping,'private draft not cleared');assert.equal(b.peerSelection,null);assert.equal(b.peerTextMarks.length,0);await a.setDraftSharing(true);await until(()=>b.peerTyping&&b.peerTextMarks.length===4,'restore missing');
 a.changeSelection(0,0,false);await until(()=>b.peerSelection?.focused===false,'blur did not hide cursor');
 const id=a.current.id;ar.faults.dropPath='/api/conversations/'+id+'/messages';await a.send();await until(()=>b.latestPeer?.textMarks?.length===4,'sent marks missing');await a.send();
 assert.equal(app.db.prepare('SELECT count(*) AS n FROM messages WHERE conversation_id=?').get(id).n,1);assert.equal(b.latestPeer.selection,undefined);await b.showHistory();assert.equal(b.messages.at(-1).textMarks.length,4);
 a.changeText('');assert.equal(a.ownTextMarks.length,0);a.changeText('新一句');a.changeSelection(0,1,true);a.markText('circle');assert.equal(a.ownTextMarks.length,1);a.dispose();a.dispose();assert.equal(original.length,4);
});
