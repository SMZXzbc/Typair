import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeClient} from './native-runtime.mjs';
import {createApp} from '../../server/app.mjs';
import {historyRows,historyImageSize} from '../../web/history-paper.js';
test('native history rows match browser grouping and preserve incremental keys when older rows arrive',()=>{
 const runtime=nativeClient(),model=runtime.loadSource('model/HistoryPaper'),source=new model.HistoryRowData(),events=[];
 const a={id:'a',senderId:'a',createdAt:'2026-10-17T15:58:00Z'},b={id:'b',senderId:'a',createdAt:'2026-10-17T15:59:00Z'},c={id:'c',senderId:'b',createdAt:'2026-10-17T16:00:00Z'};
 source.registerDataChangeListener({onDataReloaded(){events.push('reload');},onDataAdd(index){events.push('add:'+index);},onDataChange(index){events.push('change:'+index);}});source.update([b,c]);events.length=0;source.update([a,b,c]);assert.deepEqual(events,['add:0','change:1']);assert.deepEqual(Array.from({length:source.totalCount()},(_,index)=>JSON.parse(JSON.stringify(source.getData(index)))),historyRows([a,b,c]));
 assert.deepEqual({...model.historyImageSize({width:1200,height:800})},historyImageSize({width:1200,height:800}));assert.deepEqual(JSON.parse(JSON.stringify(model.historyTextRuns('月亮与月亮','月亮'))),[{text:'月亮',highlight:true},{text:'与',highlight:false},{text:'月亮',highlight:true}]);runtime.chat.dispose();runtime.social.dispose();
});
test('native date jump preserves local draft and ignores a response arriving after navigation',async t=>{
 const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),runtime=nativeClient(),{chat,faults}=runtime;t.after(async()=>{faults.release?.();chat.dispose();runtime.social.dispose();await app.close();});await chat.initialize();await chat.saveServer(`http://127.0.0.1:${port}`);await chat.authenticate('native_day','password123','日期测试',true);const peer=await chat.socialRequest('/auth/register',JSON.stringify({username:'native_day_peer',password:'password123'}));const request=await chat.socialRequest('/friends/requests',JSON.stringify({userId:peer.user.id}));await fetch(chat.baseURL+'/api/friends/requests/'+request.id+'/accept',{method:'POST',headers:{Authorization:'Bearer '+peer.token,'Content-Type':'application/json'},body:'{}'});await chat.openFriend(peer.user.id);
 const id=chat.current.id,uid=chat.user.id;for(let i=0;i<80;i++)app.db.prepare('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at) VALUES(?,?,?,?,?,?)').run('day-'+i,id,uid,'day-'+i,'过去的一句 '+i,new Date(Date.parse('2026-10-01T04:00:00Z')+i*86400000).toISOString());
 chat.changeText('还在写的草稿');await chat.showHistory();await chat.locateHistoryDay('2026-10-02');assert.equal(chat.historyTargetId,'day-1');assert.equal(chat.ownText,'还在写的草稿');assert.equal(chat.hasNewer,true);
 faults.holdMethod='GET';faults.holdPath=`/api/conversations/${id}/messages`;const pending=chat.locateHistoryDay('2026-10-03');for(let i=0;i<200&&!faults.held;i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(faults.held);chat.returnLive();const ids=chat.messages.map(m=>m.id);faults.release();await pending;assert.equal(chat.page,'live');assert.deepEqual(chat.messages.map(m=>m.id),ids);assert.equal(chat.ownText,'还在写的草稿');
});
