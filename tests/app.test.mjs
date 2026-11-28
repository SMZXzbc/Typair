import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/app.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fixture(t, options = {}) {
  const app = await createApp({ dbPath: ':memory:', ...options });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  const streams = [];
  t.after(async () => { streams.forEach(s => s.close()); await app.close(); });
  async function api(path, { token, method = 'GET', body, status = 200 } = {}) {
    const response = await fetch(base + '/api' + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const result = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
    return status >= 400 ? result.error : result.data;
  }
  async function register(username) { return api('/auth/register', { method: 'POST', body: { username, password: 'password123', nickname: username + '同学' }, status: 201 }); }
  async function stream(account, clientId) {
    const controller = new AbortController();
    const response = await fetch(base + '/api/events?clientId=' + clientId, { headers: { Authorization: 'Bearer ' + account.token }, signal: controller.signal });
    assert.equal(response.status, 200);
    const events = [];
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '';
    const reading = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
            const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n');
            if (data) events.push(JSON.parse(data));
          }
        }
      } catch (error) { if (error.name !== 'AbortError') throw error; }
    })();
    const s = { events, close: () => controller.abort(), reading,
      async wait(type, predicate = () => true, after = 0) {
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) { const found = events.slice(after).find(e => e.type === type && predicate(e.data)); if (found) return found.data; await sleep(5); }
        assert.fail(`Expected SSE ${type}; received ${JSON.stringify(events)}`);
      }
    };
    streams.push(s); await s.wait('connected'); return s;
  }
  async function presence(account, clientId, conversationId, view = 'live', revision = 1) {
    return api('/presence', { token: account.token, method: 'POST', body: { clientId, conversationId, view, revision } });
  }
  return { app, base, api, register, stream, presence };
}
async function friendConversation(f, a, b) {
  const request = await f.api('/friends/requests', { token: a.token, method: 'POST', body: { userId: b.user.id } });
  await f.api(`/friends/requests/${request.id}/accept`, { token: b.token, method: 'POST', body: {} });
  return f.api('/conversations/friend', { token: a.token, method: 'POST', body: { userId: b.user.id } });
}
async function newRoom(f, a, b) {
  const room = await f.api('/rooms', { token: a.token, method: 'POST', body: {privacyVersion:1}, status: 201 });
  if (b) {await f.api('/rooms/join', { token: b.token, method: 'POST', body: { privacyVersion:1,inviteCode: room.inviteCode } });const d=await f.api(`/conversations/${room.id}`,{token:a.token});await f.api(`/conversations/${room.id}/admission`,{token:a.token,method:'POST',body:{requestId:d.conversation.requests[0].id,accepted:true}});}
  return room;
}
async function send(f, account, conversationId, text, clientMessageId) {
  return f.api(`/conversations/${conversationId}/messages`, { token: account.token, method: 'POST', body: { text, clientMessageId }, status: 201 });
}

test('message context and forward pages use stable sequences, include the target and enforce membership', async t => {
  const f = await fixture(t), a = await f.register('context-alice'), b = await f.register('context-bobby'), c = await f.register('context-charlie');
  const room = await friendConversation(f, a, b), other = await friendConversation(f, a, c), messages = [];
  for (let i = 0; i < 11; i++) messages.push(await send(f, i % 2 ? a : b, room.id, `同毫秒 ${i}`, 'context-' + i));
  f.app.db.prepare('UPDATE messages SET created_at=? WHERE conversation_id=?').run('2026-10-15T16:00:00.000Z', room.id);
  assert.ok(messages.every((m, i) => Number.isSafeInteger(m.sequence) && (!i || m.sequence > messages[i - 1].sequence)));
  const path = `/conversations/${room.id}/messages`;
  const context = await f.api(`${path}?around=${messages[5].id}&limit=5`, { token: a.token });
  assert.deepEqual(context.messages.map(m => m.id), messages.slice(3, 8).map(m => m.id));
  assert.equal(context.targetMessageId, messages[5].id); assert.equal(context.hasMore, true); assert.equal(context.hasNewer, true);
  for (const index of [0, 10]) {
    const edge = await f.api(`${path}?around=${messages[index].id}&limit=5`, { token: a.token });
    assert.deepEqual(edge.messages.map(m => m.id), messages.slice(index ? 6 : 0, index ? 11 : 5).map(m => m.id));
    assert.equal(edge.hasMore, index > 0); assert.equal(edge.hasNewer, index === 0);
  }
  const single = await f.api(`${path}?around=${messages[5].id}&limit=1`, { token: a.token });
  assert.deepEqual(single.messages.map(m => m.id), [messages[5].id]); assert.equal(single.hasMore, true); assert.equal(single.hasNewer, true);
  const all = await f.api(`${path}?around=${messages[5].id}&limit=40`, { token: a.token });
  assert.deepEqual(all.messages.map(m => m.id), messages.map(m => m.id)); assert.equal(all.hasMore, false); assert.equal(all.hasNewer, false);
  const newer = await f.api(`${path}?after=${messages[7].id}&limit=2`, { token: a.token });
  assert.deepEqual(newer.messages.map(m => m.id), messages.slice(8, 10).map(m => m.id)); assert.equal(newer.hasNewer, true);
  const last = await f.api(`${path}?after=${newer.messages.at(-1).id}&limit=2`, { token: a.token });
  assert.deepEqual(last.messages.map(m => m.id), [messages[10].id]); assert.equal(last.hasNewer, false);
  const foreign = await send(f, a, other.id, '其他会话消息', 'other-message');
  for (const key of ['around', 'after', 'before']) {
    assert.equal((await f.api(`${path}?${key}=${foreign.id}`, { token: a.token, status: 400 })).code, 'CURSOR_INVALID');
    await f.api(`${path}?${key}=${messages[0].id}`, { token: c.token, status: 404 });
  }
  for (const query of [`around=${messages[0].id}&before=${messages[1].id}`, 'around=missing', `around=${messages[0].id}&limit=0`]) await f.api(`${path}?${query}`, { token: a.token, status: 400 });
  const stream = await f.stream(a, 'context-sequence');
  const sent = await send(f, b, room.id, '事件携带稳定序号', 'context-event');
  assert.equal((await stream.wait('message.created', data => data.message.id === sent.id)).message.sequence, sent.sequence);
});

test('auth, password hashing, session isolation, validation and persistent profile', async t => {
  const f = await fixture(t);
  assert.equal((await f.api('/health')).name, 'chat-ing');
  await f.api('/me', { status: 401 });
  await f.api('/auth/register', { method: 'POST', body: { username: 'ab', password: 'tiny' }, status: 400 });
  const a = await f.register('alice');
  assert.equal(a.user.username, 'alice');
  assert.equal('password_hash' in a.user, false);
  const stored = f.app.db.prepare('SELECT * FROM users WHERE id=?').get(a.user.id);
  assert.notEqual(stored.password_hash, 'password123');
  assert.equal(stored.password_hash.length, 128);
  await f.api('/auth/register', { method: 'POST', body: { username: 'ALICE', password: 'password123' }, status: 409 });
  await f.api('/auth/login', { method: 'POST', body: { username: 'alice', password: 'incorrect' }, status: 401 });
  const login = await f.api('/auth/login', { method: 'POST', body: { username: 'ALICE', password: 'password123' } });
  assert.notEqual(login.token, a.token);
  const edited = await f.api('/me', { token: a.token, method: 'PATCH', body: { nickname: '阿梨', avatar: '🌙', animations: false } });
  assert.equal(edited.nickname, '阿梨'); assert.equal(edited.animations, false);
  assert.equal((await f.api('/me', { token: login.token })).avatar, '🌙');
  const nativeEdit = await f.api('/me', { token: a.token, method: 'POST', body: { nickname: '原生客户端改名' } });
  assert.equal(nativeEdit.nickname, '原生客户端改名');
  await f.api('/me', { token: a.token, method: 'PATCH', body: { animations: 'no' }, status: 400 });
  await f.api('/auth/logout', { token: a.token, method: 'POST' });
  await f.api('/me', { token: a.token, status: 401 });
  await f.api('/me', { token: login.token });
});

test('friend requests require recipient consent, reject/retry works and friendship opens one shared conversation', async t => {
  const f = await fixture(t), a = await f.register('alice'), b = await f.register('bobby'), c = await f.register('charlie');
  assert.deepEqual(await f.api('/users?query=', { token: a.token }), []);
  await f.api('/me', { token: c.token, method: 'PATCH', body: { nickname: 'bobby' } });
  await f.register('bobby2');
  for (const search of ['b', 'bob', 'bobb_', 'alice']) {
    assert.deepEqual(await f.api('/users?query=' + encodeURIComponent(search), { token: a.token }), []);
  }
  const exact = await f.api('/users?query=%20BOBBY%20', { token: a.token });
  assert.deepEqual(exact.map(user => user.id), [b.user.id]);
  await f.api('/conversations/friend', { token: a.token, method: 'POST', body: { userId: b.user.id }, status: 403 });
  const request = await f.api('/friends/requests', { token: a.token, method: 'POST', body: { userId: b.user.id } });
  await f.api(`/friends/requests/${request.id}/accept`, { token: c.token, method: 'POST', body: {}, status: 404 });
  await f.api(`/friends/requests/${request.id}/accept`, { token: a.token, method: 'POST', body: {}, status: 404 });
  assert.equal((await f.api('/bootstrap', { token: b.token })).requests.incoming.length, 1);
  await f.api(`/friends/requests/${request.id}/reject`, { token: b.token, method: 'POST', body: {} });
  const conversation = await friendConversation(f, a, b);
  const same = await f.api('/conversations/friend', { token: b.token, method: 'POST', body: { userId: a.user.id } });
  assert.equal(same.id, conversation.id);
  const bootstrap = await f.api('/bootstrap', { token: a.token });
  assert.equal(bootstrap.friends[0].id, b.user.id); assert.equal(bootstrap.conversations.length, 1);
  await f.api(`/conversations/${conversation.id}`, { token: c.token, status: 404 });
  await f.api(`/conversations/${conversation.id}/end`, { token: a.token, method: 'POST', body: {}, status: 400 });
});

test('room admission is confirmed, two-person only, and ending revokes all history', async t => {
  const f=await fixture(t),a=await f.register('alice'),b=await f.register('bobby'),c=await f.register('charlie'),room=await newRoom(f,a,b);
  assert.match(room.inviteCode,/^\d{6}$/);
  await f.api('/rooms/join',{token:c.token,method:'POST',body:{privacyVersion:1,inviteCode:room.inviteCode},status:404});
  await send(f,a,room.id,'临时见面','room-first');await f.api(`/conversations/${room.id}/messages`,{token:c.token,status:404});
  await f.api(`/conversations/${room.id}/end`,{token:b.token,method:'POST',body:{}});
  await f.api(`/conversations/${room.id}/messages`,{token:a.token,status:410});await f.api(`/conversations/${room.id}/messages`,{token:a.token,method:'POST',body:{text:'继续',clientMessageId:'after-end'},status:410});
  assert.equal((await f.api('/bootstrap',{token:a.token})).conversations.length,0);assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM messages').get().n,0);
});

test('message idempotency, blank/length checks, cursor pagination and immutable formal history', async t => {
  const f = await fixture(t), a = await f.register('alice'), b = await f.register('bobby'), room = await newRoom(f, a, b);
  await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: ' \n', clientMessageId: 'blank' }, status: 400 });
  await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: '长'.repeat(4001), clientMessageId: 'too-long' }, status: 400 });
  const first = await send(f, a, room.id, '第一句', 'first');
  const retry = await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: '第一句', clientMessageId: 'first' } });
  assert.equal(retry.id, first.id);
  await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: '偷偷修改', clientMessageId: 'first' }, status: 409 });
  await send(f, b, room.id, '第二句', 'second'); await send(f, a, room.id, '第三句', 'third');
  const lastPage = await f.api(`/conversations/${room.id}/messages?limit=2`, { token: a.token });
  assert.deepEqual(lastPage.messages.map(m => m.text), ['第二句', '第三句']); assert.equal(lastPage.hasMore, true);
  const previous = await f.api(`/conversations/${room.id}/messages?limit=2&before=${lastPage.messages[0].id}`, { token: a.token });
  assert.deepEqual(previous.messages.map(m => m.text), ['第一句']); assert.equal(previous.hasMore, false);
  const details = await f.api(`/conversations/${room.id}`, { token: a.token });
  assert.deepEqual(details.lastMessages.map(m => m.text), ['第二句', '第三句']);
  const other = await newRoom(f, a, b);
  await f.api(`/conversations/${other.id}/messages?before=${first.id}`, { token: a.token, status: 400 });
});

test('real SSE synchronizes editing only while both are on the live page, with stale revisions rejected', async t => {
  const f = await fixture(t), a = await f.register('alice'), b = await f.register('bobby'), room = await newRoom(f, a, b);
  const sa = await f.stream(a, 'a-phone'), sb = await f.stream(b, 'b-phone');
  await f.api(`/conversations/${room.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a-phone', text: '没有进入页面', revision: 1 }, status: 409 });
  assert.equal((await f.presence(a, 'a-phone', room.id)).bothPresent, false);
  assert.equal((await f.presence(b, 'b-phone', room.id)).bothPresent, true);
  const draft = (account, clientId, text, revision) => f.api(`/conversations/${room.id}/draft`, { token: account.token, method: 'POST', body: { clientId, text, revision } });
  await draft(a, 'a-phone', '你好', 2);
  await sb.wait('draft.changed', d => d.text === '你好');
  await draft(b, 'b-phone', '我也在', 1);
  await sa.wait('draft.changed', d => d.text === '我也在');
  await draft(a, 'a-phone', '你', 3); await sb.wait('draft.changed', d => d.text === '你');
  await draft(a, 'a-phone', '', 4); await sb.wait('draft.changed', d => d.text === '');
  const stale = await draft(a, 'a-phone', '旧版本', 2); assert.equal(stale.accepted, false); assert.equal(stale.revision, 4);
  const historyMark = sb.events.length;
  await f.presence(b, 'b-phone', room.id, 'history', 2);
  await sa.wait('presence.changed', d => d.conversationId === room.id && !d.bothPresent);
  await draft(a, 'a-phone', '暂不展示的草稿', 5);
  await sleep(40);
  assert.equal(sb.events.slice(historyMark).filter(e => e.type === 'draft.changed').length, 0);
  assert.equal((await f.api('/bootstrap', { token: b.token })).conversations[0].lastMessage, null);
  assert.equal((await f.api(`/conversations/${room.id}/messages`, { token: b.token })).messages.length, 0);
  const returnMark = sb.events.length;
  await f.presence(b, 'b-phone', room.id, 'live', 3);
  await sb.wait('draft.changed', d => d.text === '暂不展示的草稿', returnMark);
  const message = await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: '正式说完了', clientMessageId: 'send-1', clientId: 'a-phone', draftRevision: 6 }, status: 201 });
  await sb.wait('message.created', d => d.message.id === message.id);
  await f.api(`/conversations/${room.id}/messages`, { token: a.token, method: 'POST', body: { text: '正式说完了', clientMessageId: 'send-1' } });
  const delayed = await draft(a, 'a-phone', '发送前迟到的草稿', 6); assert.equal(delayed.accepted, false);
  await draft(a, 'a-phone', '下一句', 7);
  await sb.wait('draft.changed', d => d.text === '下一句');
  await sleep(40);
  assert.equal(sb.events.filter(e => e.type === 'message.created' && e.data.message.id === message.id).length, 1);
  assert.equal((await f.api(`/conversations/${room.id}/messages`, { token: a.token })).messages[0].text, '正式说完了');
  const tables = f.app.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  assert.equal(tables.some(n => /draft/i.test(n)), false);
});

test('a message request that began before room end cannot commit after end while its body was still streaming', async t => {
  const f = await fixture(t), a = await f.register('alice'), b = await f.register('bobby'), room = await newRoom(f, a, b);
  let slow;
  const received = new Promise((resolveResponse, reject) => {
    slow = httpRequest(`${f.base}/api/conversations/${room.id}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + a.token, 'Content-Type': 'application/json' } }, response => {
      let body = '';
      response.setEncoding('utf8'); response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolveResponse({ status: response.statusCode, body: JSON.parse(body) }));
    });
    slow.on('error', reject); slow.write('{"text":"迟到的消息",');
  });
  t.after(() => slow.destroy());
  await sleep(40);
  await f.api(`/conversations/${room.id}/end`, { token: b.token, method: 'POST', body: {} });
  slow.end('"clientMessageId":"slow-submit"}');
  const result = await received;
  assert.equal(result.status, 410); assert.equal(result.body.error.code, 'ROOM_ENDED');
  await f.api(`/conversations/${room.id}/messages`, { token: a.token,status:410 });
});

test('presence revision, reconnect, logout and switching conversations do not leak drafts', async t => {
  const f = await fixture(t), a = await f.register('alice'), b = await f.register('bobby'), c = await f.register('charlie');
  const ab = await newRoom(f, a, b), ac = await newRoom(f, a, c);
  const sa = await f.stream(a, 'a'), sb = await f.stream(b, 'b'), sc = await f.stream(c, 'c');
  await f.presence(a, 'a', ab.id, 'live', 10); await f.presence(b, 'b', ab.id, 'live', 10); await f.presence(c, 'c', ac.id, 'live', 10);
  await f.api(`/conversations/${ab.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a', text: 'AB 私密', revision: 10 } });
  await sb.wait('draft.changed', d => d.text === 'AB 私密');
  assert.equal(sc.events.some(e => e.type === 'draft.changed'), false);
  await f.presence(a, 'a', ac.id, 'live', 11);
  await f.presence(a, 'a', ab.id, 'live', 9); // stale switch must not revert actual view
  await f.api(`/conversations/${ab.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a', text: '延迟请求', revision: 11 }, status: 409 });
  await sb.wait('draft.cleared', d => d.conversationId === ab.id && d.userId === a.user.id);
  await f.api(`/conversations/${ac.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a', text: 'AC 内容', revision: 1 } });
  await sc.wait('draft.changed', d => d.text === 'AC 内容');
  const disconnectMark = sc.events.length;
  sa.close(); await sa.reading;
  await sc.wait('presence.changed', d => d.conversationId === ac.id && !d.peerPresent, disconnectMark);
  await f.stream(a, 'a');
  await f.presence(a, 'a', ab.id, 'live', 12);
  const stale = await f.api(`/conversations/${ab.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a', text: '重连前的旧草稿', revision: 9 } });
  assert.equal(stale.accepted, false);
  const mark = sb.events.length;
  await f.api('/auth/logout', { token: a.token, method: 'POST' });
  await sb.wait('room.ended', d => d.conversationId === ab.id, mark);
});

test('foreground presence lease expires even if the SSE socket stays connected', async t => {
  const f = await fixture(t, { presenceTtlMs: 120 });
  const a = await f.register('alice'), b = await f.register('bobby'), room = await newRoom(f, a, b);
  const sa = await f.stream(a, 'a'), sb = await f.stream(b, 'b');
  await f.presence(a, 'a', room.id); await f.presence(b, 'b', room.id);
  const mark = sb.events.length;
  await sleep(250);
  await sb.wait('presence.changed', d => d.conversationId === room.id && !d.bothPresent, mark);
  await f.api(`/conversations/${room.id}/draft`, { token: a.token, method: 'POST', body: { clientId: 'a', text: '过期', revision: 1 }, status: 409 });
  assert.equal((await f.presence(a, 'a', room.id, 'live', 2)).bothPresent, false);
  assert.ok(sa.events.length > 0);
});

test('service restart preserves accounts, friendship, room lifecycle and formal messages', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'chat-ing-test-'));
  t.after(async () => {
    const absolute = resolve(directory), boundary = resolve(tmpdir()) + sep;
    assert.ok(absolute.startsWith(boundary) && absolute.includes('chat-ing-test-'));
    await rm(absolute, { recursive: true, force: true });
  });
  const dbPath = join(directory, 'persist.sqlite');
  const first = await fixture(t, { dbPath });
  const a = await first.register('alice'), b = await first.register('bobby');
  await friendConversation(first, a, b);
  const room = await newRoom(first, a, b);
  await send(first, a, room.id, '重启后仍在', 'persistent');
  await first.api(`/conversations/${room.id}/end`, { token: a.token, method: 'POST', body: {} });
  await first.app.close();
  const second = await fixture(t, { dbPath });
  const login = await second.api('/auth/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
  const state = await second.api('/bootstrap', { token: login.token });
  assert.equal(state.friends.length, 1); assert.equal(state.conversations.length, 1);
  assert.equal(state.conversations.some(c => c.id === room.id), false);
  await second.api(`/conversations/${room.id}/messages`, { token: login.token,status:410 });
  await second.app.close();
});
