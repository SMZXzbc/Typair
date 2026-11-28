import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../../server/app.mjs';
import {nativeClient} from './native-runtime.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let i=0;i<200;i++){if(check())return;await delay(20);}assert.fail('状态同步超时');}
async function fixture(t){
  const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),clients=[];
  const origin=`http://127.0.0.1:${port}`;
  async function client(name){const r=nativeClient();clients.push(r);r.chat.baseURL=origin;await r.chat.initialize();await r.chat.authenticate(name,'password123',name,true);await until(()=>r.chat.connected);return r;}
  async function api(path,token,body){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),value=await r.json();assert.ok(r.ok,JSON.stringify(value));return value.data;}
  t.after(async()=>{clients.forEach(r=>{r.faults.release?.();r.chat.dispose();r.social.dispose();});await app.close();});
  return {client,api};
}
test('native status settings update both friend lists live and never expose invisible as a distinct friend mode',async t=>{
  const f=await fixture(t),a=await f.client('native_presence_a'),b=await f.client('native_presence_b');
  const request=await f.api('/friends/requests',a.chat.api.token,{userId:b.chat.user.id});await f.api('/friends/requests/'+request.id+'/accept',b.chat.api.token,{});
  await f.api('/conversations/friend',a.chat.api.token,{userId:b.chat.user.id});await b.chat.refresh();
  for(const mode of ['dnd','invisible','online']){await a.chat.setPresenceMode(mode);await until(()=>b.chat.friends[0]?.presence===(mode==='invisible'?null:mode));
    assert.equal(b.chat.conversations[0].peer.presence,mode==='invisible'?null:mode);assert.equal(b.chat.friends[0].presenceMode,undefined);assert.equal(a.chat.presenceMode(),mode);}
  b.faults.holdPath='/api/conversations/'+b.chat.conversations[0].id;b.faults.holdMethod='GET';
  const opening=b.chat.openConversation(b.chat.conversations[0]);await until(()=>b.faults.held);
  a.chat.api.stop();await until(()=>b.chat.friends[0]?.presence===null);b.faults.release();await opening;
  assert.equal(b.chat.current.peer.presence,null);assert.notEqual(b.chat.current.peerOnline,true);
});
test('native chat shows a return banner for as long as the peer stays in the challenge',async t=>{
  const f=await fixture(t),a=await f.client('native_challenge_a'),b=await f.client('native_challenge_b');
  const request=await f.api('/friends/requests',a.chat.api.token,{userId:b.chat.user.id});
  await f.api(`/friends/requests/${request.id}/accept`,b.chat.api.token,{});
  await f.api('/conversations/friend',a.chat.api.token,{userId:b.chat.user.id});
  await Promise.all([a.chat.refresh(),b.chat.refresh()]);
  await Promise.all([a.chat.openConversation(a.chat.conversations[0]),b.chat.openConversation(b.chat.conversations[0])]);
  await until(()=>a.chat.bothPresent && b.chat.bothPresent);
  b.chat.changeText('草稿依然保留');

  assert.equal(await a.chat.playChallenge('start',0,'',true),true);
  await until(()=>b.chat.peerChallengeUnread && !!b.chat.challengeGame);
  const firstVisit=b.chat.peerChallengeVisit;
  assert.equal(b.chat.challengeReminderVisible,true);
  assert.equal(b.chat.ownText,'草稿依然保留');
  b.chat.setChallengeMode(true);
  assert.equal(b.chat.challengeReminderVisible,false);
  assert.equal(b.chat.peerChallengeUnread,false);
  b.chat.setChallengeMode(false);
  assert.equal(b.chat.peerChallengeUnread,false);
  assert.equal(b.chat.challengeReminderVisible,true);

  a.chat.setChallengeMode(false);
  await until(()=>!b.chat.peerChallengeVisit);
  assert.equal(b.chat.challengeReminderVisible,false);
  a.chat.setChallengeMode(true);
  await until(()=>b.chat.peerChallengeUnread && b.chat.peerChallengeVisit!==firstVisit);
  assert.equal(b.chat.challengeReminderVisible,true);
  a.chat.setForeground(false);
  await until(()=>!b.chat.peerChallengeUnread);
  assert.equal(b.chat.challengeReminderVisible,false);
});
test('native invisible/dnd pause notifications, persist disabled preference, and going online requires an explicit opt-in',async t=>{
  const f=await fixture(t),a=await f.client('native_presence_notify');let clears=0,prompts=0;const saved=new Map();
  a.chat.notifier={enable:async()=>{prompts++;return true;},clear(){clears++;},cancelConversation(){},publish:async()=>{}};
  a.chat.pref={putSync:(k,v)=>saved.set(k,v),flush:async()=>{}};
  await a.chat.setNotifications(true);assert.equal(a.chat.notificationsEnabled,true);
  for(const mode of ['dnd','invisible']){await a.chat.setPresenceMode(mode);assert.equal(a.chat.notificationsEnabled,false);assert.equal(saved.get('messageNotifications'),false);await a.chat.setNotifications(true);assert.equal(a.chat.notificationsEnabled,false);}
  assert.equal(prompts,1);assert.ok(clears>0);await a.chat.setPresenceMode('online');assert.equal(a.chat.notificationsEnabled,false);
  await a.chat.setNotifications(true);assert.equal(a.chat.notificationsEnabled,true);
});
test('a delayed notification permission response cannot re-enable reminders after choosing invisible',async t=>{
  const f=await fixture(t),a=await f.client('native_presence_permission');let release;
  a.chat.notifier={enable:()=>new Promise(resolve=>{release=resolve;}),clear(){},cancelConversation(){},publish:async()=>{}};
  const permission=a.chat.setNotifications(true);await until(()=>!!release);await a.chat.setPresenceMode('invisible');release(true);await permission;
  assert.equal(a.chat.notificationsEnabled,false);
});
test('a bootstrap captured before a mode change cannot revive the old status',async t=>{
  const f=await fixture(t),a=await f.client('native_presence_stale');a.faults.holdPath='/api/bootstrap';a.faults.holdMethod='GET';
  const old=a.chat.refresh();await until(()=>a.faults.held);
  const change=a.chat.setPresenceMode('invisible');await until(()=>a.chat.presenceMode()==='invisible');
  a.faults.release();await Promise.all([old,change]);assert.equal(a.chat.presenceMode(),'invisible');
});
