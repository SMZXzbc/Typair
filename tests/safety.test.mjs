import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samePageFixture,delay } from './same-page-fixture.mjs';
import { createApp } from '../server/app.mjs';

const fixture=(t,options={})=>samePageFixture(t,{env:{},...options});
const block=(f,a=f.a,b=f.b,blocked=true)=>f.api('/safety/blocks',a,{userId:b.user.id,blocked});
const send=(f,a=f.a,id=f.conversation.id,key='block-message',text='已有正式聊天记录')=>f.api(`/conversations/${id}/messages`,a,{text,clientMessageId:key},201);

test('blocking is directional to remove but blocks both directions, preserving visible formal history',async t=>{
  const f=await fixture(t),message=await send(f);
  await f.api('/safety/blocks',null,undefined,401);
  await f.api('/safety/blocks',f.a,{userId:f.a.user.id,blocked:true},400);
  await block(f);assert.equal((await f.api('/safety/blocks',f.a)).blocks[0].user.id,f.b.user.id);
  assert.equal((await f.api('/safety/blocks',f.b)).blocks.length,0);
  for(const account of[f.a,f.b]){
    const other=account===f.a?f.b:f.a;
    await f.api('/friends/requests',account,{userId:other.user.id},403);
    for(const [suffix,body]of[['messages',{text:'禁止新消息',clientMessageId:'blocked-'+account.user.id}],['draft',{text:'禁止草稿',clientId:'blocked',revision:2}],['same-page-invites',{clientKey:'blocked-invite'}],['paper-knock',{clientKey:'blocked-knock',clientId:'blocked'}],['live-reaction',{emoji:'heart',clientId:'blocked'}],['messages/'+message.id+'/reaction',{emoji:'heart'}]])await f.api(`/conversations/${f.conversation.id}/${suffix}`,account,body,403);
    assert.equal((await f.api(`/conversations/${f.conversation.id}/messages`,account)).messages[0].id,message.id);
  }
  await block(f,f.b,f.a,false);await f.api(`/conversations/${f.conversation.id}/messages`,f.b,{text:'对方仍在拉黑',clientMessageId:'still-blocked'},403);
  await block(f,f.a,f.b,false);await send(f,f.b,f.conversation.id,'unblocked');
});

test('block clears existing shared drafts, expires invitations and ends current and pending rooms',async t=>{
  const f=await fixture(t),sa=await f.stream(f.a,'safety-a'),sb=await f.stream(f.b,'safety-b');
  await f.presence(f.a,'safety-a');await f.presence(f.b,'safety-b');
  await f.api(`/conversations/${f.conversation.id}/draft`,f.a,{clientId:'safety-a',text:'UNSENT_PRIVATE',revision:1});await sb.wait('draft.changed');
  await f.api(`/conversations/${f.conversation.id}/same-page-invites`,f.a,{clientKey:'before-block'},201);
  const room=await f.api('/rooms',f.a,{privacyVersion:1},201);await f.api('/rooms/join',f.b,{privacyVersion:1,inviteCode:room.inviteCode});
  const after=sb.events.length;await block(f);await sb.wait('draft.cleared',()=>true,after);
  await sb.wait('blocks.changed',data=>data.peerId===f.a.user.id&&data.blocked,after);
  assert.equal((await f.api('/same-page',f.b)).incoming.length,0);
  await f.api('/conversations/'+room.id,f.a,undefined,410);
  await f.api('/presence',f.a,{clientId:'safety-a',conversationId:f.conversation.id,view:'live',revision:Date.now()+100},403);
  const newRoom=await f.api('/rooms',f.a,{privacyVersion:1},201);await f.api('/rooms/join',f.b,{privacyVersion:1,inviteCode:newRoom.inviteCode},403);
  assert.equal(sa.events.filter(e=>e.type==='draft.changed'&&e.data.text==='AFTER_BLOCK').length,0);
});

test('blocks survive updates and restart without retaining operator account gates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'typair-blocks-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const dbPath = join(directory, 'chat-ing.sqlite');
  const f = await fixture(t, { dbPath });
  await block(f);
  f.app.db.exec("CREATE TABLE safety_accounts (user_id TEXT PRIMARY KEY, state TEXT);");
  f.app.db.prepare('INSERT INTO safety_accounts VALUES (?,?)').run(f.a.user.id, 'suspended');
  await f.app.close();
  const restarted = await createApp({ dbPath, env: {} });
  try {
    const { port } = await restarted.listen(0, '127.0.0.1');
    const get = path => fetch(`http://127.0.0.1:${port}/api${path}`, { headers: { Authorization: 'Bearer ' + f.a.token } });
    const response = await get('/safety/blocks');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.blocks[0].user.id, f.b.user.id);
    const bootstrap = await get('/bootstrap');
    assert.equal(bootstrap.status, 200);
    assert.equal((await bootstrap.json()).data.conversations[0].id, f.conversation.id);
  } finally { await restarted.close(); }
});

test('a message body begun before blocking cannot commit after the block',async t=>{
  const f=await fixture(t),url=new URL(`/api/conversations/${f.conversation.id}/messages`,f.origin);
  let req;
  const completed=new Promise((resolve,reject)=>{req=httpRequest(url,{method:'POST',headers:{Authorization:'Bearer '+f.a.token,'Content-Type':'application/json'}},response=>{let body='';response.on('data',chunk=>{body+=chunk;});response.on('end',()=>resolve({status:response.statusCode,body:JSON.parse(body)}));});req.on('error',reject);});
  req.write('{"text":"race-message",');await delay(25);await block(f);req.end('"clientMessageId":"blocked-race"}');
  assert.equal((await completed).status,403);assert.equal(f.app.db.prepare("SELECT COUNT(*) n FROM messages WHERE client_message_id='blocked-race'").get().n,0);
});

test('blocking drops queued notifications and aborts a still-pending provider request',async t=>{
  let entered,signal;const started=new Promise(resolve=>{entered=resolve;});
  const f=await fixture(t,{pushDelayMs:3600_000,pushSender:{send(notice,abortSignal){signal=abortSignal;entered();return new Promise(resolve=>abortSignal.addEventListener('abort',()=>resolve({ok:false,retry:false}),{once:true}));}}});
  await f.api('/push/device',f.b,{deviceId:'safety-device-00001',token:'safety-token-0000001',enabled:true});
  await send(f);f.app.db.prepare('UPDATE push_outbox SET next_at=0').run();const flushing=f.app.push.flush();await started;await block(f);await flushing;
  assert.equal(signal.aborted,true);assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,0);
  await block(f,f.a,f.b,false);await send(f,f.a,f.conversation.id,'queued-two');assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,1);
  await block(f);assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM push_outbox').get().n,0);
});
