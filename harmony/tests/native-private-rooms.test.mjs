import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.mjs';
import { nativeClient } from './native-runtime.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,reason){for(let i=0;i<200;i++){if(check())return;await delay(20);}throw Error(reason);}
async function fixture(t,options={},beforeApproval=()=>{}){
  const app=await createApp({dbPath:':memory:',...options}),{port}=await app.listen(0,'127.0.0.1'),first=nativeClient(),second=nativeClient(),a=first.chat,b=second.chat;
  t.after(async()=>{first.faults.release?.();second.faults.release?.();a.dispose();b.dispose();await delay(30);await app.close();});
  for(const[c,name]of[[a,'native_private_a'],[b,'native_private_b']]){await c.initialize();await c.saveServer(`http://127.0.0.1:${port}`);await c.authenticate(name,'password123',name,true);}
  await until(()=>a.connected&&b.connected,'SSE missing');await a.createRoom('青禾');const room=a.current;await b.joinRoom(room.inviteCode,'小雨');
  assert.equal(b.current.admission,'pending');assert.equal(b.bothPresent,false);await until(()=>a.current.requests.length===1,'request missing');
  beforeApproval(second,room);
  await a.answerRoomRequest(a.current.requests[0].id,true);await until(()=>a.bothPresent&&b.bothPresent,'admission missing');
  return{app,first,second,a,b,room};
}
test('native private room confirms exits, shields background, clears both clients and fences delayed detail',{timeout:15000},async t=>{
  const{app,a,b,second,room}=await fixture(t);assert.equal(a.current.peer.nickname,'小雨');assert.equal(b.current.peer.nickname,'青禾');assert.equal(b.current.peer.username,'');
  let exits=0;a.onRoomExitRequested=()=>{exits++;};a.changeText('私密草稿');await until(()=>b.peerText==='私密草稿','draft missing');a.leaveConversation();assert.equal(exits,1);assert.equal(a.current.id,room.id);
  a.setForeground(false);assert.equal(a.roomShield,true);await until(()=>!b.bothPresent,'background still shared');a.setForeground(true);await until(()=>!a.roomShield&&a.bothPresent,'room not revalidated');await a.send();
  second.faults.holdPath='/api/conversations/'+room.id;second.faults.holdMethod='GET';const late=b.loadDetail(room.id,b.viewEpoch);await until(()=>second.faults.held,'late detail not held');
  await a.endRoom();assert.equal(a.current,null);assert.equal(a.drafts.has(room.id),false);await until(()=>b.current===null,'peer not cleared');second.faults.release();await late;assert.equal(b.current,null);assert.equal(b.messages.length,0);assert.equal(b.peerText,'');assert.equal(b.roomShield,false);assert.equal(b.conversations.length,0);assert.equal(app.db.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
});
test('native offline exit clears immediately, retains an end retry and closes the peer after recovery',{timeout:15000},async t=>{
  const{a,b,room}=await fixture(t),base=a.api.baseURL;a.api.baseURL='http://127.0.0.1:9';a.changeText('断网前草稿');await a.endRoom();assert.equal(a.current,null);assert.equal(a.drafts.has(room.id),false);assert.ok(a.roomEnds.has(room.id));assert.match(a.notice,/尚未收到/);
  a.api.baseURL=base;await a.flushRoomEnds();await until(()=>b.current===null,'peer not cleared after retry');assert.equal(a.roomEnds.size,0);
});
test('native foreground return cannot uncover a room after its lease has expired',{timeout:15000},async t=>{
  const{a,b}=await fixture(t,{roomLeaseMs:700});a.setForeground(false);b.setForeground(false);assert.equal(a.roomShield,true);await until(()=>a.current===null&&b.current===null,'lease failed to clear clients');a.setForeground(true);await delay(60);assert.equal(a.current,null);assert.equal(a.messages.length,0);assert.equal(a.roomShield,false);
});
test('native cancelled creation discards a room whose response arrives after navigation',{timeout:15000},async t=>{
  const{a,b,first}=await fixture(t);await a.endRoom();await until(()=>b.current===null,'old room remains');
  first.faults.holdPath='/api/rooms';first.faults.holdMethod='POST';const creation=a.createRoom();await until(()=>first.faults.held,'create response not held');a.cancelNavigation();first.faults.release();await creation;await until(()=>a.conversations.length===0,'cancelled room remains in list');assert.equal(a.current,null);
  const snapshot=await a.socialRequest('/bootstrap');assert.equal(snapshot.conversations.length,0);
});

test('native room approval loads the challenge while the guest detail response is delayed', {timeout:15000}, async t => {
  const { a, b, second } = await fixture(t, {}, (guest, room) => {
    guest.faults.holdPath = `/api/conversations/${room.id}`;
    guest.faults.holdMethod = 'GET';
  });
  await until(() => second.faults.held && a.challengeReady && b.challengeReady, 'approval did not unlock the challenge while room detail was loading');
  second.faults.release();
});

test('native private-room challenge retries a failed initial load and plays on both clients', {timeout:15000}, async t => {
  const { app, a, b, first, room } = await fixture(t);
  await until(() => a.challengeReady && b.challengeReady, 'challenge did not load after admission');

  // Simulate losing the first challenge response when reopening the live view.
  a.resetChallenge();
  first.faults.dropPath = `/api/conversations/${room.id}/sentence-challenge`;
  await a.refreshChallenge();
  assert.equal(first.faults.dropPath, '');
  assert.equal(a.challengeReady, false);
  assert.equal(a.challengeEntryEnabled, true);
  const { ApiFailure } = first.loadSource('network/ApiClient');
  const request = a.api.request.bind(a.api);
  a.api.request = (path, method, ...args) => path.endsWith('/sentence-challenge') && method === 'POST'
    ? Promise.reject(new ApiFailure('接口不存在', 404, 'NOT_FOUND'))
    : request(path, method, ...args);
  try {
    assert.equal(await a.playChallenge('start', 0, '', true), false);
    assert.match(a.challengeError, /当前服务版本不支持一起扩写/);
  } finally { a.api.request = request; }
  await a.reportPresence();
  await until(() => a.challengeReady, 'presence did not retry the initial challenge load');

  assert.equal(await a.playChallenge('start', 0, '', true), true);
  await until(() => b.challengeGame?.invited, 'room challenge invitation did not reach the other client');
  assert.equal(await b.playChallenge('accept'), true);
  await until(() => a.challengeGame?.status === 'playing' && a.challengeGame.myTurn && b.challengeGame?.status === 'playing', 'accepted room challenge did not sync');
  assert.equal(await a.playChallenge('turn', 0, '星'), true);
  await until(() => b.challengeGame?.myTurn, 'room challenge did not pass the turn');
  assert.equal(await b.playChallenge('turn', 1, '光'), true);
  await until(() => a.challengeGame?.myTurn && a.challengeGame.text === '星光我看月亮', 'room challenge text did not sync');

  await a.endRoom();
  await until(() => b.current === null && b.challengeGame === null, 'room challenge did not clear when the room ended');
  assert.equal(app.db.prepare('SELECT COUNT(*) n FROM sentence_courses').get().n, 0);
});
