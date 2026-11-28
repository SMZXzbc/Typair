import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.mjs';
import {historyDay,historyDayLabel,historyClock,historyDayRange,historyRows,historyImageSize} from '../web/history-paper.js';
test('history grouping uses Beijing dates, five-minute author groups and bounded uncropped media frames',()=>{
 assert.equal(historyDay('2026-10-17T16:00:00Z'),'2026-10-18');assert.equal(historyClock('2026-10-17T16:00:00Z'),'00:00');assert.equal(historyDayLabel('2026-10-18'),'2026年10月18日');
 for(const day of ['2026-02-29','2026-13-01','2026-10-00','x','2026-1-2'])assert.equal(historyDayRange(day),null);
 assert.deepEqual(historyDayRange('2024-02-29'),{start:'2024-02-28T16:00:00.000Z',end:'2024-02-29T16:00:00.000Z'});
 const rows=historyRows([{id:'a',senderId:'a',createdAt:'2026-10-17T15:57:00Z'},{id:'b',senderId:'a',createdAt:'2026-10-17T15:58:00Z'},{id:'c',senderId:'a',createdAt:'2026-10-17T16:00:00Z'},{id:'d',senderId:'b',createdAt:'2026-10-17T16:01:00Z'}]);
 assert.deepEqual(rows.map(r=>[r.day,r.showAuthor]),[['2026-10-17',true],['',false],['2026-10-18',true],['',true]]);
 assert.deepEqual(historyImageSize({width:1200,height:800}),{width:180,height:120});assert.deepEqual(historyImageSize({width:600,height:1200}),{width:110,height:220});
 for(const media of [{width:1,height:1},{width:100000,height:1},{width:0,height:0}]){const size=historyImageSize(media);assert.ok(size.width>=44&&size.width<=180&&size.height>=44&&size.height<=220);}
});
test('history day cursor returns a contiguous authorized window and honors deleted-history boundaries',async t=>{
 const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
 const api=async(path,account,body,status=200)=>{const response=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body?JSON.stringify(body):undefined});const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value.data||value.error;};
 const a=await api('/auth/register',null,{username:'history_day_a',nickname:'甲',password:'password123'},201),b=await api('/auth/register',null,{username:'history_day_b',nickname:'乙',password:'password123'},201),c=await api('/auth/register',null,{username:'history_day_c',password:'password123'},201),request=await api('/friends/requests',a,{userId:c.user.id}),accepted=await api('/friends/requests/'+request.id+'/accept',c,{}),room=await api('/conversations/friend',a,{userId:c.user.id}),path=`/conversations/${room.id}/messages`;
 for(let i=0;i<8;i++){const m=await api(path,a,{text:'历史 '+i,clientMessageId:'day-'+i},201);app.db.prepare('UPDATE messages SET created_at=? WHERE id=?').run(new Date(Date.parse('2026-10-17T15:58:00Z')+i*60000).toISOString(),m.id);}
 const result=await api(path+'?day=2026-10-18&limit=3',a);assert.deepEqual(result.messages.map(m=>m.text),['历史 1','历史 2','历史 3']);assert.equal(result.targetMessageId,result.messages[1].id);assert.equal(result.hasMore,true);assert.equal(result.hasNewer,true);
 assert.equal((await api(path+'?day=2026-02-29',a,undefined,400)).code,'VALIDATION');await api(path+'?day=2026-10-18&before='+result.targetMessageId,a,undefined,400);await api(path+'?day=2026-10-18',b,undefined,404);await api(path+'?day=2026-10-16',a,undefined,404);
 await api(`/conversations/${room.id}/list-action`,a,{action:'delete',clientKey:'day-clear'});assert.equal((await api(path+'?day=2026-10-18',a,undefined,404)).code,'DAY_EMPTY');assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,8);
});
