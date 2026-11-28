import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.mjs';
import { migrateChat } from '../server/chat-schema.mjs';
import { isEmoji, sanitizeVoice } from '../server/chat-features.mjs';
import sharp from 'sharp';
import { STICKERS, LEGACY_STICKER_LABELS } from '../web/chat-catalog.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function wav(length = 3200) {
  const bytes = Buffer.alloc(44 + length); bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(length, 40); return bytes;
}
async function fixture(t, options = {}) {
  const app = await createApp({ dbPath: ':memory:', ...options }), address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`, streams = [];
  t.after(async () => { for (const controller of streams) controller.abort(); await app.close(); });
  async function api(path, token, body, status = 200, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(base + '/api' + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const value = await response.json(); assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(value)}`); return value.data ?? value.error;
  }
  async function register(username) { return api('/auth/register', '', { username, password: 'password123' }, 201); }
  const a = await register('chat-alpha'), b = await register('chat-bravo'), c = await register('chat-charlie');
  let room;if(options.privateRoom){room=await api('/rooms',a.token,{privacyVersion:1,},201);await api('/rooms/join',b.token,{privacyVersion:1,inviteCode:room.inviteCode});const detail=await api('/conversations/'+room.id,a.token);await api('/conversations/'+room.id+'/admission',a.token,{requestId:detail.conversation.requests[0].id,accepted:true});}else{const request=await api('/friends/requests',a.token,{userId:b.user.id});await api('/friends/requests/'+request.id+'/accept',b.token,{});room=await api('/conversations/friend',a.token,{userId:b.user.id});}
  const path = `/conversations/${room.id}`;
  async function send(account, payload, status = 201) { return api(path + '/messages', account.token, { text: '', clientMessageId: 'message-' + crypto.randomUUID(), ...payload }, status); }
  async function upload(account, bytes, kind = 'voice', status = 201, conversationId = room.id) {
    const response = await fetch(base + `/api/conversations/${conversationId}/media?kind=${kind}`, { method: 'POST', headers: { authorization: 'Bearer ' + account.token, 'content-type': kind === 'image' ? 'image/png' : 'audio/wav' }, body: bytes });
    const value = await response.json(); assert.equal(response.status, status, JSON.stringify(value)); return value.data ?? value.error;
  }
  async function stream(account, clientId) {
    const controller = new AbortController(); streams.push(controller);
    const response = await fetch(base + '/api/events?clientId=' + clientId, { headers: { authorization: 'Bearer ' + account.token }, signal: controller.signal });
    const events = [], reader = response.body.getReader(); let buffer = '';
    (async () => { try { while (true) { const { value, done } = await reader.read(); if (done) break; buffer += new TextDecoder().decode(value); let end; while ((end = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, end); buffer = buffer.slice(end + 2); const line = block.split('\n').find(value => value.startsWith('data: ')); if (line) events.push(JSON.parse(line.slice(6))); } } } catch {} })();
    async function wait(type, predicate = () => true, after = 0) { for (let i = 0; i < 200; i++) { const event = events.slice(after).find(event => event.type === type && predicate(event.data)); if (event) return event.data; await sleep(5); } assert.fail('Missing ' + type); }
    await wait('connected'); return { events, wait };
  }
  const presence = (account, clientId, shareDraft, revision = 1, view = 'live') => api('/presence', account.token, { clientId, shareDraft, revision, view, conversationId: room.id });
  return { app, base, api, a, b, c, room, path, send, upload, stream, presence };
}

test('cursor-only and marked drafts share one revision, stale packets and private drafts cannot leak, only sent marks persist', async t=>{
  const f=await fixture(t),{a,b,path,api,app}=f,sa=await f.stream(a,'marked-a'),sb=await f.stream(b,'marked-b');
  await f.presence(a,'marked-a',true);await f.presence(b,'marked-b',true);await sa.wait('presence.changed',d=>d.bothPresent);
  const text='我想见你👩🏽‍💻',textMarks=[{start:1,end:3,kind:'circle'},{start:0,end:3,kind:'highlight',color:'yellow'}],selection={start:2,end:2,direction:'forward',focused:true};
  await api(path+'/draft',a.token,{clientId:'marked-a',text,textMarks,selection,revision:1});
  const live=await sb.wait('draft.changed',d=>d.revision===1);assert.deepEqual(live.selection,selection);assert.equal(live.textMarks.length,2);
  await api(path+'/draft',a.token,{clientId:'marked-a',text,textMarks,selection:{...selection,start:0,end:1,direction:'backward'},revision:2});await sb.wait('draft.changed',d=>d.revision===2&&d.selection.direction==='backward');
  assert.equal((await api(path+'/draft',a.token,{clientId:'marked-a',text,selection,revision:1})).accepted,false);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM messages').get().n,0);
  for(const marks of [[{start:4,end:5,kind:'circle'}],[{start:0,end:1,kind:'highlight',color:'red'}]])await api(path+'/draft',a.token,{clientId:'marked-a',text,textMarks:marks,selection,revision:3},400);
  await f.presence(a,'marked-a',false,2);await sb.wait('draft.cleared',d=>d.userId===a.user.id);await api(path+'/draft',a.token,{clientId:'marked-a',text,textMarks,selection,revision:3},409);
  const payload={text,textMarks,clientMessageId:'marked-final'},sent=await f.send(a,payload);assert.equal(sent.textMarks.length,2);assert.equal(sent.selection,undefined);
  assert.deepEqual((await api(path+'/messages',b.token)).messages.find(m=>m.id===sent.id).textMarks,sent.textMarks);
  assert.equal((await f.send(a,payload,200)).id,sent.id);await f.send(a,{...payload,textMarks:[]},409);
  await f.send(a,{text:'旧版本纯文字'});assert.deepEqual((await api(path+'/messages',b.token)).messages.at(-1).textMarks,[]);
});

test('chat v3 migration backs up a populated WAL database and remains additive and idempotent', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'typair-chat-v3-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'legacy.sqlite'), db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE conversations(id TEXT PRIMARY KEY); CREATE TABLE messages(id TEXT PRIMARY KEY,text TEXT NOT NULL); INSERT INTO users VALUES('one'); INSERT INTO messages VALUES('old','保留消息');");
  await migrateChat(db, file); await migrateChat(db, file);
  assert.equal(db.prepare("SELECT text FROM messages WHERE id='old'").get().text, '保留消息');
  assert.equal(db.prepare("SELECT content_json FROM messages WHERE id='old'").get().content_json, '');
  assert.equal(db.prepare("SELECT value FROM chat_meta WHERE key='schema'").get().value, '3');
  const backups = await readdir(join(folder, 'backups')); assert.equal(backups.length, 1);
  const old = new DatabaseSync(join(folder, 'backups', backups[0])); assert.equal(old.prepare('SELECT text FROM messages').get().text, '保留消息'); assert.equal(old.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'content_json'), false); old.close(); db.close();
});

test('Unicode reactions use complete graphemes and canonical voice rejects malformed or incompatible audio', () => {
  for (const value of ['👍🏽', '👨‍👩‍👧‍👦', '🇨🇳', '1️⃣', '❤️']) assert.equal(isEmoji(value), true, value);
  for (const value of ['ok', '👍👍', '', 'a', '\n😊', '🏽']) assert.equal(isEmoji(value), false, value);
  assert.equal(sanitizeVoice(wav()).durationMs, 100); assert.equal(sanitizeVoice(wav(1_920_000)).durationMs, 60000);
  for (const bytes of [wav(1_920_002), wav(3), Buffer.alloc(44), (() => { const b = wav(); b.writeUInt32LE(44100, 24); return b; })()]) assert.throws(() => sanitizeVoice(bytes));
  const original = wav(), chunk = Buffer.from('LIST\x04\x00\x00\x00abcd', 'binary'), withMetadata = Buffer.concat([original, chunk]); withMetadata.writeUInt32LE(withMetadata.length - 8, 4);
  assert.deepEqual(sanitizeVoice(withMetadata).bytes, original);
});

test('all 48 originals send and react; retired choices cannot be newly sent and stored history survives', async t => {
  const f = await fixture(t), { a, b, app, path, api } = f;
  for (const entry of STICKERS) {
    const sent = await f.send(a, { stickerId: entry.id }); assert.equal(sent.stickerId, entry.id);
    const result = await api(`${path}/messages/${sent.id}/reaction`, b.token, { emoji: entry.id }); assert.equal(result.reactions[0].emoji, entry.id);
  }
  for (const id of Object.keys(LEGACY_STICKER_LABELS)) await f.send(a, { stickerId: id }, 400);
  const old = 'legacy-message';
  app.db.prepare('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at,content_json) VALUES(?,?,?,?,?,?,?)').run(old, f.room.id, a.user.id, 'legacy-key', '', new Date().toISOString(), JSON.stringify({ kind: 'sticker', stickerId: 'hug', mediaIds: [], replyToMessageId: null }));
  app.db.prepare('INSERT INTO chat_reactions VALUES(?,?,?)').run(old, b.user.id, '💜');
  app.db.prepare('INSERT INTO chat_preferences VALUES(?,?)').run(a.user.id, JSON.stringify({ favoriteEmoji: ['💜'], recentEmoji: ['😂'], favoriteStickers: ['hug', 'jelly-hug'], recentStickers: ['doodle-hug'], stickerPack: 'doodle' }));
  app.db.prepare('INSERT INTO chat_expressions VALUES(?,?,?,?,?,?,?,?)').run('legacy-box', f.room.id, a.user.id, 'emoji', '💜', '旧表情', 'legacy-box-key', new Date().toISOString());
  const history = (await api(`${path}/messages?limit=100`, b.token)).messages.find(m => m.id === old);
  assert.equal(history.stickerId, 'hug'); assert.match(history.summary, /抱抱/); assert.equal(history.reactions[0].emoji, '💜');
  assert.equal((await api(`${path}/search?q=${encodeURIComponent('抱抱')}`, b.token)).messages.some(m => m.id === old), true);
  const prefs = await api('/chat/preferences', a.token); assert.deepEqual(prefs.favoriteStickers, ['jelly-hug']); assert.deepEqual(prefs.favoriteEmoji, []); assert.deepEqual(prefs.recentEmoji, []); assert.equal(prefs.stickerPack, 'doodle');
  assert.deepEqual((await api(path + '/expressions', a.token)).expressions, []);
  await api(path + '/expressions', a.token, { kind: 'emoji', value: '💜', clientKey: 'reject-old' }, 400);
  await api(`${path}/messages/${old}/reaction`, a.token, { emoji: '💜' }, 400);
  await api(`${path}/messages/${old}/reaction`, b.token, { emoji: '' });
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE id=?').get(old).n, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM chat_expressions WHERE id=?').get('legacy-box').n, 1, 'retirement must not delete stored user data');
  await api('/chat/preferences', a.token, { favoriteStickers: STICKERS.map(s => s.id), recentStickers: STICKERS.map(s => s.id), stickerPack: 'jelly' }, 200, 'PATCH');
  await api('/chat/preferences', a.token, { stickerPack: 'flat' }, 400, 'PATCH');
});

test('placed stickers persist normalized positions exactly once without clearing either live draft', async t => {
  const f=await fixture(t),{a,b,api,path}=f;
  const sa=await f.stream(a,'placed-a'),sb=await f.stream(b,'placed-b');
  await f.presence(a,'placed-a',true);await f.presence(b,'placed-b',true);
  await api(path+'/draft',a.token,{clientId:'placed-a',text:'甲正在写的内容',revision:1});await sb.wait('draft.changed',v=>v.text==='甲正在写的内容');
  await api(path+'/draft',b.token,{clientId:'placed-b',text:'乙还没发的内容',revision:1});await sa.wait('draft.changed',v=>v.text==='乙还没发的内容');
  const before=sb.events.length;
  const payload={stickerId:'jelly-hug',placement:{x:.234567,y:.8},clientMessageId:'one-drop',clientId:'placed-a',draftRevision:999};
  const sent=await f.send(a,payload);assert.deepEqual(sent.placement,{x:.2346,y:.8});
  assert.equal((await f.send(a,payload,200)).id,sent.id);await f.send(a,{...payload,placement:{x:.8,y:.3}},409);
  const incoming=await sb.wait('message.created',v=>v.message.id===sent.id,before);assert.deepEqual(incoming.message.placement,sent.placement);
  assert.equal(sb.events.slice(before).some(e=>e.type==='draft.cleared'),false);
  assert.equal((await api(path+'/draft',a.token,{clientId:'placed-a',text:'甲继续写，未发送',revision:2})).accepted,true,'placed send fenced the unrelated editor draft');
  await sb.wait('draft.changed',v=>v.text==='甲继续写，未发送');
  for(const placement of [{x:-.1,y:.5},{x:1.1,y:.5},{x:'0.5',y:.5},{x:null,y:.5},{x:.5},[]])await f.send(a,{stickerId:'jelly-hug',placement},400);
  await f.send(a,{placement:{x:.5,y:.5}},400);
  await f.send(a,{text:'不应一起发送的草稿',stickerId:'jelly-hug',placement:{x:.5,y:.5}},400);
  assert.equal((await api(path+'/messages',b.token)).messages.length,1);assert.deepEqual((await api(path+'/messages',b.token)).messages[0].placement,sent.placement);
});

test('placed trajectories preserve target and curve, validate bounds, and cannot mutate an acknowledged send',async t=>{
 const f=await fixture(t),{a,b,api,path}=f,placement={x:.3,y:.7,target:'sender',trail:[{x:.2,y:.9},{x:.8,y:.2},{x:.3,y:.6}]};
 const payload={stickerId:'jelly-hug',placement,clientMessageId:'curved-flight'};const sent=await f.send(a,payload);
 assert.deepEqual(sent.placement,placement);assert.equal((await f.send(a,payload,200)).id,sent.id);
 await f.send(a,{...payload,placement:{...placement,target:'recipient'}},409);
 assert.deepEqual((await api(path+'/messages',b.token)).messages[0].placement,placement);
 for(const invalid of [{...placement,target:'other'},{...placement,trail:[{x:.1,y:NaN},{x:.5,y:.2}]},{...placement,trail:Array(65).fill({x:.1,y:.2})},{...placement,trail:[{x:-1,y:.5},{x:.5,y:.5}]}])await f.send(a,{stickerId:'jelly-hug',placement:invalid},400);
});

test('rich formal messages preserve idempotency, scoped replies, reactions and formal-only search', async t => {
  const f = await fixture(t), { a, b, c, api, path } = f;
  const text = await f.send(a, { text: '一句正式消息', clientMessageId: 'old-text' }); assert.equal(text.kind, 'text'); assert.deepEqual(text.media, []);
  const sticker = await f.send(b, { stickerId: 'jelly-hug', replyToMessageId: text.id, clientMessageId: 'sticker-1' }); assert.equal(sticker.kind, 'sticker'); assert.equal(sticker.summary, '[贴纸：抱抱]'); assert.equal(sticker.replyTo.text, text.text);
  assert.equal((await f.send(b, { stickerId: 'jelly-hug', replyToMessageId: text.id, clientMessageId: 'sticker-1' }, 200)).id, sticker.id);
  await f.send(b, { stickerId: 'doodle-kiss', replyToMessageId: text.id, clientMessageId: 'sticker-1' }, 409);
  await f.send(a, { stickerId: 'fake' }, 400); await f.send(a, {}, 400);
  const other = await api('/rooms', a.token, {privacyVersion:1,}, 201), foreign = await api(`/conversations/${other.id}/messages`, a.token, { text: '其他会话', clientMessageId: 'other-message' }, 201);
  await f.send(a, { text: '引用', replyToMessageId: foreign.id }, 400);
  await api(path + '/messages/' + text.id + '/reaction', c.token, { emoji: '👍' }, 404);
  let reaction = await api(path + '/messages/' + text.id + '/reaction', b.token, { emoji: 'jelly-ok' }); assert.deepEqual(reaction.reactions, [{ emoji: 'jelly-ok', userIds: [b.user.id] }]);
  reaction = await api(path + '/messages/' + text.id + '/reaction', b.token, { emoji: 'doodle-kiss' }); assert.equal(reaction.reactions.length, 1); assert.equal(reaction.reactions[0].emoji, 'doodle-kiss');
  reaction = await api(path + '/messages/' + text.id + '/reaction', b.token, { emoji: '' }); assert.deepEqual(reaction.reactions, []);
  await api(path + '/messages/' + text.id + '/reaction', a.token, { emoji: '👎👎' }, 400);
  assert.deepEqual((await api(path + '/search?q=' + encodeURIComponent('抱抱'), a.token)).messages.map(message => message.id), [sticker.id]);
  await api(path + '/search?q=正式', c.token, undefined, 404);
  const stream = await f.stream(a, 'formal-event'); await f.send(b, { text: '事件', stickerId: 'jelly-received' }); assert.equal((await stream.wait('message.created')).message.kind, 'sticker');
  const insert = f.app.db.prepare('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at) VALUES(?,?,?,?,?,?)');
  for (let i = 0; i < 70; i++) insert.run(`bounded-${i}`, f.room.id, a.user.id, `bounded-${i}`, `海量正式记录 ${i}`, new Date().toISOString());
  const bounded = (await api(path + '/search?q=' + encodeURIComponent('海量'), a.token)).messages; assert.equal(bounded.length, 50); assert.equal(bounded[0].id, 'bounded-69'); assert.equal(bounded.at(-1).id, 'bounded-20');
  assert.deepEqual((await api(path + '/search?q=%25', a.token)).messages, []);
});

test('private draft gating clears peer text immediately and live feedback is ephemeral and throttled', async t => {
  const f = await fixture(t), { a, b, api, path, app } = f;
  const sa = await f.stream(a, 'private-a'), sb = await f.stream(b, 'private-b');
  await f.presence(a, 'private-a', true); assert.equal((await f.presence(b, 'private-b', true)).bothPresent, true);
  await api(path + '/draft', a.token, { clientId: 'private-a', text: '这句仅实时', revision: 1 }); await sb.wait('draft.changed', value => value.text === '这句仅实时');
  const before = sb.events.length; await f.presence(a, 'private-a', false, 2); await sb.wait('draft.cleared', value => value.userId === a.user.id, before); await sb.wait('presence.changed', value => value.peerSharing === false, before);
  assert.equal((await api(path + '/draft', a.token, { clientId: 'private-a', text: '绝密起草', revision: 2 }, 409)).code, 'PRIVATE_DRAFT');
  // A delayed older presence update cannot re-enable draft sharing.
  await f.presence(a, 'private-a', true, 1); await api(path + '/draft', a.token, { clientId: 'private-a', text: '仍然私密', revision: 3 }, 409);
  await api(path + '/live-reaction', a.token, { clientId: 'private-a', emoji: 'jelly-hug' });
  const received = await sb.wait('chat.live-reaction', value => value.emoji === 'jelly-hug'), echoed = await sa.wait('chat.live-reaction', value => value.emoji === 'jelly-hug');
  assert.ok(received.eventId); assert.equal(received.eventId, echoed.eventId); assert.equal(received.userId, a.user.id);
  await api(path + '/live-reaction', a.token, { clientId: 'private-a', emoji: 'jelly-missyou' }, 429);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
  assert.deepEqual((await api(path + '/search?q=起草', b.token)).messages, []);
  await f.presence(b, 'private-b', true, 2, 'history'); await api(path + '/live-reaction', a.token, { clientId: 'private-a', emoji: 'doodle-hug' }, 409);
  await f.presence(a, 'private-a', true, 3); await f.presence(b, 'private-b', true, 3); await api(path + '/draft', a.token, { clientId: 'private-a', text: '主动恢复共享', revision: 4 }); await sb.wait('draft.changed', value => value.text === '主动恢复共享');
  const privateStrings = [...app.db.prepare('SELECT sql FROM sqlite_master WHERE type=\'table\'').all()].map(row => row.sql); assert.equal(privateStrings.some(sql => /draft/i.test(sql)), false);
});

test('account preferences, shared expression ownership and mutually approved codewords never auto-send', async t => {
  const f = await fixture(t), { a, b, c, api, path } = f;
  await api('/chat/preferences', a.token, { layout: 'paper', favoriteEmoji: ['jelly-ok', 'jelly-ok', '🌙💜'], recentEmoji: ['doodle-kiss'], favoriteStickers: ['jelly-hug'], draft: 'must never persist' }, 200, 'PATCH');
  assert.deepEqual((await api('/chat/preferences', a.token)).favoriteEmoji, []); assert.deepEqual((await api('/chat/preferences', a.token)).favoriteStickers, ['jelly-hug']); assert.equal((await api('/chat/preferences', b.token)).layout, 'paper');
  assert.equal(JSON.stringify(f.app.db.prepare('SELECT * FROM chat_preferences').all()).includes('must never persist'), false);
  await api('/chat/preferences', a.token, { recentStickers: ['abc'] }, 400, 'PATCH');
  const expression = await api(path + '/expressions', a.token, { kind: 'sticker', value: 'jelly-hug', label: '接住你', clientKey: 'shared-one' }, 201);
  assert.equal((await api(path + '/expressions', b.token)).expressions[0].id, expression.id); await api(path + '/expressions', c.token, undefined, 404);
  await api(path + '/expressions/' + expression.id + '/delete', b.token, {}, 403);
  assert.equal((await api(path + '/expressions', a.token, { kind: 'sticker', value: 'jelly-hug', label: '接住你', clientKey: 'shared-one' })).id, expression.id);
  const codeword = await api(path + '/codewords', a.token, { phrase: '晚安', effect: 'moon', clientKey: 'codeword-one' }, 201); assert.equal(codeword.enabled, false);
  assert.equal((await f.send(a, { text: '晚安' })).effect, null);
  await api(path + '/codewords/' + codeword.id + '/accept', c.token, { accepted: true }, 404);
  assert.equal((await api(path + '/codewords/' + codeword.id + '/accept', b.token, { accepted: true })).enabled, true);
  const message = await f.send(a, { text: '晚安', clientMessageId: 'moon-message' }); assert.equal(message.effect, 'moon');
  await api(path + '/codewords/' + codeword.id + '/accept', b.token, { accepted: false });
  assert.equal((await f.send(a, { text: '晚安', clientMessageId: 'moon-message' }, 200)).effect, 'moon'); assert.equal((await f.send(a, { text: '晚安' })).effect, null);
  await api(path + '/codewords/' + codeword.id + '/delete', b.token, {}, 403); await api(path + '/codewords/' + codeword.id + '/delete', a.token, {});
  assert.equal((await api(path + '/codewords', a.token, { phrase: '晚安', effect: 'moon', clientKey: 'codeword-one' }, 409)).code, 'MUTATION_REMOVED');
  await api(path + '/expressions/' + expression.id + '/delete', a.token, {});
  assert.equal((await api(path + '/expressions', a.token, { kind: 'sticker', value: 'jelly-hug', label: '接住你', clientKey: 'shared-one' }, 409)).code, 'MUTATION_REMOVED');
  assert.deepEqual((await api(path + '/expressions', b.token)).expressions, []);
});

test('authenticated image and WAV attachments have scoped pending access, immutable binding, history and room-end guards', async t => {
  const f = await fixture(t,{privateRoom:true}), { a, b, c, api, path, base } = f;
  const media = await f.upload(a, wav()); assert.equal(media.durationMs, 100); assert.equal(media.mime, 'audio/wav');
  const fetchMedia = (account, id) => fetch(base + '/api/chat/media/' + id, { headers: account ? { authorization: 'Bearer ' + account.token } : {} });
  assert.equal((await fetchMedia(null, media.id)).status, 401); assert.equal((await fetchMedia(b, media.id)).status, 404); assert.equal((await fetchMedia(c, media.id)).status, 404);
  await f.send(b, { mediaIds: [media.id] }, 400);
  const message = await f.send(a, { text: '听一听', mediaIds: [media.id], clientMessageId: 'voice-one' }); assert.equal(message.kind, 'voice'); assert.equal(message.media[0].id, media.id);
  assert.deepEqual(Buffer.from(await (await fetchMedia(b, media.id)).arrayBuffer()), wav()); assert.equal((await fetchMedia(c, media.id)).status, 404);
  assert.equal((await f.send(a, { text: '听一听', mediaIds: [media.id], clientMessageId: 'voice-one' }, 200)).id, message.id); await f.send(a, { mediaIds: [media.id] }, 400);
  const png = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 117, g: 104, b: 220, alpha: 1 } } }).png().toBuffer();
  const image = await f.upload(a, png, 'image'); assert.equal(image.width, 1);
  await f.send(a, { mediaIds: [media.id, image.id] }, 400); await f.send(a, { mediaIds: [image.id, image.id] }, 400);
  const photo = await f.send(a, { mediaIds: [image.id] }); assert.equal(photo.kind, 'image'); assert.equal((await fetchMedia(b, image.id)).headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await api(path + '/search?q=' + encodeURIComponent('语音'), b.token)).messages.map(message => message.id), [message.id]);
  assert.deepEqual((await api(path + '/search?q=' + encodeURIComponent('图片'), b.token)).messages.map(message => message.id), [photo.id]);
  await api('/chat/media/' + image.id + '/discard', a.token, {}, 409);
  const cancelled = await f.upload(a, wav()); await api('/chat/media/' + cancelled.id + '/discard', b.token, {}, 404); await api('/chat/media/' + cancelled.id + '/discard', a.token, {}); assert.equal((await fetchMedia(a, cancelled.id)).status, 404);
  await f.upload(a, Buffer.from('not a wave'), 'voice', 400); await f.upload(a, Buffer.from('not an image'), 'image', 400);
  await api(path + '/end', b.token, {}); await f.upload(a, wav(), 'voice', 410); await api(path + '/messages/' + photo.id + '/reaction', a.token, { emoji: '👍' }, 410);
  assert.equal((await fetchMedia(b, media.id)).status, 404); await api(path+'/messages',b.token,undefined,410);
});

test('streaming attachment cannot commit after room end or session logout', async t => {
  const f = await fixture(t,{privateRoom:true}), { a, b, api, path, base } = f;
  async function pendingUpload() {
    let request; const result = new Promise((resolve, reject) => {
      request = httpRequest(base + `/api${path}/media?kind=voice`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token, 'content-type': 'audio/wav', 'content-length': wav().length } }, response => { const chunks = []; response.on('data', data => chunks.push(data)); response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks)) })); });
      request.on('error', reject); request.write(wav().subarray(0, 44));
    });
    await sleep(20); return { result, finish: () => request.end(wav().subarray(44)) };
  }
  const upload = await pendingUpload(); await api(path + '/end', b.token, {}); upload.finish(); assert.equal((await upload.result).status, 410);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM chat_media').get().n, 0);
  // Use a fresh active room to isolate the session reauthentication fence.
  const room = await api('/rooms', a.token, {privacyVersion:1,}, 201);
  const body = wav(); let request; const result = new Promise((resolve, reject) => { request = httpRequest(base + `/api/conversations/${room.id}/media?kind=voice`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token, 'content-type': 'audio/wav', 'content-length': body.length } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)); }); request.on('error', reject); request.write(body.subarray(0, 44)); });
  await sleep(20); await api('/auth/logout', a.token, {}); request.end(body.subarray(44)); assert.equal(await result, 401); assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM chat_media').get().n, 0);
});

test('restart preserves rich formal history, voice bytes, account preferences, expressions and codeword consent', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'typair-chat-restart-')); let initial, reopened;
  t.after(async () => { await initial?.close(); await reopened?.close(); await rm(folder, { recursive: true, force: true }); });
  const dbPath = join(folder, 'chat.sqlite'), f = await fixture(t, { dbPath }), { a, b, api, path } = f; initial = f.app;
  const media = await f.upload(a, wav()), sent = await f.send(a, { text: '跨重启语音', mediaIds: [media.id] });
  await api(path + '/messages/' + sent.id + '/reaction', b.token, { emoji: 'jelly-ok' });
  const reply = await f.send(b, { stickerId: 'doodle-goodnight', replyToMessageId: sent.id });
  await api('/chat/preferences', a.token, { layout: 'context', favoriteStickers: ['doodle-goodnight'] }, 200, 'PATCH');
  await api(path + '/expressions', a.token, { kind: 'sticker', value: 'doodle-goodnight', label: '我们的晚安', clientKey: 'persist-expression' }, 201);
  const word = await api(path + '/codewords', a.token, { phrase: '晚安', effect: 'moon', clientKey: 'persist-codeword' }, 201);
  await api(path + '/codewords/' + word.id + '/accept', b.token, { accepted: true });
  await f.app.close();
  const app = await createApp({ dbPath }); reopened = app; const address = await app.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${address.port}/api`;
  const get = async (path, token) => { const response = await fetch(base + path, { headers: { authorization: 'Bearer ' + token } }); assert.equal(response.status, 200); return (await response.json()).data; };
  const messages = (await get(path + '/messages', b.token)).messages; assert.equal(messages.length, 2); assert.equal(messages[0].kind, 'voice'); assert.deepEqual(messages[0].reactions, [{ emoji: 'jelly-ok', userIds: [b.user.id] }]); assert.equal(messages[1].replyTo.id, sent.id); assert.equal(messages[1].id, reply.id);
  const bytes = await fetch(base + '/chat/media/' + media.id, { headers: { authorization: 'Bearer ' + b.token } }); assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), wav());
  assert.equal((await get('/chat/preferences', a.token)).layout, 'context'); assert.equal((await get(path + '/expressions', b.token)).expressions[0].value, 'doodle-goodnight'); assert.equal((await get(path + '/codewords', a.token)).codewords[0].enabled, true);
});

test('reply quotes and conversation search never resurrect restricted social-reference source text', async t => {
  const f = await fixture(t), { a, b, api, path } = f;
  const original = await f.send(a, { text: '想和你聊聊' });
  // Seed the locator carried by an older app; retired activity bodies remain inaccessible.
  f.app.db.prepare('UPDATE messages SET reference_json=? WHERE id=?').run(JSON.stringify({type:'post',id:'retired-source'}),original.id);
  const reply = await f.send(b, { text: '可以呀', replyToMessageId: original.id }); assert.equal(reply.replyTo.text, '想和你聊聊');

  const history = (await api(path + '/messages', a.token)).messages; assert.equal(history[0].reference.available, false); assert.equal(history[0].reference.text, ''); assert.equal(history[1].replyTo.text, '想和你聊聊'); assert.equal(JSON.stringify(history).includes('SOURCE_PRIVACY_SECRET'), false);
  assert.deepEqual((await api(path + '/search?q=SOURCE_PRIVACY_SECRET', a.token)).messages, []);
  const later = await f.send(a, { text: '继续聊', replyToMessageId: original.id }); assert.equal(later.replyTo.text, '想和你聊聊'); assert.equal(JSON.stringify(later).includes('SOURCE_PRIVACY_SECRET'), false);
});
