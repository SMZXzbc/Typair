import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';
import { samePageFixture } from './same-page-fixture.mjs';

test('presence shares one challenge visit per entry with the live peer only', async t => {
  const f = await samePageFixture(t);
  const peer = await f.stream(f.b, 'writing-peer');
  const otherDevice = await f.stream(f.b, 'writing-away');
  await f.stream(f.a, 'writer');
  await f.presence(f.b, 'writing-peer', 'live', 1);
  const post = (revision, flags = {}) => f.api('/presence', f.a, {
    clientId:'writer', conversationId:f.conversation.id, view:'live', revision, ...flags
  });
  await post(1, {shareDraft:false});
  await peer.wait('presence.changed', data => data.bothPresent && !data.peerSharing && data.peerChallengeVisit === '');

  await post(2, {inChallenge:true});
  const first = await peer.wait('presence.changed', data => !!data.peerChallengeVisit);
  assert.equal(first.peerSharing, false);
  await otherDevice.wait('presence.changed', data => data.bothPresent && !data.peerSharing && !data.peerChallengeVisit);
  const heartbeat = peer.events.length;
  await post(3, {inChallenge:true});
  assert.equal((await peer.wait('presence.changed', () => true, heartbeat)).peerChallengeVisit, first.peerChallengeVisit);

  const leaving = peer.events.length;
  await post(4, {view:'history', inChallenge:true});
  await peer.wait('presence.changed', data => data.peerChallengeVisit === '', leaving);
  await post(3, {inChallenge:true});
  const privateDraft = await f.presence(f.b, 'writing-peer', 'live', 2);
  assert.equal(privateDraft.peerChallengeVisit, '');
  await post(5, {inChallenge:true});
  await peer.wait('presence.changed', data => !!data.peerChallengeVisit && data.peerChallengeVisit !== first.peerChallengeVisit);
});

test('a live pair alternates, can finish on 31 characters, and unlocks only the next level', async t => {
  const f = await samePageFixture(t);
  const path = `/conversations/${f.conversation.id}/sentence-challenge`;
  const clients = ['challenge-a','challenge-b'];
  const users = [f.a,f.b];
  const stream = await f.stream(f.b,clients[1]);
  await f.stream(f.a,clients[0]);
  const action = (player, name, game, extra = {}, status = 200) => f.api(path,users[player],{
    action:name, clientId:clients[player], id:game?.id, revision:game?.revision, ...extra
  },status);

  await f.presence(f.a,clients[0]);
  assert.equal((await action(0,'start',null,{},409)).code,'CHALLENGE_AWAY');
  await f.presence(f.b,clients[1]);
  assert.equal((await f.api(path,f.c,undefined,404)).code,'NOT_FOUND');
  const initialCourse = await action(0,'start',null,{level:50});
  assert.equal(initialCourse.total,50);
  assert.equal(initialCourse.completed,0);
  const invite = initialCourse.game;
  assert.equal(invite.level,1);
  assert.equal(invite.status,'pending');
  assert.equal(invite.text,'我看月亮');
  assert.equal((await stream.wait('challenge.changed')).conversationId,f.conversation.id);
  assert.equal((await f.api(path,f.b)).game.invited,true);
  assert.equal((await action(0,'accept',invite,{},409)).code,'CHALLENGE_TURN');
  let game = (await action(1,'accept',invite)).game;
  assert.equal(game.myTurn,false);
  assert.equal((await action(1,'turn',game,{gap:0,text:'今晚'},409)).code,'CHALLENGE_TURN');
  assert.equal((await action(0,'turn',game,{gap:99,text:'晚'},400)).code,'CHALLENGE_GAP');
  assert.equal((await action(0,'turn',game,{gap:0,text:'今天晚'},400)).code,'CHALLENGE_TEXT');

  const initial = game;
  const submit = () => fetch(f.origin+'/api'+path,{
    method:'POST', headers:{Authorization:'Bearer '+f.a.token, 'Content-Type':'application/json'},
    body:JSON.stringify({action:'turn',clientId:clients[0],id:initial.id,revision:initial.revision,gap:1,text:'正'})
  });
  const submissions = await Promise.all([submit(),submit()]);
  const accepted = submissions.find(response => response.status === 200);
  const duplicate = submissions.find(response => response.status === 409);
  assert.ok(accepted && duplicate);
  game = (await accepted.json()).data.game;
  assert.equal((await duplicate.json()).error.code,'CHALLENGE_CHANGED');
  assert.equal(game.text,'我正看月亮');
  assert.equal((await action(0,'turn',initial,{gap:1,text:'正'},409)).code,'CHALLENGE_CHANGED');
  let next = 1;
  while (Array.from(game.text).length < 29) {
    game = (await action(next,'turn',game,{gap:0,text:'今天'})).game;
    next = 1 - next;
  }
  const lastTurn = game;
  const won = await action(next,'turn',game,{gap:0,text:'今天'});
  game = won.game;
  assert.equal(won.completed,1);
  assert.equal(game.status,'won');
  assert.equal(Array.from(game.text).length,31);
  assert.equal((await action(next,'turn',lastTurn,{gap:0,text:'今天'},409)).code,'CHALLENGE_CHANGED');
  const aWork = (await f.api(path+'/works',f.a)).works[0];
  const bWork = (await f.api(path+'/works',f.b)).works[0];
  assert.deepEqual({level:aWork.level,seed:aWork.seed,text:aWork.text},{level:1,seed:'我看月亮',text:game.text});
  assert.deepEqual(aWork.moves[0],{text:'正',at:1,own:true});
  assert.equal(bWork.moves[0].own,false);
  await f.api(path+'/works',f.c,undefined,404);
  const advanced = await action(1,'next',game,{level:50});
  assert.equal(advanced.game.level,2);
  assert.equal(advanced.game.text,'你推开窗');
  assert.equal(advanced.game.status,'playing');
  assert.equal((await action(1,'next',game,{},409)).code,'CHALLENGE_CHANGED');
  assert.equal((await action(1,'next',advanced.game,{},409)).code,'CHALLENGE_TURN');
  assert.deepEqual((await f.api(`/conversations/${f.conversation.id}/messages`,f.a)).messages,[]);
});

test('a replay during an unfinished level needs consent and chat can continue on either turn', async t => {
  const f = await samePageFixture(t);
  const base = `/conversations/${f.conversation.id}`, path = base+'/sentence-challenge';
  const users = [f.a,f.b], clientIds = ['replay-a','replay-b'];
  const streams = [];
  for (const [index,user] of users.entries()) {
    streams.push(await f.stream(user,clientIds[index]));
    await f.presence(user,clientIds[index]);
  }
  const post = (index,action,game,extra={},status=200) => f.api(path,users[index],{
    action, id:game?.id, revision:game?.revision, clientId:clientIds[index], ...extra
  },status);
  const finish = async (initial, first, text) => {
    let result = {game:initial};
    for (let turn = first; result.game.status === 'playing'; turn = 1-turn) {
      result = await post(turn,'turn',result.game,{gap:0,text});
    }
    return result;
  };
  let {game} = await post(0,'start');
  ({game} = await post(1,'accept',game));
  ({game} = await finish(game,0,'星光'));
  ({game} = await post(1,'next',game));
  ({game} = await finish(game,0,'月光'));
  assert.equal(game.level,2);
  ({game} = await post(1,'next',game));
  ({game} = await post(0,'turn',game,{gap:0,text:'微风'}));
  const interrupted = game;
  assert.equal((await post(1,'replay',game,{level:3},409)).code,'CHALLENGE_LOCKED');
  const oldWork = (await f.api(path+'/works',f.a)).works[0];
  const invite = (await post(1,'replay',game,{level:1})).game;
  assert.equal(invite.status,'pending');
  assert.equal(invite.replay,true);
  assert.equal(invite.replacesActiveGame,true);
  assert.equal((await f.api(path,f.a)).game.replacesActiveGame,true);
  assert.equal((await post(1,'accept',invite,{},409)).code,'CHALLENGE_TURN');
  assert.equal((await post(0,'replay',invite,{level:2},409)).code,'CHALLENGE_EXISTS');
  assert.equal((await post(1,'turn',interrupted,{gap:0,text:'山'},409)).code,'CHALLENGE_CHANGED');
  assert.deepEqual((await post(0,'decline',invite)).game,interrupted);
  const cancelled = (await post(0,'replay',game,{level:2})).game;
  assert.deepEqual((await post(0,'decline',cancelled)).game,interrupted);
  const expired = (await post(1,'replay',game,{level:1})).game;
  const now = Date.now;
  const clock = t.mock.method(Date,'now',() => now()+120_001);
  try {
    assert.deepEqual((await f.api(path,f.a)).game,interrupted);
  } finally {
    clock.mock.restore();
  }
  await f.presence(f.a,clientIds[0]);
  await f.presence(f.b,clientIds[1]);
  assert.equal((await post(0,'accept',expired,{},409)).code,'CHALLENGE_CHANGED');
  const secondInvite = (await post(1,'replay',game,{level:1})).game;
  game = (await post(0,'accept',secondInvite)).game;
  assert.equal(game.level,1);
  assert.equal(game.status,'playing');
  assert.equal(game.replacesActiveGame,undefined);
  assert.equal(game.text,'我看月亮');
  assert.equal((await post(1,'turn',interrupted,{gap:0,text:'山'},409)).code,'CHALLENGE_CHANGED');
  assert.equal((await f.api(path+'/works',f.a)).works.length,2);
  const version = game.revision;
  for (const [index,text] of ['我们写个新版本','好呀'].entries()) {
    const message = await f.api(base+'/messages',users[index],{text,clientMessageId:'replay-chat-'+index},201);
    await streams[1-index].wait('message.created',({message:other})=>other.id===message.id);
  }
  assert.equal((await f.api(path,f.b)).game.revision,version);
  const completed = await finish(game,1,'远山');
  assert.equal(completed.completed,2);
  assert.equal(completed.workCount,3);
  const {works} = await f.api(path+'/works',f.a);
  assert.deepEqual(works[0],oldWork);
  assert.notEqual(works[2].id,oldWork.id);
  assert.equal(works[2].attempt,2);
  assert.equal(works[2].moves[0].own,false);
  assert.deepEqual((await f.api(base+'/messages',f.a)).messages.map(message=>message.text),['我们写个新版本','好呀']);
  const afterReplay = await post(0,'next',completed.game);
  assert.equal(afterReplay.game.status,'pending');
  assert.equal(afterReplay.game.replacesActiveGame,undefined);
  const third = await post(1,'accept',afterReplay.game);
  assert.equal(third.game.level,3);
  const levelTwoInvite = (await post(0,'replay',third.game,{level:2})).game;
  assert.equal((await post(1,'next',levelTwoInvite,{},409)).code,'CHALLENGE_TURN');
  let levelTwoReplay = (await post(1,'accept',levelTwoInvite)).game;
  assert.equal(levelTwoReplay.level,2);
  assert.equal(levelTwoReplay.text,'你推开窗');
  levelTwoReplay = (await post(0,'turn',levelTwoReplay,{gap:0,text:'轻轻'})).game;
  const nextInvite = (await post(1,'next',levelTwoReplay)).game;
  assert.equal(nextInvite.level,3);
  assert.equal(nextInvite.status,'pending');
  assert.equal(nextInvite.invited,false);
  assert.equal(nextInvite.replay,undefined);
  assert.equal(nextInvite.replacesActiveGame,true);
  assert.equal((await f.api(path,f.a)).game.invited,true);
  assert.equal((await post(1,'accept',nextInvite,{},409)).code,'CHALLENGE_TURN');
  assert.equal((await post(0,'next',nextInvite,{},409)).code,'CHALLENGE_TURN');
  assert.deepEqual((await post(0,'decline',nextInvite)).game,levelTwoReplay);
  const cancelledNext = (await post(0,'next',levelTwoReplay)).game;
  assert.deepEqual((await post(0,'decline',cancelledNext)).game,levelTwoReplay);
  const retried = (await post(1,'next',levelTwoReplay)).game;
  assert.equal((await post(0,'accept',nextInvite,{},409)).code,'CHALLENGE_CHANGED');
  const resumed = await post(0,'accept',retried);
  assert.equal(resumed.completed,2);
  assert.equal(resumed.workCount,3);
  assert.equal(resumed.game.level,3);
  assert.equal(resumed.game.text,'猫趴在门口');
  assert.equal(resumed.game.status,'playing');
  assert.equal(resumed.game.replay,undefined);
  assert.equal(resumed.game.myTurn,false);
  const peerGame = (await f.api(path,f.b)).game;
  assert.deepEqual(peerGame,{...resumed.game,myTurn:true});
});

test('temporary-room challenges expose no account identifiers and end with the room', async t => {
  const { app, api, a, b, stream, presence } = await samePageFixture(t);
  const room = await api('/rooms',a,{privacyVersion:1,alias:'青禾'},201);
  const base = `/conversations/${room.id}`, path = base + '/sentence-challenge';
  await api('/rooms/join',b,{privacyVersion:1,inviteCode:room.inviteCode,alias:'小雨'});
  await api(path,b,undefined,404);
  const detail = await api(base,a);
  await api(base+'/admission',a,{requestId:detail.conversation.requests[0].id,accepted:true});
  await stream(a,'room-game-a');
  const peer = await stream(b,'room-game-b');
  await presence(a,'room-game-a','live',1,room.id);
  await presence(b,'room-game-b','live',1,room.id);
  const { game } = await api(path,a,{action:'start',clientId:'room-game-a'});
  assert.deepEqual(Object.keys(game).sort(),['id','invited','last','level','myTurn','revision','status','text']);
  assert.deepEqual(await peer.wait('challenge.changed'),{conversationId:room.id});
  let playing = (await api(path,b,{action:'accept',clientId:'room-game-b',id:game.id,revision:game.revision})).game;
  for (let index=0; index<13; index++) {
    playing = (await api(path,index%2?b:a,{action:'turn',clientId:index%2?'room-game-b':'room-game-a',id:playing.id,revision:playing.revision,gap:0,text:'星星'})).game;
  }
  assert.equal((await api(path+'/works',b)).works.length,1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS total FROM sentence_courses').get().total,0);
  await api(base+'/end',b,{});
  assert.equal((await api(path,a,undefined,410)).code,'ROOM_ENDED');
  await api(path+'/works',b,undefined,410);
});

test('all 50 levels end in 50 works and the same course survives a service restart', async () => {
  const dir = await mkdtemp(join(tmpdir(),'typair-course-test-'));
  const dbPath = join(dir,'course.sqlite');
  let stop;
  let restarted;
  try {
    const f = await samePageFixture({after:callback=>{stop=callback;}},{dbPath});
    const clients=['course-a','course-b'], users=[f.a,f.b], path=`/conversations/${f.conversation.id}/sentence-challenge`;
    for (let index=0; index<2; index++) {
      await f.stream(users[index],clients[index]);
      await f.presence(users[index],clients[index]);
    }
    const post=(player,action,game,extra={},status=200)=>f.api(path,users[player],{clientId:clients[player],action,id:game?.id,revision:game?.revision,...extra},status);
    let {game} = await post(0,'start');
    ({game} = await post(1,'accept',game));
    let player=0;
    const prompts=new Set();
    for(let level=1; level<=50; level++){
      assert.equal(game.level,level);
      prompts.add(game.text);
      while(game.status === 'playing'){
        ({game} = await post(player,'turn',game,{text:'星星',gap:0}));
        player=1-player;
      }
      if(level===50) break;
      ({game} = await post(1-player,'next',game));
    }
    assert.equal(prompts.size,50);
    assert.equal((await post(0,'next',game,{},409)).code,'CHALLENGE_COMPLETE');
    // Rows saved before replay support have no work ID.
    f.app.db.prepare("UPDATE sentence_courses SET state_json=json_remove(state_json,'$.works[0].id') WHERE conversation_id=?").run(f.conversation.id);
    ({game} = await post(0,'replay',game,{level:1}));
    ({game} = await post(1,'accept',game));
    player = 0;
    while(game.status === 'playing'){
      ({game} = await post(player,'turn',game,{text:'月光',gap:0}));
      player=1-player;
    }
    ({game} = await post(0,'replay',game,{level:2}));
    ({game} = await post(1,'accept',game));
    ({game} = await post(0,'turn',game,{text:'星光',gap:1}));
    const activeReplay = game;
    const pendingReplay = await post(1,'replay',game,{level:3});
    assert.equal(pendingReplay.game.status,'pending');
    await stop();stop=null;
    restarted=await createApp({dbPath});
    const {port}=await restarted.listen(0,'127.0.0.1');
    const fetchCourse=async suffix=>{
      const response=await fetch(`http://127.0.0.1:${port}/api${path}${suffix}`,{headers:{Authorization:'Bearer '+f.b.token}});
      assert.equal(response.status,200);
      return (await response.json()).data;
    };
    const course = await fetchCourse('');
    assert.equal(course.completed,50);
    assert.equal(course.workCount,51);
    assert.deepEqual(course.game,{...activeReplay,myTurn:true});
    const {works}=await fetchCourse('/works');
    assert.equal(works.length,51);
    assert.equal(works[0].id,'level-1');
    assert.equal(works[49].seed,'我们写完最后一句');
    assert.equal(works[50].attempt,2);
  } finally {
    if(stop)await stop();
    if(restarted)await restarted.close();
    for (const suffix of ['', '-wal', '-shm']) await rm(dbPath+suffix,{force:true});
    await rmdir(dir);
  }
});
