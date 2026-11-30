import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { createApp } from '../../server/app.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 200; i++) { if (check()) return; await delay(20); } assert.fail('Condition timed out'); }
async function fixture(t) {
  const app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1');
  const runtime = nativeClient(); const { chat, social } = runtime;
  t.after(async () => { runtime.faults.release?.(); social.dispose(); chat.dispose(); await delay(30); await app.close(); });
  await chat.initialize(); await chat.saveServer('http://127.0.0.1:' + port);
  await chat.authenticate('mobile_' + port, 'password123', '移动测试', true);
  await until(() => chat.connected); social.initialize();
  return { app, ...runtime };
}


async function durableConversation(chat) {
  const peer=await chat.socialRequest('/auth/register',JSON.stringify({username:'fixture_'+crypto.randomUUID().slice(0,12),password:'password123'}));
  const request=await chat.socialRequest('/friends/requests',JSON.stringify({userId:peer.user.id}));
  const response=await fetch(chat.baseURL+'/api/friends/requests/'+request.id+'/accept',{method:'POST',headers:{Authorization:'Bearer '+peer.token,'Content-Type':'application/json'},body:'{}'});assert.equal(response.status,200);
  return chat.socialRequest('/conversations/friend',JSON.stringify({userId:peer.user.id}));
}
async function friendPair(a,b) {
  const request=await a.socialRequest('/friends/requests',JSON.stringify({userId:b.user.id}));
  await b.socialRequest('/friends/requests/'+request.id+'/accept','{}');await a.openFriend(b.user.id);await b.openFriend(a.user.id);
}
test('native live handwriting shares committed text and author style while local reading override stays local',{timeout:15000},async t=>{
  const first=await fixture(t),a=first.chat,second=nativeClient(),b=second.chat;try {
  await b.initialize();await b.saveServer(a.api.baseURL);await b.authenticate('writing_native_peer','password123','另一位',true);await until(()=>b.connected);
  await friendPair(a,b);await until(()=>a.bothPresent&&b.bothPresent);await Promise.all([a.loadChatPreferences(),b.loadChatPreferences()]);
  await a.setWritingAppearance('book','blue','original');await until(()=>b.peerLiveStyle?.font==='book');assert.equal(b.peerLiveStyle.ink,'blue');
  const typing=(async()=>{for(let i=1;i<=20;i++){a.changeText('字'.repeat(i));await delay(20);}})();await until(()=>b.peerText.length>0&&b.peerText.length<20);await typing;await until(()=>b.peerText==='字'.repeat(20));assert.equal(b.peerWriting,true);
  a.changeText('wo xiang ni',true);await delay(150);assert.equal(b.peerText,'字'.repeat(20));a.changeText('我想你',false);await until(()=>b.peerText==='我想你');
  await b.setWritingAppearance('hand','purple','clear');assert.equal(b.chatPreferences.readerFont,'clear');assert.equal(a.chatPreferences.readerFont,'original');assert.equal(b.peerLiveStyle.font,'book');
  await a.send();await until(()=>b.latestPeer?.text==='我想你');assert.equal(b.peerWriting,false);assert.equal(a.ownWriting,false);assert.equal(a.outgoingPreview,null);
  a.changeText('下一句');await until(()=>b.peerText==='下一句');a.leaveConversation();await until(()=>!b.bothPresent);assert.equal(b.peerWriting,false);
  } finally {second.social.dispose();b.dispose();await delay(30);}
});

test('native confirmed sticker unlocks the next placement before a delayed HTTP response and preserves the draft', async t => {
  const {chat,faults}=await fixture(t);const room=await durableConversation(chat);await chat.openConversation(room);
  chat.changeText('投递表情不改写这句草稿');
  faults.holdMethod='POST';faults.holdPath=`/api/conversations/${room.id}/messages`;
  const first=chat.placeSticker('jelly-hug',{x:.4,y:.4,target:'recipient',trail:[{x:.2,y:.9},{x:.7,y:.2}]});
  await until(()=>faults.held&&chat.latestOwn?.stickerId==='jelly-hug');
  assert.equal(chat.placingSticker,false);assert.equal(chat.sending,false);assert.equal(chat.placedSends.size,0);
  await chat.placeSticker('jelly-thanks',{x:.6,y:.3,target:'sender'});
  assert.equal(chat.latestOwn.stickerId,'jelly-thanks');assert.equal(chat.ownText,'投递表情不改写这句草稿');
  const serial=chat.revealSerial;faults.release();await first;
  assert.equal(chat.latestOwn.stickerId,'jelly-thanks');assert.equal(chat.revealSerial,serial);assert.equal(chat.placingSticker,false);
  assert.equal((await chat.socialRequest(`/conversations/${room.id}/messages`)).messages.length,2);
});

test('native profile back immediately cancels pending navigation; a late response cannot reopen it', async t => {
  const { chat, social, faults } = await fixture(t);
  const pages = []; chat.onPageChange = page => pages.push(page);
  faults.holdMethod = 'GET'; faults.holdPath = '/api/social/profiles/' + chat.user.id;
  const opening = social.openProfile(chat.user.id); await until(() => faults.held);
  assert.equal(social.isOwnProfile(), true);
  assert.equal(chat.page, 'social'); assert.equal(social.loading, true);
  social.cancelView(); chat.navigate('home');
  faults.release(); await opening;
  assert.equal(chat.page, 'home'); assert.equal(social.loading, false); assert.equal(social.profile, null);
  assert.deepEqual(pages, ['social', 'home']);
});

test('native conversation list actions preserve hidden history and permanently cut deleted local history', async t => {
  const { chat } = await fixture(t);
  const room = await durableConversation(chat); await chat.openConversation(room);
  chat.changeText('手机侧记录'); await chat.send(); chat.leaveConversation();
  await chat.conversationAction(room.id, 'unread');
  assert.equal(chat.conversations.find(c => c.id === room.id).unreadCount, 1);
  await chat.conversationAction(room.id, 'read');
  assert.equal(chat.conversations.find(c => c.id === room.id).unreadCount, 0);
  await chat.refresh();
  assert.equal(chat.conversations.find(c => c.id === room.id).unreadCount, 0);
  await chat.conversationAction(room.id, 'hide'); assert.equal(chat.conversations.some(c => c.id === room.id), false);
  await chat.openConversation(room); assert.equal(chat.latestOwn?.text, '手机侧记录'); chat.leaveConversation();
  await chat.conversationAction(room.id, 'delete'); assert.equal(chat.conversations.some(c => c.id === room.id), false);
  await chat.openConversation(room); assert.equal(chat.latestOwn, null); assert.equal(chat.ownText, '');
  await chat.showHistory(); assert.equal(chat.messages.length, 0); chat.returnLive();
  chat.changeText('新的开始'); await chat.send(); chat.leaveConversation(); await chat.refresh();
  assert.equal(chat.conversations.find(c => c.id === room.id).lastMessage.text, '新的开始');
  const emptyRoom = await durableConversation(chat); await chat.openConversation(emptyRoom);
  chat.changeText('尚未正式发送的草稿'); chat.leaveConversation();
  await chat.conversationAction(emptyRoom.id, 'delete'); await chat.openConversation(emptyRoom);
  assert.equal(chat.ownText,''); assert.equal(chat.latestOwn,null);
});

test('native snapshot clears a deletion missed while its event stream was disconnected', async t => {
  const { chat } = await fixture(t);
  const room = await durableConversation(chat); await chat.openConversation(room);
  chat.changeText('离线前的旧记录'); await chat.send();
  chat.api.stop();
  await chat.socialRequest(`/conversations/${room.id}/list-action`, JSON.stringify({action:'delete',clientKey:'other-device-delete'}));
  await chat.refresh();
  assert.equal(chat.page,'home'); assert.equal(chat.current,null); assert.equal(chat.lastMessages.has(room.id),false);
  assert.equal(chat.conversations.some(c=>c.id===room.id),false);
});

test('native chat swipe navigation preserves a draft and closes panels before leaving',async t=>{
  const {chat}=await fixture(t);const room=await durableConversation(chat);await chat.openConversation(room);
  chat.changeText('滑动后草稿仍然在');await chat.swipeConversation('left');assert.equal(chat.page,'history');
  await chat.swipeConversation('right');assert.equal(chat.page,'live');assert.equal(chat.ownText,'滑动后草稿仍然在');
  let closed=false;chat.onChatBack=()=>{closed=true;return true;};await chat.swipeConversation('left');assert.equal(closed,true);assert.equal(chat.page,'live');
  chat.onChatBack=()=>false;chat.composing=true;await chat.swipeConversation('left');assert.equal(chat.page,'live');
  chat.composing=false;await chat.swipeConversation('right');assert.equal(chat.page,'home');await chat.openConversation(room);assert.equal(chat.ownText,'滑动后草稿仍然在');
});

test('native local back is independent of a pending save and restores the previous profile route', async t => {
  const { chat, social } = await fixture(t);
  await social.openProfile(chat.user.id);
  social.push('edit-profile'); social.push('crop'); social.busy = true;
  assert.equal(social.back(), true); assert.equal(social.route, 'edit-profile');
  assert.equal(social.back(), true); assert.equal(social.route, 'profile');
  assert.equal(social.back(), false); assert.equal(chat.page, 'social');
});

test('native a late save updates owned data without navigating back into an abandoned editor', async t => {
  const { chat, social, models, faults } = await fixture(t);
  await social.openProfile(chat.user.id); social.push('edit-profile');
  const patch = new models.ProfileMutation(); patch.nickname = chat.user.nickname; patch.avatar = chat.user.avatar; patch.bio = 'saved once';
  faults.holdMethod = 'POST'; faults.holdPath = '/api/social/profile';
  const saving = social.saveProfile(patch, true); await until(() => faults.held);
  social.cancelView(); chat.navigate('home'); faults.release(); await saving;
  assert.equal(chat.page, 'home'); assert.equal(social.ownProfile.bio, 'saved once');
});

test('native returning from a profile-started chat restores the profile, including search origin', async t => {
  const { chat, social, app } = await fixture(t);
  const peer = app.db.prepare('SELECT id FROM users WHERE id=?').get(chat.user.id);
  await social.openProfile(peer.id);
  const room = await durableConversation(chat);
  await chat.openConversation(room); assert.equal(chat.page, 'live');
  chat.leaveConversation(); assert.equal(chat.page, 'social'); assert.equal(social.route, 'profile');
  await social.runSearch('saved'); assert.equal(social.route, 'search'); assert.equal(chat.page, 'social');
  await chat.openConversation(room); await chat.showHistory(); chat.returnLive();
  assert.equal(chat.page, 'live'); chat.leaveConversation(); assert.equal(chat.page, 'social'); assert.equal(social.route, 'search');
});

test('native slow actions do not discard a later user operation and errors from abandoned pages stay local', async t => {
  const { chat } = await fixture(t); let release; let second = false;
  const first = chat.action(async () => { await new Promise(resolve => { release = resolve; }); throw new Error('obsolete'); });
  await chat.action(async () => { second = true; }); assert.equal(second, true);
  chat.cancelNavigation(); release(); await first; assert.equal(chat.error, ''); assert.equal(chat.busy, false);
});

test('native account replacement rejects delayed profile results and clears navigation state', async t => {
  const { chat, social, faults } = await fixture(t);
  faults.holdMethod = 'GET'; faults.holdPath = '/api/social/profiles/' + chat.user.id;
  const opening = social.openProfile(chat.user.id); await until(() => faults.held);
  await chat.logout(); faults.release(); await opening;
  assert.equal(chat.user, null); assert.equal(chat.page, 'home'); assert.equal(social.profile, null); assert.equal(social.loading, false);
});

test('native a profile opened from search returns to the same results without a network dependency', async t => {
  const { chat, social }=await fixture(t);
  await social.runSearch('移动');const results=social.search;
  await social.openProfile(chat.user.id);social.busy=true;
  assert.equal(social.back(),true);assert.equal(social.route,'search');assert.equal(social.searchQuery,'移动');assert.equal(social.search,results);
});

test('native lazy history additions report consistent counts and keep stable message IDs', () => {
  const runtime=nativeClient(),{MessageData}=runtime.loadSource('model/ListData');const source=new MessageData();
  const a={id:'a'},b={id:'b'};source.update([a,b]);const events=[];
  source.registerDataChangeListener({onDataReloaded(){events.push('reload');},onDataAdd(index){events.push([index,source.totalCount()]);},onDataChange(index){events.push(['change',index]);}});
  source.update([{id:'older'},a,b,{id:'newer'}]);
  assert.deepEqual(events,[[0,3],[3,4]]);assert.equal(source.getData(1),a);assert.equal(source.getData(2),b);
});

test('native history search locates a formal sticker without losing the current draft',async t=>{
 const {chat}=await fixture(t),room=await durableConversation(chat);await chat.openConversation(room);
 const message=await chat.socialRequest(`/conversations/${room.id}/messages`,JSON.stringify({stickerId:'doodle-hug',text:'搜索保留的记录',clientMessageId:'history-search-formal'}));
 chat.changeText('尚未发送的中文草稿');await chat.swipeConversation('left');assert.equal(chat.page,'history');
 await chat.searchConversation('搜索保留');assert.equal(chat.chatSearch.length,1);assert.equal(chat.chatSearch[0].id,message.id);
 await chat.locateChatMessage(message.id,'搜索保留');assert.equal(chat.historyTargetId,message.id);assert.equal(chat.messages.find(m=>m.id===message.id).stickerId,'doodle-hug');
 await chat.swipeConversation('right');assert.equal(chat.page,'live');assert.equal(chat.ownText,'尚未发送的中文草稿');
});

test('native a reaction refresh keeps previously loaded history pages and pagination boundaries',async t=>{
  const {chat}=await fixture(t);const room=await durableConversation(chat);await chat.openConversation(room);
  for(let index=0;index<125;index++)await chat.socialRequest('/conversations/'+room.id+'/messages',JSON.stringify({text:'history '+index,clientMessageId:'window-'+index}));
  await chat.showHistory();await chat.loadHistory(true);assert.equal(chat.messages.length,120);
  const first=chat.messages[0].id,before=chat.hasMore;
  await chat.socialRequest('/conversations/'+room.id+'/messages/'+first+'/reaction',JSON.stringify({emoji:'jelly-hug'}));
  await until(()=>chat.messages[0].reactions?.some(reaction=>reaction.emoji==='jelly-hug'));
  assert.equal(chat.messages.length,120);assert.equal(chat.messages[0].id,first);assert.equal(chat.hasMore,before);
});
