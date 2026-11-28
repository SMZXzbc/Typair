import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createApp } from '../server/app.mjs';

async function fixture(t, options={}) {
  const app=await createApp({dbPath:':memory:',...options}),{port}=await app.listen(0,'127.0.0.1');
  const origin=`http://127.0.0.1:${port}`;
  t.after(()=>app.close());
  async function api(path,account,body,status=200) {
    const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const value=await response.json();assert.equal(response.status,status,`${path}: ${JSON.stringify(value)}`);return value.data||value.error;
  }
  const a=await api('/auth/register',null,{username:'private_owner',password:'password123',nickname:'真实房主昵称'},201),b=await api('/auth/register',null,{username:'private_guest',password:'password123',nickname:'真实来客昵称'},201),c=await api('/auth/register',null,{username:'private_other',password:'password123'},201);
  async function pair(){const room=await api('/rooms',a,{privacyVersion:1,alias:'青禾'},201);await api('/rooms/join',b,{privacyVersion:1,inviteCode:room.inviteCode,alias:'小雨'});const d=await api('/conversations/'+room.id,a);await api(`/conversations/${room.id}/admission`,a,{requestId:d.conversation.requests[0].id,accepted:true});return room;}
  return{app,api,origin,a,b,c,pair};
}

test('legacy clients cannot create or join a room without the clearing protocol',async t=>{
  const f=await fixture(t),room=await f.api('/rooms',f.a,{privacyVersion:1},201);
  for(const[path,body]of[['/rooms',{}],['/rooms/join',{inviteCode:room.inviteCode}]]){
    const response=await fetch(f.origin+'/api'+path,{method:'POST',headers:{Authorization:'Bearer '+f.b.token,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,409);assert.equal((await response.json()).error.code,'UPGRADE_REQUIRED');
  }
  assert.deepEqual((await f.api('/bootstrap',f.b)).conversations,[]);
});

test('room admission requires owner consent, exposes only aliases, closes the invite and resists cancelled applicants',async t=>{
  const f=await fixture(t),{api,a,b,c}=f,room=await api('/rooms',a,{privacyVersion:1,alias:'青禾'},201),path='/conversations/'+room.id;
  await api('/rooms/join',b,{privacyVersion:1,inviteCode:room.inviteCode,alias:'小雨'});
  await api(path+'/messages',b,undefined,404);await api(path+'/messages',b,{text:'越权',clientMessageId:'pending'},404);
  await api(path+'/end',b,{});assert.equal((await api(path,a)).conversation.status,'active','a pending applicant cannot close the room');
  await api('/rooms/join',b,{privacyVersion:1,inviteCode:room.inviteCode,alias:'小雨'});await api('/rooms/join',c,{privacyVersion:1,inviteCode:room.inviteCode});
  const detail=await api(path,a),requests=detail.conversation.requests;
  await api(path+'/admission',b,{requestId:requests[0].id,accepted:true},403);
  const results=await Promise.all(requests.map(request=>fetch(f.origin+'/api'+path+'/admission',{method:'POST',headers:{Authorization:'Bearer '+a.token,'Content-Type':'application/json'},body:JSON.stringify({requestId:request.id,accepted:true})})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const snapshot=(await api(path,a)).conversation;assert.ok(['小雨','来客'].includes(snapshot.peer.nickname));assert.equal(snapshot.peer.username,'');assert.equal(snapshot.peer.avatarMediaId,undefined);assert.equal(JSON.stringify(snapshot).includes('真实来客昵称'),false);
  await api('/rooms/join',b,{privacyVersion:1,inviteCode:room.inviteCode},404);
});

test('room content and media never enter the durable database or a live backup, and every endpoint revokes on end',async t=>{
  const f=await fixture(t),{api,a,b,c,origin}=f,room=await f.pair(),path='/conversations/'+room.id;
  const secret='PRIVATE_ROOM_SENTINEL_从未落盘',message=await api(path+'/messages',a,{text:secret,clientMessageId:'private-one'},201);
  const image=await sharp({create:{width:600,height:400,channels:3,background:'#9977bb'}}).png().toBuffer();
  const upload=await fetch(origin+'/api'+path+'/media?kind=image',{method:'POST',headers:{Authorization:'Bearer '+a.token,'Content-Type':'image/png'},body:image});assert.equal(upload.status,201);const media=(await upload.json()).data;
  await api(path+'/messages',a,{text:'临时附件',mediaIds:[media.id],replyToMessageId:message.id,clientMessageId:'private-image'},201);
  await api(path+'/messages/'+message.id+'/reaction',b,{emoji:'jelly-hug'});
  const fetchMedia=account=>fetch(origin+'/api/chat/media/'+media.id+'?edge=128',{headers:{Authorization:'Bearer '+account.token}});
  assert.equal((await fetchMedia(a)).status,200);assert.equal((await fetchMedia(c)).status,404);
  assert.equal((await api(path+'/search?q='+secret,b)).messages.length,1);
  assert.deepEqual((await api('/social/search?query='+secret,a)).messages,[]);
  assert.deepEqual((await api('/social/profiles/'+a.user.id,a)).chatCalendar.days,[]);
  for(const table of ['conversations','members','messages','chat_media','chat_reactions','social_reads','conversation_state'])assert.equal(f.app.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0,table);
  const folder=await mkdtemp(join(tmpdir(),'typair-private-backup-'));t.after(()=>rm(folder,{recursive:true,force:true}));const file=join(folder,'during-room.sqlite');await backup(f.app.db,file);const copy=new DatabaseSync(file);try{assert.equal(copy.prepare('SELECT COUNT(*) n FROM messages').get().n,0);assert.equal(copy.prepare('SELECT COUNT(*) n FROM conversations').get().n,0);}finally{copy.close();}
  await api(path+'/end',b,{});await api(path+'/end',b,{});
  for(const suffix of ['', '/messages','/search?q='+secret,'/expressions','/codewords'])await api(path+suffix,a,undefined,410);
  await api(path+'/messages/refresh',a,{ids:[message.id]},410);await api(path+'/messages',a,{text:secret,clientMessageId:'private-one'},410);assert.equal((await fetchMedia(a)).status,404);
  for(const account of [a,b])assert.deepEqual((await api('/bootstrap',account)).conversations,[]);
});

test('a room expires by server lease without any leave event, and an expired room cannot be renewed',async t=>{
  const f=await fixture(t,{roomLeaseMs:180}),room=await f.pair();
  await new Promise(resolve=>setTimeout(resolve,230));await f.api('/conversations/'+room.id,f.a,undefined,410);assert.deepEqual((await f.api('/bootstrap',f.b)).conversations,[]);
});

test('server restart drops private rooms while preserving friend messages and accounts',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'typair-private-restart-'));const dbPath=join(folder,'chat.sqlite');
  const f=await fixture(t,{dbPath}),room=await f.pair(),request=await f.api('/friends/requests',f.a,{userId:f.b.user.id});await f.api('/friends/requests/'+request.id+'/accept',f.b,{});const friend=await f.api('/conversations/friend',f.a,{userId:f.b.user.id});
  await f.api('/conversations/'+friend.id+'/messages',f.a,{text:'好友记录仍在',clientMessageId:'friend-one'},201);await f.api('/conversations/'+room.id+'/messages',f.a,{text:'私密内容',clientMessageId:'room-one'},201);await f.app.close();
  const app=await createApp({dbPath});t.after(async()=>{await app.close();await rm(folder,{recursive:true,force:true});});assert.equal(app.db.prepare('SELECT COUNT(*) n FROM messages').get().n,1);assert.equal(app.db.prepare("SELECT COUNT(*) n FROM conversations WHERE type='room'").get().n,0);assert.equal(app.db.prepare('SELECT text FROM messages').get().text,'好友记录仍在');
});
