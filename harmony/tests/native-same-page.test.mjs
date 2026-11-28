import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeClient} from './native-runtime.mjs';
import {samePageFixture,delay} from '../../tests/same-page-fixture.mjs';
async function until(check,reason){for(let i=0;i<200;i++){if(check())return;await delay(20);}assert.fail(reason);}
async function fixture(t){
  const f=await samePageFixture(t),runtimes=[nativeClient(),nativeClient()],clients=runtimes.map(r=>r.chat);
  const close=f.app.close;
  f.app.close=async()=>{for(const runtime of runtimes){runtime.faults.release?.();runtime.chat.samePage.reset();runtime.chat.dispose();runtime.social.dispose();}await close();};
  for(let i=0;i<2;i++){await clients[i].initialize();await clients[i].saveServer(f.origin);await clients[i].authenticate([f.a,f.b][i].user.username,'password123','',false);}
  await until(()=>clients.every(c=>c.connected),'native streams ready');return{...f,runtimes,clients};
}

test('native invitation accept enters only the requested friend conversation and preserves both drafts',async t=>{
  const f=await fixture(t),[a,b]=f.clients;
  await a.openConversation(f.conversation);a.changeText('甲尚未发出的句子');
  await a.samePage.invite(f.conversation.id);await until(()=>b.samePage.incoming.length===1,'incoming invite');
  assert.equal(b.page,'home');
  await b.acceptSamePage(b.samePage.incoming[0].id);await until(()=>a.bothPresent&&b.bothPresent,'same page after acceptance');
  assert.equal(a.ownText,'甲尚未发出的句子');assert.equal(b.current.id,f.conversation.id);
  assert.equal((await f.api(`/conversations/${f.conversation.id}/messages`,f.a)).messages.length,0);
});

test('native knocks deduplicate and muted receiver remains silent without changing input state',async t=>{
  const f=await fixture(t),[a,b]=f.clients;
  await a.openConversation(f.conversation);await b.openConversation(f.conversation);await until(()=>a.bothPresent&&b.bothPresent,'together');
  a.changeText('甲的中文草稿');b.changeText('乙的中文草稿');
  const before=b.samePage.knockSerial;await a.samePage.knock(f.conversation.id,true,{x:.23,y:.71});await until(()=>b.samePage.knockSerial===before+1,'peer knock');
  assert.equal(b.samePage.knockPoint.x,.23);assert.equal(b.samePage.knockPoint.y,.71);assert.equal(b.samePage.knockRoom,f.conversation.id);
  assert.equal(a.ownText,'甲的中文草稿');assert.equal(b.ownText,'乙的中文草稿');assert.equal(a.page,'live');assert.equal(b.page,'live');
  const data={conversationId:f.conversation.id,eventId:'deduplicated',userId:f.a.user.id};
  b.samePage.receive(data,f.conversation.id,true);b.samePage.receive(data,f.conversation.id,true);assert.equal(b.samePage.knockSerial,before+2);
  await b.samePage.preference('knocksEnabled',false);b.samePage.receive({...data,eventId:'disabled'},f.conversation.id,true);assert.equal(b.samePage.knockSerial,before+2);
  assert.equal(a.samePage.knockReady,false);
});

test('native simultaneous star sends keep both local and received effects with independent points',async t=>{
  const f=await fixture(t),[a,b]=f.clients;
  await a.openConversation(f.conversation);await b.openConversation(f.conversation);await until(()=>a.bothPresent&&b.bothPresent,'together');
  const pa={x:.2,y:.65},pb={x:.8,y:.75};
  await Promise.all([a.samePage.knock(f.conversation.id,true,pa),b.samePage.knock(f.conversation.id,true,pb)]);
  await until(()=>a.samePage.knockBursts.length===2&&b.samePage.knockBursts.length===2,'both bursts on both sides');
  for(const [store,own,peer]of[[a.samePage,pa,pb],[b.samePage,pb,pa]]){
    assert.equal(store.knockBursts.filter(burst=>burst.own).length,1);assert.equal(store.knockBursts.filter(burst=>!burst.own).length,1);
    assert.equal(store.knockBursts.find(burst=>burst.own).point.x,own.x);assert.equal(store.knockBursts.find(burst=>!burst.own).point.x,peer.x);
  }
  assert.equal((await f.api(`/conversations/${f.conversation.id}/messages`,f.a)).messages.length,0);
  await until(()=>a.samePage.knockBursts.length===0&&b.samePage.knockBursts.length===0,'both bursts collected');
});

test('native accepts a server-validated live star during a local presence response race',async t=>{
  const f=await fixture(t),[a,b]=f.clients;
  await a.openConversation(f.conversation);await b.openConversation(f.conversation);await until(()=>a.bothPresent&&b.bothPresent,'together');
  // The server still has both live clients; a stale local response briefly
  // reports otherwise. It must not overrule a validated event on that stream.
  b.bothPresent=false;
  await a.samePage.knock(f.conversation.id,true,{x:.35,y:.7});
  await until(()=>b.samePage.knockBursts.length===1,'server-validated star received');
  assert.equal(b.samePage.knockBursts[0].own,false);
  b.setForeground(false);assert.equal(b.samePage.knockBursts.length,0);
});

test('native late acceptance cannot navigate after user leaves, and logout clears pending interaction responses',{timeout:12000},async t=>{
  const f=await fixture(t),[a,b]=f.clients,br=f.runtimes[1];
  await a.samePage.invite(f.conversation.id);await until(()=>b.samePage.incoming.length===1,'invite ready');const id=b.samePage.incoming[0].id;
  br.faults.holdPath=`/api/same-page/invitations/${id}/accept`;
  const accepting=b.acceptSamePage(id);await until(()=>br.faults.held,'accept response held');
  b.cancelNavigation();br.faults.release();await accepting;assert.equal(b.page,'home');assert.equal(b.current,null);
  await b.logout();assert.equal(b.samePage.incoming.length,0);assert.equal(b.samePage.panel,false);assert.equal(b.samePage.knockSerial,0);
});
