import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, verify, constants } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { createHuaweiPush } from '../server/huawei-push.mjs';

async function fixture(t, options = {}) {
  const sent = [], sender = { async send(notice) { sent.push(notice); return { ok: true }; } };
  const app = await createApp({ dbPath: ':memory:', env: {}, pushSender: sender, pushDelayMs: 3600_000, ...options });
  const { port } = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  async function api(path, token, body, expected = 200) {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = await response.json(); assert.equal(response.status, expected, JSON.stringify(json)); return expected < 400 ? json.data : json.error;
  }
  const a = await api('/auth/register', null, { username: 'push_alice', password: 'password123', nickname: '甲' }, 201);
  const b = await api('/auth/register', null, { username: 'push_bob', password: 'password123', nickname: '乙' }, 201);
  const request = await api('/friends/requests', a.token, { userId: b.user.id });
  await api(`/friends/requests/${request.id}/accept`, b.token, {});
  const conversation = await api('/conversations/friend', a.token, { userId: b.user.id });
  const register = (account = b, deviceId = 'device-000000000001', token = 'push-token-000000000001') => api('/push/device', account.token, { deviceId, token, enabled: true });
  const send = (clientMessageId = 'push-message-1') => api(`/conversations/${conversation.id}/messages`, a.token, { text: '保密消息正文', clientMessageId }, 201);
  const count = table => app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  async function flush() { app.db.prepare('UPDATE push_outbox SET next_at=0').run(); await app.push.flush(); }
  return { app, sent, api, a, b, conversation, register, send, count, flush };
}

test('formal friend messages queue atomically, survive no SSE connection, and never push message text', async t => {
  const f = await fixture(t); await f.register(); const profile = await f.api('/push/status', f.b.token);
  assert.match(profile.profileId, /^[a-f0-9]{64}$/); assert.notEqual(profile.profileId, f.b.user.id);
  const message = await f.send(); assert.equal(f.count('push_outbox'), 1);
  await f.api(`/conversations/${f.conversation.id}/messages`, f.a.token, { text: '保密消息正文', clientMessageId: 'push-message-1' });
  assert.equal(f.count('push_outbox'), 1); await f.flush();
  assert.equal(f.sent.length, 1); assert.equal(f.sent[0].messageId, message.id); assert.equal(f.sent[0].userId, f.b.user.id);
  assert.equal(f.sent[0].profileId, profile.profileId); assert.doesNotMatch(JSON.stringify(f.sent), /保密消息正文|password/); assert.equal(f.count('push_outbox'), 0);
});

test('notification registration requires authentication, opt-in, valid token, and online status', async t => {
  const f = await fixture(t); await f.api('/push/status', null, undefined, 401);
  await f.api('/push/device', f.b.token, { deviceId: 'short', token: 'valid-token-0000000000', enabled: true }, 400);
  await f.api('/push/device', f.b.token, { deviceId: 'device-000000000001', token: 'bad token', enabled: true }, 400);
  await f.api('/social/profile', f.b.token, { presenceMode: 'dnd' });
  await f.api('/push/device', f.b.token, { deviceId: 'device-000000000001', token: 'valid-token-0000000000', enabled: true }, 409);
  assert.equal(f.count('push_devices'), 0);
});

test('logout, disable, expiry, changed account and changed token discard pending old-account pushes', async t => {
  const f = await fixture(t); await f.register(); await f.send();
  await f.api('/push/device', f.a.token, { deviceId: 'device-000000000001', enabled: false }); assert.equal(f.count('push_devices'), 1);
  await f.api('/push/device', f.b.token, { deviceId: 'device-000000000001', enabled: false }); assert.equal(f.count('push_outbox'), 0);
  await f.register(); await f.send('two');
  await f.register(f.a); assert.equal(f.count('push_outbox'), 0); assert.equal(f.count('push_devices'), 1);
  await f.register(); await f.send('three'); await f.register(f.b, undefined, 'new-push-token-000000001'); assert.equal(f.count('push_outbox'), 0);
  await f.send('four'); await f.api('/auth/logout', f.b.token, {}); assert.equal(f.count('push_devices'), 0); assert.equal(f.count('push_outbox'), 0);
  await f.flush(); assert.equal(f.sent.length, 0);
});

test('dispatch rechecks read/cleared state, friendship, status and expired sessions', async t => {
  const f = await fixture(t); await f.register(); const message = await f.send();
  await f.api(`/social/conversations/${f.conversation.id}/read`, f.b.token, { messageId: message.id });
  await f.flush(); assert.equal(f.sent.length, 0);
  await f.send('two'); await f.api('/social/profile', f.b.token, { presenceMode: 'invisible' }); await f.flush(); assert.equal(f.sent.length, 0);
  await f.api('/social/profile', f.b.token, { presenceMode: 'online' }); await f.send('three');
  await f.api(`/conversations/${f.conversation.id}/list-action`, f.b.token, { action: 'delete', clientKey: 'push-clear-one' }); await f.flush(); assert.equal(f.sent.length, 0);
  await f.send('after-clear');
  f.app.db.prepare('DELETE FROM friendships').run(); await f.flush(); assert.equal(f.sent.length, 0);
  f.app.db.prepare('INSERT INTO friendships VALUES(?,?,?)').run([f.a.user.id, f.b.user.id].sort().join(':'), ...[f.a.user.id, f.b.user.id].sort());
  await f.send('four'); f.app.db.prepare('UPDATE sessions SET expires_at=0 WHERE user_id=?').run(f.b.user.id); await f.flush(); assert.equal(f.sent.length, 0);
});

test('temporary rooms, self messages and disabled registrations never create cloud jobs', async t => {
  const f = await fixture(t); await f.register(f.a); await f.send(); assert.equal(f.count('push_outbox'), 0);
  const room = await f.api('/rooms', f.a.token, { privacyVersion: 1, alias: '甲' }, 201);
  await f.api('/rooms/join', f.b.token, { privacyVersion: 1, inviteCode: room.inviteCode, alias: '乙' });
  const detail = await f.api('/conversations/' + room.id, f.a.token);
  await f.api(`/conversations/${room.id}/admission`, f.a.token, { requestId: detail.conversation.requests[0].id, accepted: true });
  await f.register(f.b); await f.api(`/conversations/${room.id}/messages`, f.a.token, { text: '房间内容', clientMessageId: 'room-msg' }, 201);
  assert.equal(f.count('push_outbox'), 0);
});

test('transient failures persist retry work and invalid tokens are retired', async t => {
  let result = { ok: false, retry: true, code: 'PUSH_NETWORK' }, attempts = 0;
  const f = await fixture(t, { pushSender: { async send() { attempts++; return result; } } }); await f.register(); await f.send(); await f.flush();
  assert.equal(attempts, 1); assert.equal(f.count('push_outbox'), 1); assert.equal(f.app.db.prepare('SELECT attempts FROM push_outbox').get().attempts, 1);
  result = { ok: false, invalidToken: true }; await f.flush(); assert.equal(f.count('push_outbox'), 0); assert.equal(f.count('push_devices'), 0);
});

test('pending jobs survive a service restart and are sent from the persisted queue', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'typair-push-db-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'push.sqlite'), f = await fixture(t, { dbPath });
  await f.register(); await f.send(); await f.app.close();
  const sent = [], next = await createApp({ dbPath, env: {}, pushSender: { async send(notice) { sent.push(notice); return { ok: true }; } } });
  try { next.db.prepare('UPDATE push_outbox SET next_at=0').run(); await next.push.flush(); assert.equal(sent.length, 1); assert.equal(sent[0].userId, f.b.user.id); }
  finally { await next.close(); }
});

test('unconfigured server reports truthfully and never accepts a pretend registration', async t => {
  const f = await fixture(t, { pushSender: null });
  assert.equal((await f.api('/push/status', f.b.token)).configured, false);
  await f.api('/push/device', f.b.token, { deviceId: 'device-000000000001', token: 'valid-token-0000000000', enabled: true }, 503);
  await f.send(); assert.equal(f.count('push_outbox'), 0);
});

test('Huawei V3 sender signs PS256 JWT, hides text, scopes profile and classifies failures', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'typair-push-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const path = join(dir, 'service-account.json');
  await writeFile(path, JSON.stringify({ key_id: 'test-key', sub_account: 'test-service', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  const requests = []; let code = '80000000', status = 200;
  const sender = createHuaweiPush({ HUAWEI_PUSH_PROJECT_ID: '123456789', HUAWEI_PUSH_SERVICE_ACCOUNT_FILE: path }, async (url, init) => { requests.push({ url, init }); return { ok: status === 200, status, json: async () => ({ code }) }; });
  const notice = { token: 'test-token', profileId: 'profile', messageId: 'message-1', conversationId: 'friend-1', userId: 'user-1', notifyId: 42 };
  assert.equal((await sender.send(notice)).ok, true);
  const { url, init } = requests[0]; assert.match(url, /\/v3\/123456789\/messages:send$/); assert.equal(init.headers['push-type'], '0');
  const [header, payload, signature] = init.headers.Authorization.slice(7).split('.');
  assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'PS256');
  const claims = JSON.parse(Buffer.from(payload, 'base64url')); assert.equal(claims.iss, 'test-service'); assert.equal(claims.exp - claims.iat, 3600);
  assert.equal(verify('sha256', Buffer.from(header + '.' + payload), { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(signature, 'base64url')), true);
  const body = JSON.parse(init.body), alert = body.payload.notification;
  assert.equal(typeof body.payload, 'object');
  assert.equal(alert.body, '你收到了一条好友消息'); assert.equal(alert.foregroundShow, false); assert.equal(alert.profileId, 'profile'); assert.equal(alert.clickAction.data.noticeUserId, 'user-1');
  code = '80300007'; assert.equal((await sender.send(notice)).invalidToken, true);
  code = '80200005'; assert.equal((await sender.send(notice)).retry, true);
  status = 503; code = 'unavailable'; assert.equal((await sender.send(notice)).retry, true);
  assert.equal(createHuaweiPush({}), null); assert.throws(() => createHuaweiPush({ HUAWEI_PUSH_PROJECT_ID: '12345' }), /CONFIG/);
});
