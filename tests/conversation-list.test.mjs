import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import sharp from 'sharp';

async function fixture(t) {
  const app = await createApp({dbPath:':memory:'}); const {port} = await app.listen(0,'127.0.0.1'); const origin = `http://127.0.0.1:${port}`;
  t.after(() => app.close());
  async function api(path, account, body, status=200) {
    const response = await fetch(origin+'/api'+path,{method:body === undefined ? 'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
    const result=await response.json(); assert.equal(response.status,status,JSON.stringify(result)); return result.data ?? result.error;
  }
  const a=await api('/auth/register',null,{username:'list_a',nickname:'甲',password:'password123'},201), b=await api('/auth/register',null,{username:'list_b',nickname:'乙',password:'password123'},201);
  const request=await api('/friends/requests',a,{userId:b.user.id});await api(`/friends/requests/${request.id}/accept`,b,{});
  const room=await api('/conversations/friend',a,{userId:b.user.id});
  const action=(who,action,key=randomUUID(),status=200)=>api(`/conversations/${room.id}/list-action`,who,{action,clientKey:key},status);
  const send=(who,text,extra={})=>api(`/conversations/${room.id}/messages`,who,{text,clientMessageId:randomUUID(),...extra},201);
  const list=async who=>(await api('/bootstrap',who)).conversations.find(c=>c.id===room.id);
  return {app,origin,api,a,b,room,action,send,list};
}
test('manual unread survives refresh, read clears both manual and counted unread',async t=>{
  const f=await fixture(t);await f.send(f.b,'你好');await f.api(`/social/conversations/${f.room.id}/read`,f.a,{});
  assert.equal((await f.list(f.a)).unreadCount,0);await f.action(f.a,'unread');
  assert.equal((await f.list(f.a)).markedUnread,true);assert.equal((await f.list(f.a)).unreadCount,1);
  assert.equal(f.app.db.prepare('SELECT marked_unread FROM conversation_state WHERE user_id=?').get(f.a.user.id).marked_unread,1);
  await f.send(f.b,'又一句');await f.action(f.a,'read');assert.equal((await f.list(f.a)).unreadCount,0);assert.equal((await f.list(f.a)).markedUnread,false);
});
test('late read acknowledgements cannot override a newer unread or hidden state',async t=>{
 const f=await fixture(t);await f.send(f.b,'旧页面');await f.action(f.a,'unread');
 await f.api(`/social/conversations/${f.room.id}/read`,f.a,{unreadVersion:0});assert.equal((await f.list(f.a)).unreadCount,1);
 const version=(await f.list(f.a)).unreadVersion;await f.action(f.a,'hide');
 await f.api(`/social/conversations/${f.room.id}/read`,f.a,{unreadVersion:version});assert.equal(await f.list(f.a),undefined);
 const reopened=await f.api(`/conversations/${f.room.id}`,f.a);await f.api(`/social/conversations/${f.room.id}/read`,f.a,{unreadVersion:reopened.conversation.unreadVersion});assert.ok(await f.list(f.a));assert.equal((await f.list(f.a)).unreadCount,0);
});
test('hide retains history, new messages restore it, profile reopening restores it, peer stays unchanged',async t=>{
  const f=await fixture(t);const first=await f.send(f.b,'隐藏保留');await f.action(f.a,'hide');assert.equal(await f.list(f.a),undefined);assert.ok(await f.list(f.b));
  assert.equal((await f.api(`/conversations/${f.room.id}/messages`,f.a)).messages[0].id,first.id);
  await f.api(`/conversations/${f.room.id}/messages/${first.id}/reaction`,f.b,{emoji:'jelly-hug'});assert.equal(await f.list(f.a),undefined);
  await f.send(f.b,'新消息重新出现');assert.ok(await f.list(f.a));await f.action(f.a,'hide');await f.api('/conversations/friend',f.a,{userId:f.b.user.id});assert.ok(await f.list(f.a));
});
test('delete is per-account; history, cursors, search, media, refresh and replies honor the cutoff',async t=>{
  const f=await fixture(t);const bytes=await sharp({create:{width:8,height:8,channels:3,background:'red'}}).png().toBuffer();
  const upload=await fetch(`${f.origin}/api/conversations/${f.room.id}/media?kind=image`,{method:'POST',headers:{Authorization:'Bearer '+f.b.token,'Content-Type':'image/png'},body:bytes});assert.equal(upload.status,201);const media=(await upload.json()).data;
  const first=await f.send(f.b,'旧消息唯一词',{mediaIds:[media.id]});const key=randomUUID();const deleted=await f.action(f.a,'delete',key);assert.equal(deleted.clearBeforeSequence,first.sequence);
  assert.equal(await f.list(f.a),undefined);assert.equal((await f.api(`/conversations/${f.room.id}`,f.a)).lastMessages.length,0);
  const restored = await f.api('/bootstrap',f.a);assert.equal(restored.conversationStates.find(c=>c.conversationId===f.room.id).clearBeforeSequence,first.sequence);
  assert.equal((await f.api('/bootstrap',f.b)).conversationStates.length,0);
  assert.equal((await f.api(`/conversations/${f.room.id}/messages`,f.a)).messages.length,0);assert.equal((await f.api(`/conversations/${f.room.id}/messages`,f.b)).messages.length,1);
  for(const direction of ['around','before','after']) await f.api(`/conversations/${f.room.id}/messages?${direction}=${first.id}`,f.a,undefined,400);
  assert.equal((await f.api(`/social/search?query=${encodeURIComponent('旧消息唯一词')}`,f.a)).messages.length,0);
  assert.equal((await f.api(`/conversations/${f.room.id}/search?q=${encodeURIComponent('旧消息')}`,f.a)).messages.length,0);
  assert.deepEqual(await f.api(`/conversations/${f.room.id}/messages/refresh`,f.a,{ids:[first.id]}),[]);
  const picture=await fetch(`${f.origin}/api/chat/media/${media.id}?edge=128`,{headers:{Authorization:'Bearer '+f.a.token}});assert.equal(picture.status,404);
  const peerPicture=await fetch(`${f.origin}/api/chat/media/${media.id}`,{headers:{Authorization:'Bearer '+f.b.token}});assert.equal(peerPicture.status,200);
  const reply=await f.send(f.b,'新消息',{replyToMessageId:first.id});assert.equal((await f.list(f.a)).unreadCount,1);assert.equal((await f.list(f.a)).lastMessage.replyTo.available,false);
  assert.equal((await f.list(f.b)).lastMessage.replyTo.available,true);
  await f.action(f.a,'delete',key);const visible=(await f.api(`/conversations/${f.room.id}/messages`,f.a)).messages;assert.deepEqual(visible.map(m=>m.id),[reply.id]);
  await f.api(`/conversations/${f.room.id}/messages`,f.a,{text:'不能回复旧内容',replyToMessageId:first.id,clientMessageId:randomUUID()},400);
  const current=await f.send(f.a,'还可以继续聊天');assert.deepEqual((await f.api(`/conversations/${f.room.id}/messages`,f.a)).messages.map(m=>m.id),[reply.id,current.id]);
  assert.equal((await f.api('/bootstrap',f.a)).friends.length,1);
});
test('list actions require membership and valid names; idempotency keys cannot change intent',async t=>{
  const f=await fixture(t);const stranger=await f.api('/auth/register',null,{username:'list_stranger',password:'password123'},201);
  await f.action(stranger,'delete',randomUUID(),404);await f.action(f.a,'typo',randomUUID(),400);
  await f.action(f.a,'hide','fixed');await f.action(f.a,'delete','fixed',409);assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
  const cleared = await f.action(f.a,'delete','empty-delete');assert.equal(cleared.clearVersion,1);assert.equal(cleared.clearBeforeSequence,0);
  const again = await f.action(f.a,'delete','empty-delete');assert.equal(again.clearVersion,1);
});
