import test from 'node:test';
import assert from 'node:assert/strict';
import {samePageFixture,delay} from './same-page-fixture.mjs';

test('invitations require friendship, are idempotent, bounded, recoverable and separate from messages',async t=>{
  const f=await samePageFixture(t),path=`/conversations/${f.conversation.id}/same-page-invites`;
  await f.api(path,f.c,{clientKey:'foreign'},404);
  const invite=await f.api(path,f.a,{clientKey:'first'},201);
  assert.equal((await f.api(path,f.a,{clientKey:'first'})).id,invite.id);
  await f.api(path,f.a,{clientKey:'second'},429);
  assert.equal((await f.api('/same-page',f.b)).incoming[0].id,invite.id);
  assert.equal((await f.api('/bootstrap',f.b)).samePage.incoming[0].id,invite.id);
  assert.equal((await f.api('/same-page',f.c)).incoming.length,0);
  assert.equal(f.app.db.prepare('SELECT count(*) n FROM messages').get().n,0);
  await f.api(`/same-page/invitations/${invite.id}/accept`,f.c,{},404);
  const result=await f.api(`/same-page/invitations/${invite.id}/accept`,f.b,{});
  assert.equal(result.conversationId,f.conversation.id);
  assert.equal((await f.api(`/same-page/invitations/${invite.id}/accept`,f.b,{})).status,'accepted');
  await f.api(`/same-page/invitations/${invite.id}/ignore`,f.b,{},409);
  assert.equal((await f.api('/same-page',f.a)).outgoing[0].status,'accepted');
});

test('ignoring an invitation is private and does not send rejection events',async t=>{
  const f=await samePageFixture(t),stream=await f.stream(f.a,'private-ignore');
  const invite=await f.api(`/conversations/${f.conversation.id}/same-page-invites`,f.a,{clientKey:'ignore'},201);
  await stream.wait('same-page.changed');const before=stream.events.length;
  await f.api(`/same-page/invitations/${invite.id}/ignore`,f.b,{});await delay(40);
  assert.equal(stream.events.length,before);
  assert.equal((await f.api('/same-page',f.b)).incoming.length,0);
  assert.equal((await f.api('/same-page',f.a)).outgoing[0].status,'pending');
});

test('expired invitations cannot navigate, opposite invitations and bursts are bounded',async t=>{
  const f=await samePageFixture(t),path=`/conversations/${f.conversation.id}/same-page-invites`;
  const invite=await f.api(path,f.a,{clientKey:'expire'},201);
  await f.api(path,f.b,{clientKey:'opposite'},409);
  f.advance(120001);
  assert.equal((await f.api('/same-page',f.b)).incoming.length,0);
  await f.api(`/same-page/invitations/${invite.id}/accept`,f.b,{},410);
  assert.equal((await f.api(path,f.a,{clientKey:'expire'})).status,'expired');
  for(let i=0;i<4;i++){const row=await f.api(path,f.a,{clientKey:'burst-'+i},201);await f.api(`/same-page/invitations/${row.id}/ignore`,f.b,{});f.advance(60001);}
  await f.api(path,f.a,{clientKey:'too-many'},429);
});

test('closing alerts preserves the inbox and knock preferences persist per account',async t=>{
  const f=await samePageFixture(t);
  await f.api('/same-page/preferences',f.b,{inviteAlerts:false,knocksEnabled:false,knockHaptics:false});
  const snapshot=await f.api('/same-page',f.b);assert.deepEqual(snapshot.preferences,{inviteAlerts:false,knocksEnabled:false,knockHaptics:false});
  assert.equal((await f.api('/same-page',f.a)).preferences.knocksEnabled,true);
  await f.api('/same-page/preferences',f.b,{inviteAlerts:'yes'},400);
  await f.api('/same-page/preferences',f.b,{unexpected:true},400);
  await f.api(`/conversations/${f.conversation.id}/same-page-invites`,f.a,{clientKey:'muted'},201);
  assert.equal((await f.api('/same-page',f.b)).incoming.length,1);
});

test('knocks are peer-only live events, deduplicate and never modify drafts or history',async t=>{
  const f=await samePageFixture(t),sa=await f.stream(f.a,'knock-a'),sb=await f.stream(f.b,'knock-b'),sc=await f.stream(f.c,'knock-c');
  await f.presence(f.a,'knock-a');await f.presence(f.b,'knock-b');
  await f.api(`/conversations/${f.conversation.id}/draft`,f.a,{clientId:'knock-a',text:'保留正在写的内容',revision:1});
  await sb.wait('draft.changed');
  const clearedBefore=sb.events.filter(e=>e.type==='draft.cleared').length;
  const path=`/conversations/${f.conversation.id}/paper-knock`,payload={clientId:'knock-a',clientKey:'one',point:{x:.23,y:.71}};
  await f.api(path,f.a,payload);await sb.wait('paper.knock');await f.api(path,f.a,payload);await delay(25);
  assert.equal(sb.events.filter(e=>e.type==='paper.knock').length,1);
  assert.deepEqual(sb.events.find(e=>e.type==='paper.knock').data.point,{x:.23,y:.71});
  assert.equal(sa.events.filter(e=>e.type==='paper.knock').length,0);assert.equal(sc.events.filter(e=>e.type==='paper.knock').length,0);
  await f.api(path,f.a,{...payload,clientKey:'spam'},429);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
  assert.equal(sb.events.filter(e=>e.type==='draft.cleared').length,clearedBefore);
  f.advance(4001);await f.api(path,f.a,{...payload,clientKey:'next'});
  await f.api('/same-page/preferences',f.b,{knocksEnabled:false});
  f.advance(4001);await f.api(path,f.a,{...payload,clientKey:'disabled'},409);
});

test('star positions reject malformed or out-of-paper coordinates without sending an event',async t=>{
  const f=await samePageFixture(t),sa=await f.stream(f.a,'star-a'),sb=await f.stream(f.b,'star-b');await f.presence(f.a,'star-a');await f.presence(f.b,'star-b');
  for(const point of [null,{x:-.1,y:.5},{x:1.1,y:.5},{x:.5,y:null},{x:'0.5',y:.5},[],{}])await f.api(`/conversations/${f.conversation.id}/paper-knock`,f.a,{clientId:'star-a',clientKey:'bad-point',point},400);
  assert.equal(sb.events.filter(e=>e.type==='paper.knock').length,0);assert.equal(sa.events.filter(e=>e.type==='paper.knock').length,0);
});

test('knocks require the authenticated live client and stop in history or after a room ends',async t=>{
  const f=await samePageFixture(t);await f.stream(f.a,'live-a');await f.stream(f.b,'live-b');
  const path=`/conversations/${f.conversation.id}/paper-knock`;
  await f.api(path,f.a,{clientId:'live-a',clientKey:'absent'},409);
  await f.presence(f.a,'live-a');await f.presence(f.b,'live-b');
  await f.api(path,f.a,{clientId:'unknown',clientKey:'forged'},409);
  await f.presence(f.b,'live-b','history',Date.now()+10);
  await f.api(path,f.a,{clientId:'live-a',clientKey:'history'},409);
  const room=await f.api('/rooms',f.a,{privacyVersion:1},201);
  await f.api(`/conversations/${room.id}/same-page-invites`,f.a,{clientKey:'room'},400);
  await f.api(`/conversations/${room.id}/end`,f.a,{});
  await f.api(`/conversations/${room.id}/paper-knock`,f.a,{clientId:'live-a',clientKey:'ended'},410);
});
