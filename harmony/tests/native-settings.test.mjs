import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.mjs';
import { nativeClient } from './native-runtime.mjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check){for(let i=0;i<200;i++){if(check())return;await delay(20);}assert.fail('等待设置请求超时');}
async function fixture(t){
  const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),clients=[];
  const origin=`http://127.0.0.1:${port}`;
  async function client(name){const r=nativeClient();clients.push(r);r.chat.baseURL=origin;await r.chat.initialize();await r.chat.authenticate(name,'password123',name,true);await until(()=>r.chat.connected);return r;}
  t.after(async()=>{clients.forEach(r=>{r.faults.release?.();r.chat.dispose();r.social.dispose();});await app.close();});
  const settings=(r,callback)=>new (r.loadSource('model/SettingsStore').SettingsStore)(r.chat,callback);
  return {client,settings};
}

test('animation changes persist when leaving the settings page and preserve a later presence choice',async t=>{
  const f=await fixture(t),r=await f.client('settings_motion');
  await r.chat.saveProfile(r.chat.user.nickname,r.chat.user.avatar,false);
  const store=f.settings(r);r.faults.holdPath='/api/social/profile';
  const enabling=store.setAnimations(true);await until(()=>r.faults.held);
  store.dispose();await r.chat.setPresenceMode('invisible');r.faults.release();await enabling;
  assert.equal(r.chat.user.animations,true);assert.equal(r.chat.presenceMode(),'invisible');
  r.chat.reducedMotion=true;assert.equal(r.chat.motionAllowed(),false);
  const actual=await r.chat.profileRequest('/social/profiles/'+r.chat.user.id);
  assert.equal(actual.user.animations,true);assert.equal(actual.user.presenceMode,'invisible');
  await f.settings(r).setAnimations(false);
  assert.equal(r.chat.user.animations,false);
  assert.equal((await r.chat.profileRequest('/social/profiles/'+r.chat.user.id)).user.animations,false);
});

test('privacy settings read and save only the selected visibility field',async t=>{
  const f=await fixture(t),r=await f.client('settings_privacy');let updated;
  await r.chat.socialRequest('/social/profile',JSON.stringify({bio:'保留这段资料',visibility:{bio:'self'}}));
  const store=f.settings(r,p=>{updated=p;});await store.loadPrivacy();assert.equal(store.onlineVisibility,'friends');
  for(const choice of ['self','public','friends']){await store.saveOnlineVisibility(choice);assert.equal(store.onlineVisibility,choice);assert.equal(updated.visibility.online,choice);assert.equal(updated.visibility.bio,'self');assert.equal(updated.bio,'保留这段资料');}
  await store.saveOnlineVisibility('invalid');assert.equal(store.onlineVisibility,'friends');
});

test('a delayed privacy summary cannot populate a different account or disposed page',async t=>{
  const f=await fixture(t),r=await f.client('settings_old');let callbacks=0;const store=f.settings(r,()=>callbacks++);
  r.faults.holdPath='/api/social/profiles/'+r.chat.user.id;r.faults.holdMethod='GET';const reading=store.loadPrivacy();await until(()=>r.faults.held);
  store.dispose();await r.chat.logout();await r.chat.authenticate('settings_new','password123','新账号',true);r.faults.release();await reading;
  assert.equal(store.onlineVisibility,'');assert.equal(callbacks,0);assert.equal(r.chat.user.username,'settings_new');
});

test('reconnecting settings preserves the login, presence preference and local draft',async t=>{
  const f=await fixture(t),r=await f.client('settings_reconnect');await r.chat.setPresenceMode('dnd');r.chat.ownText='未发送草稿';
  const token=r.chat.api.token,store=f.settings(r);await store.reconnect();await until(()=>r.chat.connected);
  assert.equal(r.chat.api.token,token);assert.equal(r.chat.presenceMode(),'dnd');assert.equal(r.chat.ownText,'未发送草稿');assert.equal(store.error,'');assert.equal(store.busy,false);
});

test('a held connection check cannot reconnect or add feedback after logout and page disposal',async t=>{
  const f=await fixture(t),r=await f.client('settings_connection_race'),store=f.settings(r);
  r.faults.holdPath='/api/health';r.faults.holdMethod='GET';const checking=store.reconnect();await until(()=>r.faults.held);
  store.dispose();await r.chat.logout();r.faults.release();await checking;
  assert.equal(r.chat.user,null);assert.equal(r.chat.connected,false);assert.equal(store.notice,'');
});
