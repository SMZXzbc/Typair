import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {chinaDay} from '../server/chat-calendar.mjs';
import {calendarGrid,calendarLevel,calendarStats} from '../web/chat-calendar.js';
import {nativeClient} from '../harmony/tests/native-runtime.mjs';

async function fixture(t){
 const app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
 async function api(path,account,body,status=200){const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j.data;}
 const user=async name=>api('/auth/register',null,{username:name,nickname:name,password:'password123'},201);
 const a=await user('calendar_a'),b=await user('calendar_b'),c=await user('calendar_c');
 const request=await api('/friends/requests',a,{userId:b.user.id});await api(`/friends/requests/${request.id}/accept`,b,{});const conversation=await api('/conversations/friend',a,{userId:b.user.id});
 function insert(account,createdAt,text='仅供日历计数',id=conversation.id){app.db.prepare('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(),id,account.user.id,randomUUID(),text,createdAt);}
 const calendar=async(viewer,owner=a)=>(await api(`/social/profiles/${owner.user.id}`,viewer)).chatCalendar;
 return{app,api,a,b,c,conversation,insert,calendar};
}
test('calendar shades are monotonic at fixed, understandable thresholds',()=>{
 assert.deepEqual([0,1,9,10,29,30,79,80,800].map(calendarLevel),[0,1,1,2,2,3,3,4,4]);
});
test('week-aligned ranges include leap days, skip future days and never use device timezone',()=>{
 const data={today:'2024-03-06',startDate:'2023-03-08',days:[{date:'2024-02-29',count:30},{date:'2024-03-06',count:10}]};
 const quarter=calendarGrid(data);assert.equal(quarter.length,13);const days=quarter.flatMap(w=>w.days);assert.equal(days.length,91);assert.equal(days.filter(d=>d.disabled).length,3);assert.equal(days.find(d=>d.date==='2024-02-29').level,3);assert.deepEqual(calendarStats(quarter),{total:40,activeDays:2});
 assert.ok(calendarGrid(data,'year').length>=53);assert.equal(chinaDay(Date.parse('2026-10-16T15:59:59Z')),'2026-10-16');assert.equal(chinaDay(Date.parse('2026-10-16T16:00:00Z')),'2026-10-17');
});
test('ArkTS and browser build the same days and shades',()=>{
 const native=nativeClient().loadSource('model/CalendarData');const data={scope:'self',today:'2024-03-06',startDate:'2023-03-08',timezone:'Asia/Shanghai',days:[{date:'2024-02-29',count:80}]};
 for(const range of ['quarter','year'])assert.deepEqual(JSON.parse(JSON.stringify(native.calendarGrid(data,range))),calendarGrid(data,range));
});
test('self calendar counts sent rows only and groups midnight at UTC+8',async t=>{
 const f=await fixture(t),today=chinaDay(),prior=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 f.insert(f.a,prior+'T15:59:59Z');f.insert(f.a,prior+'T16:00:00Z');f.insert(f.a,today+'T02:00:00Z');f.insert(f.b,today+'T03:00:00Z');
 const data=await f.calendar(f.a);assert.equal(data.scope,'self');assert.equal(data.timezone,'Asia/Shanghai');assert.equal(data.days.find(d=>d.date===today).count,2);assert.equal(data.days.find(d=>d.date===prior).count,1);assert.equal(data.days.reduce((n,d)=>n+d.count,0),3);
});
test('visitors see only pair history; unrelated rooms and message content cannot leak',async t=>{
 const f=await fixture(t),now=new Date().toISOString();f.insert(f.a,now,'私人原文不得进入日历');f.insert(f.b,now);
 const room=await f.api('/rooms',f.a,{privacyVersion:1,},201);await f.api(`/conversations/${room.id}/messages`,f.a,{text:'另一位朋友的私密聊天',clientMessageId:randomUUID()},201);
 const shared=await f.calendar(f.b),own=await f.calendar(f.a),unavailable=await f.calendar(f.c);
 assert.equal(shared.scope,'shared');assert.equal(shared.days.reduce((n,d)=>n+d.count,0),2);assert.equal(own.days.reduce((n,d)=>n+d.count,0),1);assert.deepEqual(unavailable.days,[]);assert.equal(unavailable.scope,'unavailable');assert.equal(JSON.stringify(shared).includes('私人原文'),false);
});
test('hidden chats still count; deleting your history removes only your own projection',async t=>{
 const f=await fixture(t);f.insert(f.a,new Date().toISOString());f.insert(f.b,new Date().toISOString());
 await f.api(`/conversations/${f.conversation.id}/list-action`,f.a,{action:'hide',clientKey:'calendar-hide'});assert.equal((await f.calendar(f.a)).days[0].count,1);
 await f.api(`/conversations/${f.conversation.id}/list-action`,f.a,{action:'delete',clientKey:'calendar-delete'});assert.deepEqual((await f.calendar(f.a)).days,[]);assert.equal((await f.calendar(f.b)).days[0].count,2);
});
test('calendar is a bounded one-year summary and ignores future records',async t=>{
 const f=await fixture(t),today=chinaDay(),base=Date.parse(today+'T04:00:00Z');f.insert(f.a,new Date(base-365*86400000).toISOString());f.insert(f.a,new Date(base+86400000).toISOString());f.insert(f.a,new Date(base-364*86400000).toISOString());
 const data=await f.calendar(f.a);assert.equal(data.days.length,1);assert.equal(data.days[0].date,data.startDate);assert.ok(data.days.every(d=>d.date<=today));
});
