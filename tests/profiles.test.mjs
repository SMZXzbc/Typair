import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/app.mjs';
import sharp from 'sharp';

const pixel = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 117, g: 104, b: 220, alpha: 1 } } }).png().toBuffer();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fixture(t, options = {}) {
  const app = await createApp({ dbPath: ':memory:', ...options });
  const address = await app.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${address.port}`;
  const streams = [];
  t.after(async () => { streams.forEach(s => s.abort()); await app.close(); });
  async function api(path, token, body, status = 200) {
    const response = await fetch(base + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const result = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`);
    return status >= 400 ? result.error : result.data;
  }
  const register = username => api('/auth/register', null, { username, password: 'password123', nickname: username }, 201);
  async function friend(a, b) { const r = await api('/friends/requests', a.token, { userId: b.user.id }); await api(`/friends/requests/${r.id}/accept`, b.token, {}); return api('/conversations/friend', a.token, { userId: b.user.id }); }
  async function upload(a, bytes = pixel, expected = 201) { const r = await fetch(base + '/api/social/media?purpose=avatar', { method: 'POST', headers: { Authorization: 'Bearer ' + a.token, 'Content-Type': 'image/png' }, body: bytes }); const value = await r.json(); assert.equal(r.status, expected, JSON.stringify(value)); return value.data ?? value.error; }
  async function image(a, id, expected = 200) { const r = await fetch(base + '/api/social/media/' + id, { headers: { Authorization: 'Bearer ' + a.token } }); assert.equal(r.status, expected); return r; }
  async function stream(a, clientId) {
    const controller = new AbortController(); streams.push(controller);
    const response = await fetch(base + '/api/events?clientId=' + clientId, { headers: { Authorization: 'Bearer ' + a.token }, signal: controller.signal });
    assert.equal(response.status, 200);
    const events = [], decoder = new TextDecoder(); let buffer = '';
    const task = (async () => { try { for await (const chunk of response.body) { buffer += decoder.decode(chunk, { stream: true }); let end; while ((end = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, end); buffer = buffer.slice(end + 2); const data = block.split('\n').find(l => l.startsWith('data: ')); if (data) events.push(JSON.parse(data.slice(6))); } } } catch (e) { if (e.name !== 'AbortError') throw e; } })();
    return { events, controller, task, async wait(type, predicate = () => true) { for (let i = 0; i < 100; i++) { const event = events.find(e => e.type === type && predicate(e.data)); if (event) return event.data; await sleep(10); } assert.fail('Missing SSE ' + type); } };
  }
  return { app, base, api, register, friend, upload, image, stream };
}

test('profile tags combine display switches with audience scopes and never expose full birthdays', async t => {
  const f = await fixture(t), owner = await f.register('profile-owner'), friend = await f.register('profile-friend'), stranger = await f.register('profile-stranger');
  await f.friend(owner, friend);
  const birthday = '2004-02-29';
  const own = await f.api('/social/profile', owner.token, { birthday, gender: '女', school: '示例大学', region: '北京', occupation: '学生', interests: ['音乐','散步'], display: { gender:false, age:true, school:true, region:true, occupation:false, interests:false }, visibility: { gender:'public', age:'public', school:'friends', region:'self', occupation:'public', interests:'public' } });
  assert.equal(own.birthday, birthday); assert.equal(own.gender, '女'); assert.deepEqual(own.interests, ['音乐','散步']);
  const peer = await f.api(`/social/profiles/${owner.user.id}`, friend.token);
  assert.equal(peer.birthday, ''); assert.equal(peer.age, own.age); assert.equal(peer.gender, ''); assert.equal(peer.school, '示例大学'); assert.equal(peer.region, ''); assert.equal(peer.occupation, ''); assert.deepEqual(peer.interests, []);
  const other = await f.api(`/social/profiles/${owner.user.id}`, stranger.token);
  assert.equal(other.birthday, ''); assert.equal(other.school, ''); assert.equal(other.age, own.age);
  await f.api('/social/profile', owner.token, { display: { age:false, school:false } });
  const hidden = await f.api(`/social/profiles/${owner.user.id}`, friend.token);
  assert.equal(hidden.age, null); assert.equal(hidden.school, '');
  await f.api('/social/profile', owner.token, { display: { school:true } });
  assert.equal((await f.api(`/social/profiles/${owner.user.id}`, friend.token)).school, '示例大学');
});

test('account presence projects the same online/dnd/invisible status into contacts, conversations and profile without leaking the mode', async t => {
  const f=await fixture(t),owner=await f.register('presence_owner'),friend=await f.register('presence_friend'),stranger=await f.register('presence_stranger');
  const conversation=await f.friend(owner,friend),stream=await f.stream(owner,'presence-owner');await stream.wait('connected');
  const peer=async()=>{const b=await f.api('/bootstrap',friend.token);return {contact:b.friends.find(u=>u.id===owner.user.id),conversation:b.conversations.find(c=>c.id===conversation.id)};};
  for(const mode of ['online','dnd','invisible','online']){
    const own=await f.api('/social/profile',owner.token,{presenceMode:mode});assert.equal(own.user.presenceMode,mode);
    const shown=mode==='invisible'?null:mode,rows=await peer(),profile=await f.api('/social/profiles/'+owner.user.id,friend.token);
    assert.equal(rows.contact.presence,shown);assert.equal(rows.conversation.peer.presence,shown);assert.equal(profile.user.presence,shown);
    assert.equal(rows.conversation.peerOnline,mode!=='invisible');assert.equal(profile.online,mode!=='invisible');
    for(const value of [rows.contact,rows.conversation.peer,profile.user,profile])assert.equal(Object.hasOwn(value,'presenceMode'),false);
    const other=await f.api('/social/profiles/'+owner.user.id,stranger.token);assert.equal(other.online,null);assert.equal(other.user.presence,null);
  }
  await f.api('/social/profile',owner.token,{presenceMode:'invisible'});
  await f.api('/conversations/'+conversation.id+'/messages',owner.token,{text:'隐身仍能发送',clientMessageId:crypto.randomUUID()},201);
  assert.equal((await f.api('/conversations/'+conversation.id+'/messages',friend.token)).messages.at(-1).text,'隐身仍能发送');
  assert.ok(stream.events.some(e=>e.type==='profile.changed'&&e.data.presenceChanged));
  assert.ok(stream.events.filter(e=>e.type==='profile.changed').every(e=>!Object.hasOwn(e.data,'presenceMode')));
});

test('status audience, disconnect and reconnect clear or restore badges, while invalid modes leave the stored state unchanged', async t=>{
  const f=await fixture(t),owner=await f.register('presence_scope'),friend=await f.register('presence_viewer');await f.friend(owner,friend);
  let stream=await f.stream(owner,'presence-scope-1');await stream.wait('connected');
  await f.api('/social/profile',owner.token,{presenceMode:'dnd',visibility:{online:'self'}});
  const read=async()=> (await f.api('/bootstrap',friend.token)).friends[0];
  assert.equal((await read()).presence,null);
  await f.api('/social/profile',owner.token,{visibility:{online:'friends'}});assert.equal((await read()).presence,'dnd');
  stream.controller.abort();await stream.task;
  for(let i=0;i<100&&(await read()).presence!==null;i++)await sleep(10);
  assert.equal((await read()).presence,null);
  stream=await f.stream(owner,'presence-scope-2');await stream.wait('connected');assert.equal((await read()).presence,'dnd');
  for(const presenceMode of ['offline','busy','',null,{},true])await f.api('/social/profile',owner.token,{presenceMode},400);
  assert.equal((await f.api('/me',owner.token)).presenceMode,'dnd');
});

test('birthday validation rejects impossible and future dates atomically, and new birthdays hide age by default', async t => {
  const f = await fixture(t), owner = await f.register('birthday-owner');
  for (const birthday of ['2001-02-29', '2024-04-31', '2100-01-01', '1800-01-01', '2020-2-01', 'x', null]) {
    await f.api('/social/profile', owner.token, { birthday, school:'must-not-save' }, 400);
  }
  assert.equal((await f.api(`/social/profiles/${owner.user.id}`, owner.token)).school, '');
  const own = await f.api('/social/profile', owner.token, { birthday:'2004-02-29' });
  assert.equal(own.display.age, false); assert.ok(Number.isInteger(own.age));
  await f.api('/social/profile', owner.token, { display: { school:'yes' } }, 400);
  await f.api('/social/profile', owner.token, { school:'x'.repeat(81) }, 400);
  const cleared = await f.api('/social/profile', owner.token, { birthday:'' });
  assert.equal(cleared.birthday, ''); assert.equal(cleared.age, null);
});

test('old profile JSON acquires new defaults without losing media, age, scopes or existing data', async t => {
  const f = await fixture(t), owner = await f.register('legacy-profile'), friend = await f.register('legacy-friend');
  await f.friend(owner, friend);
  const interests = ['音乐', '阅读', '旅行', '美食', '散步', '摄影'];
  const chatPreferences = '慢'.repeat(61);
  f.app.db.prepare('INSERT INTO social_profiles VALUES(?,?,?)').run(owner.user.id, JSON.stringify({ gender:'其他', age:22, bio:'保留旧签名', interests, chatPreferences, visibility:{ gender:'self', age:'friends', bio:'friends', interests:'friends' }, topics:[] }), new Date().toISOString());
  const own = await f.api(`/social/profiles/${owner.user.id}`, owner.token);
  assert.equal(own.user.presenceMode,'online'); assert.equal(own.age,22); assert.equal(own.school,''); assert.equal(own.birthday,''); assert.equal(own.display.age,true); assert.equal(own.visibility.school,'friends');
  await f.api('/social/profile', owner.token, { school:'新学校', display:{ school:true }, interests, chatPreferences });
  const peer = await f.api(`/social/profiles/${owner.user.id}`, friend.token);
  assert.equal(peer.gender,''); assert.equal(peer.bio,'保留旧签名'); assert.equal(peer.age,22); assert.equal(peer.school,'新学校');
  assert.deepEqual(peer.interests, interests);
  assert.equal(peer.chatPreferences, chatPreferences);
  await f.api('/social/profile', owner.token, { interests:[...interests.slice(0, 5), '新的爱好'] }, 400);
  await f.api('/social/profile', owner.token, { chatPreferences:'快'.repeat(61) }, 400);
  const updated = await f.api('/social/profile', owner.token, { interests:interests.slice(0, 5), chatPreferences:'慢'.repeat(60) });
  assert.deepEqual(updated.interests, interests.slice(0, 5));
  assert.equal(updated.chatPreferences.length, 60);
  await f.api('/social/profile', owner.token, { interests, chatPreferences }, 400);
});

test('activity APIs are retired for reads and writes; fresh databases contain only profile/read shared tables', async t => {
  const f = await fixture(t), owner = await f.register('removed-owner');
  for (const path of ['/social/feed','/social/posts','/social/posts/old','/social/invitations','/social/notifications','/social/notifications/read']) {
    await f.api(path,owner.token,undefined,410); await f.api(path,owner.token,{},410);
  }
  for (const table of ['social_posts','social_comments','social_reactions','social_votes','social_entries','social_invitations','social_notifications']) {
    assert.equal(f.app.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table),undefined);
  }
  const response=await fetch(f.base+'/api/social/media?purpose=post',{method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'image/png'},body:pixel});
  assert.equal(response.status,400);
});

test('profile images retain per-reader access and historical activity attachments are inaccessible', async t => {
  const f=await fixture(t),owner=await f.register('image-owner'),peer=await f.register('image-peer');
  const media=await f.upload(owner);await f.api('/social/profile',owner.token,{coverMediaId:media.id,visibility:{cover:'self'}});
  await f.image(owner,media.id);await f.image(peer,media.id,404);
  await f.api('/social/profile',owner.token,{visibility:{cover:'public'}});await f.image(peer,media.id);
  f.app.db.prepare('UPDATE social_media SET purpose=? WHERE id=?').run('post',media.id);
  await f.image(owner,media.id,404);await f.image(peer,media.id,404);
});

test('profile topics still populate chat drafts and references are rechecked after privacy changes', async t => {
  const f=await fixture(t),owner=await f.register('topic-owner'),peer=await f.register('topic-peer');const conversation=await f.friend(owner,peer);
  const profile=await f.api('/social/profile',owner.token,{topics:[{text:'最近在读什么？'}]});
  const sent=await f.api('/conversations/'+conversation.id+'/messages',peer.token,{text:'想问问这本书',clientId:'topic-test',draftRevision:1,clientMessageId:'topic-message',reference:{type:'topic',id:profile.topics[0].id}},201);
  assert.equal(sent.reference.available,true);
  await f.api('/social/profile',owner.token,{visibility:{topics:'self'}});
  const history=await f.api('/conversations/'+conversation.id+'/messages',peer.token);assert.equal(history.messages[0].reference.available,false);assert.equal(history.messages[0].reference.text,'');
  await f.api('/conversations/'+conversation.id+'/messages',peer.token,{text:'旧动态引用',clientId:'topic-test',draftRevision:2,clientMessageId:'old-source',reference:{type:'post',id:'legacy'}},400);
});

test('cached image derivatives recheck profile privacy and produce bounded dimensions',async t=>{
  const f=await fixture(t),owner=await f.register('variant-owner'),viewer=await f.register('variant-viewer');
  const bytes=await sharp({create:{width:1200,height:800,channels:3,background:'#7568dc'}}).png().toBuffer();const media=await f.upload(owner,bytes);
  await f.api('/social/profile',owner.token,{coverMediaId:media.id,visibility:{cover:'public'}});
  const get=()=>fetch(f.base+'/api/social/media/'+media.id+'?edge=128',{headers:{Authorization:'Bearer '+viewer.token}});
  const visible=await get();assert.equal(visible.status,200);assert.equal(visible.headers.get('cache-control'),'private, no-store');const info=await sharp(Buffer.from(await visible.arrayBuffer())).metadata();assert.equal(info.width,128);assert.ok(info.height<=128);
  await f.api('/social/profile',owner.token,{visibility:{cover:'self'}});assert.equal((await get()).status,404);
  const invalid=await fetch(f.base+'/api/social/media/'+media.id+'?edge=9999',{headers:{Authorization:'Bearer '+owner.token}});assert.equal(invalid.status,400);
});

test('expired profile status is redacted on read without activity polling or database writes',async t=>{
  const f=await fixture(t),owner=await f.register('status-owner');
  await f.api('/social/profile',owner.token,{status:{text:'expired',availability:'busy',expiresAt:'2020-01-01T00:00:00Z'}});
  const profile=await f.api('/social/profiles/'+owner.user.id,owner.token);assert.equal(profile.status.text,'');
  assert.equal(JSON.parse(f.app.db.prepare('SELECT data FROM social_profiles WHERE user_id=?').get(owner.user.id).data).status.text,'expired');
});

test('history metadata refresh is bounded, preserves IDs and enforces conversation membership',async t=>{
  const f=await fixture(t),a=await f.register('window-a'),b=await f.register('window-b'),outsider=await f.register('window-outsider');const c=await f.friend(a,b);
  const message=await f.api('/conversations/'+c.id+'/messages',a.token,{text:'stable history',clientMessageId:'history-refresh'},201);
  const rows=await f.api('/conversations/'+c.id+'/messages/refresh',b.token,{ids:[message.id,'missing']});assert.equal(rows.length,1);assert.equal(rows[0].id,message.id);
  await f.api('/conversations/'+c.id+'/messages/refresh',outsider.token,{ids:[message.id]},404);
  await f.api('/conversations/'+c.id+'/messages/refresh',a.token,{ids:Array(201).fill(message.id)},400);
});

test('upgrading an existing database preserves retired rows and never runs the old expiry writer', async t => {
  const folder=await mkdtemp(join(tmpdir(),'typair-retired-'));const dbPath=join(folder,'chat.sqlite');let app=await createApp({dbPath});
  t.after(async()=>{await app.close();await rm(folder,{recursive:true,force:true});});
  app.db.exec('CREATE TABLE social_posts(id TEXT PRIMARY KEY,status TEXT,text TEXT); INSERT INTO social_posts VALUES(\'legacy\',\'active\',\'archived source\');');
  await app.close();app=await createApp({dbPath,presenceTtlMs:40});await sleep(120);
  assert.deepEqual({...app.db.prepare('SELECT * FROM social_posts').get()},{id:'legacy',status:'active',text:'archived source'});
});

