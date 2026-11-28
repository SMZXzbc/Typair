import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { createApp } from '../../server/app.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i=0;i<160;i++) { if(check()) return; await delay(25); } assert.fail('等待原生状态超时'); }
const vault = () => ({ value:null, read(){return this.value;}, write(value){this.value={...value};}, clear(){this.value=null;} });
async function fixture(t) {
  const app = await createApp({dbPath:':memory:'}); const {port}=await app.listen(0,'127.0.0.1');
  const origin=`http://127.0.0.1:${port}`, clients=[];
  async function client(storage=null, before=()=>{}) {
    const runtime=nativeClient();clients.push(runtime);runtime.chat.baseURL=origin;runtime.chat.sessionVault=storage;before(runtime);
    await runtime.chat.initialize();return runtime;
  }
  async function api(path,token,body) {
    const response=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const json=await response.json();assert.ok(response.ok,JSON.stringify(json));return json.data;
  }
  t.after(async()=>{clients.forEach(r=>{r.faults.release?.();r.chat.dispose();r.social.dispose();});await app.close();});
  return {origin,client,api};
}

test('session credentials are restricted to their server origin and validated before use',()=>{
  const {sessionToken}=nativeClient().loadSource('model/Continuity');
  const token='a'.repeat(43), origin='https://chat.example:443';
  assert.equal(sessionToken({origin,token},origin+'/'),token);
  for(const record of [null,{}, {origin,token:'x\nAuthorization:evil'}, {origin:'http://other.test',token}]) assert.equal(sessionToken(record,origin),'');
});

test('a cold native launch restores a verified account without persisting conversations or drafts',async t=>{
  const f=await fixture(t), storage=vault(), first=await f.client(storage);
  await first.chat.authenticate('continuity_one','password123','纸笺',true);
  assert.deepEqual(Object.keys(storage.value).sort(),['origin','token']);
  first.chat.ownText='未发送的内容';first.chat.dispose();
  const next=await f.client(storage);
  assert.equal(next.chat.user.username,'continuity_one');assert.equal(next.chat.sessionState,'ready');assert.equal(next.chat.snapshotReady,true);
  assert.equal(next.chat.ownText,'');assert.equal(next.chat.current,null);
});

test('network failures preserve the secure credential and allow retry without a password',async t=>{
  const f=await fixture(t),storage=vault(),first=await f.client(storage);
  await first.chat.authenticate('continuity_retry','password123','重连',true);first.chat.dispose();const token=storage.value.token;
  const next=await f.client(storage,r=>{r.faults.dropPath='/api/me';});
  assert.equal(next.chat.sessionState,'offline');assert.equal(next.chat.user,null);assert.equal(storage.value.token,token);
  await next.chat.restoreSession();assert.equal(next.chat.sessionState,'ready');assert.equal(next.chat.user.username,'continuity_retry');
});

test('an expired or revoked account returns to login and erases the saved bearer',async t=>{
  const f=await fixture(t),storage=vault(),first=await f.client(storage);
  await first.chat.authenticate('continuity_expired','password123','过期',true);first.chat.dispose();
  await f.api('/auth/logout',storage.value.token,{});
  const next=await f.client(storage);
  assert.equal(next.chat.user,null);assert.equal(next.chat.sessionState,'signed-out');assert.equal(storage.value,null);assert.match(next.chat.notice,/过期/);
});

test('logout during an in-flight restore cannot resurrect the account or write its bearer back',async t=>{
  const f=await fixture(t),storage=vault(),first=await f.client(storage);
  await first.chat.authenticate('continuity_race','password123','退出',true);first.chat.dispose();
  const runtime=nativeClient();runtime.chat.baseURL=f.origin;runtime.chat.sessionVault=storage;
  runtime.faults.holdPath='/api/me';runtime.faults.holdMethod='GET';
  t.after(()=>{runtime.faults.release?.();runtime.chat.dispose();runtime.social.dispose();});
  const restoring=runtime.chat.initialize();await until(()=>runtime.faults.held);
  await runtime.chat.logout();runtime.faults.release();await restoring;
  assert.equal(runtime.chat.user,null);assert.equal(runtime.chat.api.token,'');assert.equal(storage.value,null);assert.equal(runtime.chat.sessionState,'signed-out');
});

test('logout tombstone prevents restoration even if removal from Asset Store fails',async t=>{
  const f=await fixture(t),storage=vault(),first=await f.client(storage);
  await first.chat.authenticate('continuity_tomb','password123','安全',true);first.chat.dispose();
  const values=new Map(),pref={getSync:(key,def)=>values.has(key)?values.get(key):def,putSync:(key,value)=>values.set(key,value),flush:async()=>{}};
  const next=await f.client(storage);next.chat.pref=pref;storage.clear=()=>{throw new Error('locked');};
  await next.chat.logout();assert.equal(values.get('restoreSession'),false);
  const cold=await f.client(storage,r=>{r.chat.pref=pref;});assert.equal(cold.chat.user,null);assert.equal(cold.chat.sessionState,'signed-out');
});

test('first-conversation guidance follows incoming requests, friends, pending requests and an empty account',()=>{
  const {firstConversation}=nativeClient().loadSource('model/Continuity');
  assert.equal(firstConversation(0,0,0).action,'add');assert.equal(firstConversation(0,0,2).action,'requests');
  assert.equal(firstConversation(2,0,1).action,'contacts');assert.equal(firstConversation(2,1,0).action,'requests');
});

test('notification policy rejects drafts/rooms, self sends, history cutoffs, visible conversations and replayed events',()=>{
  const {FriendNoticeGate}=nativeClient().loadSource('model/Continuity');
  const conversation={id:'friend-one',type:'friend',status:'active',peer:{id:'peer'},clearBeforeSequence:2};
  let serial=0;const message=(extra={})=>({id:'m'+(++serial),senderId:'peer',conversationId:'friend-one',sequence:serial+3,...extra});
  const gate=new FriendNoticeGate();const take=(m,c=conversation,enabled=true,foreground=true,page='home',id='')=>gate.take(m,c,'me',enabled,foreground,page,id);
  const received=message();assert.equal(take(received).conversationId,'friend-one');assert.equal(take(received),null);
  assert.equal(take(message({senderId:'me'})),null);assert.equal(take(message(),{...conversation,type:'room'}),null);
  assert.equal(take(message(),null),null);assert.equal(take(message({sequence:1})),null);
  assert.equal(take(message(),conversation,false),null);assert.equal(take(message(),conversation,true,false),null);
  assert.equal(take(message(),conversation,true,true,'live','friend-one'),null);
  assert.equal(take(message(),conversation,true,true,'history','friend-one'),null);
});

test('actual friend events notify once, respect visible chat, and notification taps revalidate membership',async t=>{
  const f=await fixture(t),a=await f.client(),b=await f.client();
  await a.chat.authenticate('continuity_alice','password123','甲',true);await b.chat.authenticate('continuity_bob','password123','乙',true);
  await a.chat.requestFriend(b.chat.user.id);await b.chat.refresh();await b.chat.answerRequest(b.chat.incoming[0].id,true);await a.chat.refresh();await b.chat.refresh();
  await a.chat.openFriend(b.chat.user.id);await b.chat.refresh();
  const notices=[],cancelled=[];let cleared=0;
  b.chat.notifier={enable:async()=>true,isEnabled:async()=>true,publish:async n=>notices.push(n),cancelConversation(id){cancelled.push(id);},clear(){cleared++;}};
  await b.chat.setNotifications(true);await until(()=>a.chat.connected&&b.chat.connected);
  a.chat.changeText('第一封正式消息');await a.chat.send();await until(()=>notices.length===1);
  const c=a.chat.current, row=c.lastMessage || a.chat.latestOwn;
  b.chat.handleEvent({type:'message.created',data:{message:row}});await delay(80);assert.equal(notices.length,1);
  await b.chat.conversationAction(c.id,'read');assert.ok(cancelled.includes(c.id));
  b.chat.queueNotice(c.id,'another-account');await delay(100);assert.equal(b.chat.current,null);
  b.chat.queueNotice(c.id,b.chat.user.id);await until(()=>b.chat.current?.id===c.id);
  a.chat.changeText('正在看的消息');await a.chat.send();await delay(180);assert.equal(notices.length,1);
  b.chat.leaveConversation();b.chat.setForeground(false);a.chat.changeText('后台保持未读');await a.chat.send();await delay(180);assert.equal(notices.length,1);
  await b.chat.logout();assert.ok(cleared>0);
});

test('notification permission denial does not block chat or leave the setting enabled',async t=>{
  const f=await fixture(t),a=await f.client();await a.chat.authenticate('continuity_permission','password123','权限',true);
  a.chat.notifier={enable:async()=>{throw new Error('denied');},clear(){}};
  await a.chat.setNotifications(true);assert.equal(a.chat.notificationsEnabled,false);assert.ok(a.chat.user);assert.match(a.chat.notice,/未开启/);
  let release;
  a.chat.notifier.enable=()=>new Promise(r=>{release=r;});
  const enabling=a.chat.setNotifications(true);await a.chat.setNotifications(false);release(true);await enabling;
  assert.equal(a.chat.notificationsEnabled,false,'迟到的授权结果不能撤销用户关闭提醒的操作');
});

test('a revoked running session exits on reconnect and removes its saved credential',async t=>{
  const f=await fixture(t),storage=vault(),runtime=await f.client(storage);
  await runtime.chat.authenticate('continuity_live_expiry','password123','过期',true);await until(()=>runtime.chat.connected);
  await f.api('/auth/logout',storage.value.token,{});await until(()=>runtime.chat.user===null);
  assert.equal(runtime.chat.sessionState,'signed-out');assert.equal(storage.value,null);assert.equal(runtime.chat.connected,false);
});

test('a delayed unauthorized response from an old bearer cannot log out a newer login',async t=>{
  const f=await fixture(t),runtime=await f.client();
  await runtime.chat.authenticate('continuity_old_bearer','password123','旧请求',true);runtime.chat.api.stop();
  await f.api('/auth/logout',runtime.chat.api.token,{});
  runtime.faults.holdPath='/api/me';runtime.faults.holdMethod='GET';
  const old=runtime.chat.api.request('/me').catch(error=>error);await until(()=>runtime.faults.held);
  await runtime.chat.logout(false);await runtime.chat.authenticate('continuity_old_bearer','password123','',false);
  const token=runtime.chat.api.token;runtime.faults.release();assert.equal((await old).status,401);
  assert.equal(runtime.chat.user.username,'continuity_old_bearer');assert.equal(runtime.chat.api.token,token);
});

test('Asset Store adapter keeps the bearer local to the device and handles an absent asset',()=>{
  let values=null;
  const asset={Tag:{ALIAS:1,SECRET:2,ACCESSIBILITY:3,SYNC_TYPE:4,CONFLICT_RESOLUTION:5,RETURN_TYPE:6},ReturnType:{ALL:0},Accessibility:{DEVICE_FIRST_UNLOCKED:1},SyncType:{NEVER:0},ConflictResolution:{OVERWRITE:0},
    querySync(){if(!values)throw Object.assign(new Error('missing'),{code:24000002});return [values];},addSync(value){values=new Map(value);},removeSync(){values=null;}};
  const runtime=nativeClient({kits:{'@kit.AssetStoreKit':{asset}}});
  const {AssetSessionVault}=runtime.loadSource('network/AssetSessionVault');const storage=new AssetSessionVault();
  assert.equal(storage.read(),null);storage.write({origin:'https://chat.example',token:'a'.repeat(43)});
  assert.equal(values.get(asset.Tag.SYNC_TYPE),asset.SyncType.NEVER);assert.equal(values.get(asset.Tag.ACCESSIBILITY),asset.Accessibility.DEVICE_FIRST_UNLOCKED);
  assert.equal(storage.read().token,'a'.repeat(43));storage.clear();assert.equal(storage.read(),null);
});

test('native notification adapter hides content, cancels pending publishes on logout/read, and stops after backgrounding',async()=>{
  const published=[],cancelled=[],agents=[];let active=true,gate=null,release;
  const manager={isNotificationEnabled:async()=>true,requestEnableNotification:async()=>{},ContentType:{NOTIFICATION_CONTENT_BASIC_TEXT:0},
    publish:async n=>published.push(n),cancel:async(...args)=>cancelled.push(args),cancelAll:async()=>{}};
  const wantAgent={OperationType:{START_ABILITY:0},WantAgentFlags:{UPDATE_PRESENT_FLAG:1,CONSTANT_FLAG:2},getWantAgent:async info=>{agents.push(info);if(gate)await gate;return {};}};
  const runtime=nativeClient({kits:{'@kit.NotificationKit':{notificationManager:manager},'@kit.AbilityKit':{wantAgent}}});
  const {FriendNotifications}=runtime.loadSource('network/FriendNotifications');
  const notifier=new FriendNotifications({abilityInfo:{bundleName:'com.chating.local'}},()=>active);
  const notice={conversationId:'friend-1',userId:'me',messageId:'message-1'};
  await notifier.publish(notice);assert.equal(published.length,1);assert.equal(published[0].content.normal.text,'你收到了一条好友消息');
  assert.equal(agents[0].wants[0].parameters.noticeUserId,'me');notifier.cancelConversation('friend-1');assert.equal(cancelled.length,1);
  gate=new Promise(r=>{release=r;});const pending=notifier.publish(notice);await until(()=>agents.length===2);notifier.clear();release();await pending;
  assert.equal(published.length,1);
  gate=new Promise(r=>{release=r;});const background=notifier.publish(notice);await until(()=>agents.length===3);active=false;release();await background;
  assert.equal(published.length,1);
});
