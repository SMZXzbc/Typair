import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samePageFixture,delay } from './same-page-fixture.mjs';
import { createApp } from '../server/app.mjs';
import { SAFETY_RETENTION_DAYS } from '../server/safety.mjs';
import { runSafetyAdmin } from '../scripts/safety-admin.mjs';

const fixture=(t,options={})=>samePageFixture(t,{env:{},...options});
const block=(f,a=f.a,b=f.b,blocked=true)=>f.api('/safety/blocks',a,{userId:b.user.id,blocked});
const send=(f,a=f.a,id=f.conversation.id,key='safety-message',text='正式文字证据')=>f.api(`/conversations/${id}/messages`,a,{text,clientMessageId:key},201);

test('safety endpoints require login, reports are owner-only and cannot grant operator powers',async t=>{
  const f=await fixture(t);await f.api('/safety/status',null,undefined,401);
  assert.equal((await f.api('/safety/status',f.a)).account.state,'active');
  const result=await f.api('/safety/reports',f.a,{targetUserId:f.b.user.id,category:'harassment',description:'对方持续骚扰',state:'suspended'},201);
  assert.equal(result.report.status,'pending');assert.equal((await f.api('/safety/reports',f.b)).reports.length,0);
  assert.equal((await f.api('/safety/reports',f.a)).reports[0].id,result.report.id);
  assert.equal((await f.api('/safety/status',f.b)).account.state,'active');
  await f.api('/safety/admin',f.a,{action:'suspend'},404);
  await f.api('/safety/reports',f.a,{targetUserId:f.a.user.id,category:'other',description:'自己'},400);
  await f.api('/safety/reports',f.a,{targetUserId:f.b.user.id,category:'bad',description:'问题'},400);
  await f.api('/safety/blocks',f.a,{userId:f.a.user.id,blocked:true},400);
});

test('evidence requires explicit consent, ownership, target author and visible history; room content stays ephemeral',async t=>{
  const f=await fixture(t),message=await send(f);
  const body={targetUserId:f.a.user.id,category:'privacy',description:'请核查此消息',conversationId:f.conversation.id,messageId:message.id};
  await f.api('/safety/reports',f.b,body,400);
  await f.api('/safety/reports',f.c,{...body,evidenceConsent:true},404);
  await f.api('/safety/reports',f.a,{...body,targetUserId:f.b.user.id,evidenceConsent:true},404);
  const report=(await f.api('/safety/reports',f.b,{...body,evidenceConsent:true},201)).report;
  assert.deepEqual(JSON.parse(f.app.db.prepare('SELECT evidence_json FROM safety_reports WHERE id=?').get(report.id).evidence_json),{text:message.text,createdAt:message.createdAt});
  await f.api(`/conversations/${f.conversation.id}/list-action`,f.b,{action:'delete',clientKey:'safety-clear'});
  await f.api('/safety/reports',f.b,{...body,evidenceConsent:true},404);
  const room=await f.api('/rooms',f.a,{privacyVersion:1},201);await f.api('/rooms/join',f.b,{privacyVersion:1,inviteCode:room.inviteCode});
  const detail=await f.api('/conversations/'+room.id,f.a);await f.api(`/conversations/${room.id}/admission`,f.a,{requestId:detail.conversation.requests[0].id,accepted:true});
  const secret=await send(f,f.a,room.id,'room-only','PRIVATE_ROOM_NEVER_REPORT_COPY');
  await f.api('/safety/reports',f.b,{...body,conversationId:room.id,messageId:secret.id,evidenceConsent:true},400);
  const roomReport=(await f.api('/safety/reports',f.b,{targetUserId:f.a.user.id,category:'harassment',description:'只提供本人问题说明',conversationId:room.id},201)).report;
  const stored=f.app.db.prepare('SELECT * FROM safety_reports WHERE id=?').get(roomReport.id);
  assert.equal(stored.conversation_id,null);assert.equal(stored.message_id,null);assert.equal(stored.evidence_json,'{}');
  assert.doesNotMatch(JSON.stringify(f.app.db.prepare('SELECT * FROM safety_reports').all()),/PRIVATE_ROOM_NEVER_REPORT_COPY/);
});

test('blocking is directional to remove but blocks both directions, preserving visible formal history',async t=>{
  const f=await fixture(t),message=await send(f);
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
  assert.equal((await f.api('/same-page',f.b)).incoming.length,0);
  await f.api('/conversations/'+room.id,f.a,undefined,410);
  await f.api('/presence',f.a,{clientId:'safety-a',conversationId:f.conversation.id,view:'live',revision:Date.now()+100},403);
  const newRoom=await f.api('/rooms',f.a,{privacyVersion:1},201);await f.api('/rooms/join',f.b,{privacyVersion:1,inviteCode:newRoom.inviteCode},403);
  assert.equal(sa.events.filter(e=>e.type==='draft.changed'&&e.data.text==='AFTER_BLOCK').length,0);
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

test('restriction preserves login, own cases, appeal and closure, while preventing bootstrap communication and pushes',async t=>{
  const f=await fixture(t);await send(f);f.app.safety.setAccount(f.a.user.id,'suspended','核查骚扰投诉','test-operator');
  const status=await f.api('/safety/status',f.a);assert.equal(status.account.state,'suspended');assert.equal(status.account.reason,'核查骚扰投诉');
  const login=await f.api('/auth/login',null,{username:'same_alpha',password:'password123'});assert.equal(login.user.id,f.a.user.id);
  assert.deepEqual((await f.api('/bootstrap',f.a)).conversations,[]);
  await f.api(`/conversations/${f.conversation.id}/messages`,f.a,{text:'禁用后不可发送',clientMessageId:'suspended'},403);
  await f.api(`/conversations/${f.conversation.id}/messages`,f.b,{text:'不可向禁用者发送',clientMessageId:'to-suspended'},403);
  const appeal=(await f.api('/safety/appeals',f.a,{description:'请复核本次限制'},201)).appeal;assert.equal((await f.api('/safety/appeals',f.b)).appeals.length,0);
  f.app.safety.resolve('appeal',appeal.id,'resolved','已核查并恢复','test-operator');f.app.safety.setAccount(f.a.user.id,'active','复核恢复','test-operator');
  assert.equal((await f.api('/safety/appeals',f.a)).appeals[0].resolution,'已核查并恢复');await send(f,f.a,f.conversation.id,'restored');
  f.app.safety.setAccount(f.a.user.id,'restricted','待处理','test-operator');await f.api('/account/close',f.a,{currentPassword:'password123',confirmation:'same_alpha'});
  assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM safety_accounts').get().n,0);
});

test('explicit local CLI processes persisted cases and live restrictions; retention erases cases and audit after 180 days',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'typair-safety-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const dbPath=join(directory,'chat-ing.sqlite'),f=await fixture(t,{dbPath});
  const report=(await f.api('/safety/reports',f.a,{targetUserId:f.b.user.id,category:'fraud',description:'请求人工核查'},201)).report;
  const run=args=>runSafetyAdmin(['--data-dir',directory,'--operator','isolated-operator',...args],()=>{});
  await assert.rejects(()=>runSafetyAdmin(['--action','list','--operator','bad'],()=>{}),/EXPLICIT_DATA_DIR/);
  await run(['--action','resolve','--kind','report','--id',report.id,'--status','resolved','--resolution','已核查并限制']);
  await run(['--action','account','--user-id',f.b.user.id,'--state','restricted','--reason','投诉核查']);
  assert.equal((await f.api('/safety/reports',f.a)).reports[0].resolution,'已核查并限制');
  await f.api(`/conversations/${f.conversation.id}/messages`,f.b,{text:'CLI限制',clientMessageId:'cli-block'},403);
  await block(f);await f.app.close();
  const restarted=await createApp({dbPath,env:{},maintenance:false});try{
    assert.equal(restarted.safety.blocked(f.a.user.id,f.b.user.id),true);assert.equal(restarted.safety.account(f.b.user.id).state,'restricted');
    assert.equal(restarted.db.prepare('SELECT status FROM safety_reports WHERE id=?').get(report.id).status,'resolved');
    assert.ok(SAFETY_RETENTION_DAYS===180);restarted.db.prepare('UPDATE safety_reports SET expires_at=0').run();restarted.db.prepare('UPDATE safety_audit SET expires_at=0').run();restarted.safety.sweep();
    assert.equal(restarted.db.prepare('SELECT COUNT(*) n FROM safety_reports').get().n,0);assert.equal(restarted.db.prepare('SELECT COUNT(*) n FROM safety_audit').get().n,0);
    assert.equal(restarted.safety.blocked(f.a.user.id,f.b.user.id),true);
  }finally{await restarted.close();}
});
