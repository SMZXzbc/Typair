import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { createHuaweiIdentity } from '../server/huawei-identity.mjs';
import { clientId, jwks, idToken } from './huawei-fixture.mjs';

async function fixture(t, options = {}) {
  const app = await createApp({ dbPath: ':memory:', env: {}, huaweiAccount: { clientId, getKeys: async () => jwks }, ...options });
  const { port } = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  async function api(path, token, body, expected = 200) {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Typair-Client': 'harmonyos', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const value = await response.json(); if (expected !== null) assert.equal(response.status, expected, JSON.stringify(value));
    return expected === null ? { status: response.status, value } : expected < 400 ? value.data : value.error;
  }
  const register = username => api('/auth/register', null, { username, nickname: username, password: 'password123' }, 201);
  const challenge = (purpose, token, currentPassword = 'password123') => api('/auth/huawei/challenge', token, { purpose, currentPassword });
  const proof = (c, subject) => ({ challengeId: c.id, idToken: idToken(c.nonce, subject) });
  const bind = async (a, subject) => api('/account/huawei/bind', a.token, proof(await challenge('bind', a.token), subject));
  return { app, api, register, challenge, proof, bind };
}

test('Huawei can be disabled without affecting existing password accounts', async t => {
  const f = await fixture(t, { huaweiAccount: { clientId: '' } }); const a = await f.register('huawei_disabled');
  assert.equal((await f.api('/auth/huawei/status')).configured, false);
  await f.api('/auth/huawei/challenge', null, { purpose: 'login' }, 503);
  assert.equal((await f.api('/account/security', a.token)).huawei.configured, false);
  assert.equal((await f.api('/me', a.token)).id, a.user.id);
});

test('binding requires the current password and preserves the original identity, friends and message history', async t => {
  const f = await fixture(t), a = await f.register('huawei_original'), b = await f.register('huawei_friend');
  await f.api('/auth/huawei/challenge', null, { purpose: 'bind', currentPassword: 'password123' }, 401);
  await f.api('/auth/huawei/challenge', a.token, { purpose: 'bind', currentPassword: 'wrongpass' }, 403);
  const request = await f.api('/friends/requests', a.token, { userId: b.user.id }); await f.api(`/friends/requests/${request.id}/accept`, b.token, {});
  const conversation = await f.api('/conversations/friend', a.token, { userId: b.user.id });
  await f.api(`/conversations/${conversation.id}/messages`, a.token, { text: '绑定前的正式消息', clientMessageId: 'huawei-original-message' }, 201);
  assert.equal((await f.bind(a)).bound, true);
  const c = await f.challenge('login'), login = await f.api('/auth/huawei/login', null, f.proof(c));
  assert.equal(login.user.id, a.user.id); assert.equal(login.user.username, a.user.username);
  assert.equal((await f.api('/bootstrap', login.token)).friends[0].id, b.user.id);
  assert.equal((await f.api(`/conversations/${conversation.id}/messages`, login.token)).messages[0].text, '绑定前的正式消息');
  const stored = f.app.db.prepare('SELECT * FROM huawei_bindings').get();
  assert.equal(stored.subject_hash.length, 64); assert.doesNotMatch(JSON.stringify(stored), /isolated-huawei-owner|idToken|nonce|phone/);
  const summary = await f.api('/account/security', login.token); assert.equal(summary.huawei.bound, true);
  assert.doesNotMatch(JSON.stringify(summary), /subject_hash|isolated-huawei-owner|idToken/);
});

test('one Huawei identity belongs to one Typair account and unbound login never creates an account', async t => {
  const f = await fixture(t), a = await f.register('huawei_unique_a'), b = await f.register('huawei_unique_b');
  await f.bind(a);
  await f.api('/account/huawei/bind', b.token, f.proof(await f.challenge('bind', b.token)), 409);
  await f.api('/account/huawei/bind', a.token, f.proof(await f.challenge('bind', a.token), 'different-huawei'), 409);
  await f.api('/auth/huawei/login', null, f.proof(await f.challenge('login'), 'unbound-huawei'), 403);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
});

test('reset requires the matching Typair ID, revokes all sessions and accepts only the new password', async t => {
  const f = await fixture(t), a = await f.register('huawei_reset'); await f.bind(a);
  const second = await f.api('/auth/login', null, { username: a.user.username, password: 'password123' });
  await f.api('/auth/huawei/reset', null, { ...f.proof(await f.challenge('reset')), username: 'some_other_id', newPassword: 'newpassword123' }, 403);
  await f.api('/me', a.token);
  await f.api('/auth/huawei/reset', null, { ...f.proof(await f.challenge('reset')), username: 'HUAWEI_RESET', newPassword: 'newpassword123' });
  await f.api('/me', a.token, undefined, 401); await f.api('/me', second.token, undefined, 401);
  await f.api('/auth/login', null, { username: a.user.username, password: 'password123' }, 401);
  assert.equal((await f.api('/auth/login', null, { username: a.user.username, password: 'newpassword123' })).user.id, a.user.id);
  assert.equal((await f.api('/auth/huawei/login', null, f.proof(await f.challenge('login')))).user.id, a.user.id);
});

test('a challenge is single-use, tied to purpose, owner and exact session', async t => {
  const f = await fixture(t), a = await f.register('huawei_challenge'), b = await f.register('huawei_attacker');
  const c = await f.challenge('bind', a.token), p = f.proof(c);
  await f.api('/account/huawei/bind', b.token, p, 400);
  const second = await f.api('/auth/login', null, { username: a.user.username, password: 'password123' });
  await f.api('/account/huawei/bind', second.token, p, 400);
  await f.api('/auth/huawei/login', null, p, 400);
  await f.api('/account/huawei/bind', a.token, p); await f.api('/account/huawei/bind', a.token, p, 400);
  const login = f.proof(await f.challenge('login'));
  const results = await Promise.all([f.api('/auth/huawei/login', null, login, null), f.api('/auth/huawei/login', null, login, null)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
});

test('expired or invalid nonce proofs cannot bind an account, even with a valid Huawei signature', async t => {
  const f = await fixture(t), a = await f.register('huawei_expired');
  const expired = await f.challenge('bind', a.token);
  f.app.db.prepare('UPDATE huawei_challenges SET expires_at=0 WHERE id=?').run(expired.id);
  await f.api('/account/huawei/bind', a.token, f.proof(expired), 400);
  const c = await f.challenge('bind', a.token);
  await f.api('/account/huawei/bind', a.token, { challengeId: c.id, idToken: idToken('different-nonce') }, 403);
  await f.api('/account/huawei/bind', a.token, f.proof(c), 400);
  assert.equal((await f.api('/account/huawei', a.token)).bound, false);
  const stored = f.app.db.prepare('SELECT * FROM huawei_challenges WHERE id=?').get(expired.id);
  if (stored) assert.notEqual(stored.nonce_hash, expired.nonce);
});

test('unbind verifies the matching Huawei account and revokes existing logins; a closed account cannot be recovered', async t => {
  const f = await fixture(t), a = await f.register('huawei_unbind'); await f.bind(a);
  await f.api('/account/huawei/unbind', a.token, f.proof(await f.challenge('unbind', a.token), 'wrong-huawei'), 403);
  await f.api('/account/huawei/unbind', a.token, f.proof(await f.challenge('unbind', a.token)));
  await f.api('/me', a.token, undefined, 401);
  await f.api('/auth/huawei/login', null, f.proof(await f.challenge('login')), 403);
  const next = await f.api('/auth/login', null, { username: a.user.username, password: 'password123' }); await f.bind(next);
  await f.api('/account/close', next.token, { currentPassword: 'password123', confirmation: a.user.username });
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM huawei_bindings').get().n, 0);
  await f.api('/auth/huawei/login', null, f.proof(await f.challenge('login')), 403);
});

test('proof verification rechecks session revocation after asynchronous key retrieval', async t => {
  let entered, release; const gate = new Promise(resolve => { release = resolve; }); const waiting = new Promise(resolve => { entered = resolve; });
  t.after(() => release());
  const f = await fixture(t, { huaweiAccount: { clientId, getKeys: async () => { entered(); await gate; return jwks; } } });
  const a = await f.register('huawei_revoked'), c = await f.challenge('bind', a.token);
  const pending = f.api('/account/huawei/bind', a.token, f.proof(c), 401);
  await waiting; await f.api('/auth/logout', a.token, {}); release(); await pending;
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM huawei_bindings').get().n, 0);
});

test('JWT verification accepts RSA signatures and rejects forged, wrong-audience, stale and unsafe tokens', async () => {
  const verifier = createHuaweiIdentity({ clientId, getKeys: async () => jwks }), nonce = 'test-one-time-nonce';
  const hash = createHash('sha256').update(nonce).digest('hex');
  assert.equal((await verifier.verify(idToken(nonce), hash)).length, 64);
  assert.equal(await verifier.verify(idToken(nonce, undefined, {}, { alg: 'PS256' }), hash), await verifier.verify(idToken(nonce), hash));
  const now = Math.floor(Date.now() / 1000);
  for (const claims of [{ aud: 'another-app' }, { azp: 'another-app' }, { iss: 'https://attacker.invalid' }, { exp: now - 1 }, { iat: now - 400 }, { iat: now + 60 }, { nbf: now + 60 }, { sub: '' }, { nonce: 'other' }]) {
    await assert.rejects(verifier.verify(idToken(nonce, undefined, claims), hash), /HUAWEI_PROOF_INVALID/);
  }
  for (const header of [{ alg: 'none' }, { alg: 'HS256' }, { kid: 'unknown' }, { crit: ['jku'] }]) await assert.rejects(verifier.verify(idToken(nonce, undefined, {}, header), hash), /HUAWEI_PROOF_INVALID/);
  const parts = idToken(nonce).split('.'); parts[2] = Buffer.alloc(256).toString('base64url');
  await assert.rejects(verifier.verify(parts.join('.'), hash), /HUAWEI_PROOF_INVALID/);
  await assert.rejects(verifier.verify('x'.repeat(17000), hash), /HUAWEI_PROOF_INVALID/);
});

test('unavailable Huawei keys fail closed with an actionable response', async t => {
  const f = await fixture(t, { huaweiAccount: { clientId, getKeys: async () => { throw new Error('HUAWEI_KEYS_UNAVAILABLE'); } } });
  await f.api('/auth/huawei/login', null, f.proof(await f.challenge('login')), 503);
});
