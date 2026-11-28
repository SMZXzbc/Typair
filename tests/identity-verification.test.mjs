import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.mjs';
import { LEGAL_VERSION } from '../server/legal.mjs';
import { signedSmsRequest, createAliyunSms } from '../server/aliyun-sms.mjs';

const consent = { policyVersion: LEGAL_VERSION, termsVersion: LEGAL_VERSION, ageBand: 'adult', privacy: true, terms: true };
async function fixture(t, { configured = true, startAt = Date.now(), ...extra } = {}) {
  let time = startAt; const sent = [];
  const app = await createApp({ dbPath: ':memory:', env: {}, enforceCompliance: true, enforceIdentity: true,
    identityVerification: { clock: () => time, ...(configured ? { sender: { async send(phone, code) { sent.push({ phone, code }); } }, pepper: 'test-only-pepper-never-use-in-production-32' } : {}), ...extra } });
  const { port } = await app.listen(0, '127.0.0.1'); t.after(() => app.close());
  async function request(path, { token, body, status = 200, method = body ? 'POST' : 'GET' } = {}) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const value = await response.json(); assert.equal(response.status, status, JSON.stringify(value)); return value.data ?? value.error;
  }
  const register = username => request('/api/auth/register', { body: { username, password: 'test-pass-12345', consent }, status: 201 });
  return { app, sent, request, register, advance(ms) { time += ms; } };
}

test('unconfigured production identity gate refuses communications but preserves account management', async t => {
  const f = await fixture(t, { configured: false }), user = await f.register('unverified');
  const status = await f.request('/api/account/identity', { token: user.token });
  assert.equal(status.required, true); assert.equal(status.configured, false); assert.equal(status.verified, false);
  assert.equal((await f.request('/api/events?clientId=forbidden', { token: user.token, status: 403 })).code, 'IDENTITY_REQUIRED');
  await f.request('/api/users?q=test', { token: user.token, status: 403 });
  await f.request('/api/me', { token: user.token });
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true }, status: 503 });
});

test('codes bind to the requesting session, require consent, and persist only minimal verified identity', async t => {
  const f = await fixture(t), user = await f.register('phone_owner');
  const again = await f.request('/api/auth/login', { body: { username: 'phone_owner', password: 'test-pass-12345', consent } });
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: false }, status: 400 });
  const challenge = await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true } });
  assert.equal(f.sent.length, 1); assert.match(f.sent[0].code, /^\d{6}$/); assert.equal(JSON.stringify(challenge).includes(f.sent[0].code), false);
  await f.request('/api/account/identity/verify', { token: again.token, body: { challengeId: challenge.challengeId, code: f.sent[0].code }, status: 400 });
  const result = await f.request('/api/account/identity/verify', { token: user.token, body: { challengeId: challenge.challengeId, code: f.sent[0].code } });
  assert.equal(result.verified, true); assert.equal(result.ageVerified, false); assert.equal(result.maskedPhone, '138****8000');
  const row = f.app.db.prepare('SELECT * FROM account_identity').get();
  assert.equal(JSON.stringify(row).includes('13800138000'), false); assert.equal(JSON.stringify(row).includes(f.sent[0].code), false);
  assert.equal(row.phone_hash.length, 64);
  await f.request('/api/account/identity/verify', { token: user.token, body: { challengeId: challenge.challengeId, code: f.sent[0].code }, status: 409 });
  await f.request('/api/account/close', { token: user.token, body: { currentPassword: 'test-pass-12345', confirmation: 'phone_owner' } });
  assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM account_identity').get().n, 0);
});

test('bounded attempts, expiry and durable send limits reject abuse', async t => {
  const f = await fixture(t), user = await f.register('attempt_owner');
  const challenge = await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true } });
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13900139000', consent: true }, status: 429 });
  for (let i = 0; i < 5; i++) await f.request('/api/account/identity/verify', { token: user.token, body: { challengeId: challenge.challengeId, code: '000000' }, status: 403 });
  await f.request('/api/account/identity/verify', { token: user.token, body: { challengeId: challenge.challengeId, code: f.sent[0].code }, status: 400 });
  f.advance(61_000);
  const second = await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true } });
  f.advance(301_000);
  await f.request('/api/account/identity/verify', { token: user.token, body: { challengeId: second.challengeId, code: f.sent[1].code }, status: 400 });
  assert.ok(f.app.db.prepare('SELECT COUNT(*) n FROM identity_send_limits').get().n > 0);
});

test('provider failure cannot produce a valid proof or disclose upstream details', async t => {
  const f = await fixture(t, { sender: { async send() { throw new Error('upstream may contain sensitive details'); } } }), user = await f.register('send_failure');
  const result = await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true }, status: 503 });
  assert.equal(result.code, 'IDENTITY_SEND_FAILED'); assert.equal(JSON.stringify(result).includes('sensitive'), false);
});

test('crossing a UTC day boundary cannot bypass the resend cooldown', async t => {
  const f = await fixture(t, { startAt: Date.UTC(2026, 9, 29, 23, 59, 40) }), user = await f.register('midnight_owner');
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true } });
  f.advance(21_000);
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true }, status: 429 });
  f.advance(40_000);
  await f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true } });
  assert.equal(f.sent.length, 2);
});

test('withdrawing consent while an SMS request is in flight invalidates the challenge', async t => {
  let release, started;
  const entered = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { sender: { async send() { started(); await gate; } } }), user = await f.register('withdraw_sms');
  const pending = f.request('/api/account/identity/send', { token: user.token, body: { phone: '13800138000', consent: true }, status: 401 });
  await entered;
  await f.request('/api/account/consent/withdraw', { token: user.token, body: {} });
  release(); await pending;
  assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM account_identity').get().n, 0);
});

test('one phone cannot verify two accounts and unverified bootstrap does not leak messages', async t => {
  const f = await fixture(t), first = await f.register('first_phone'), second = await f.register('second_phone');
  const a = await f.request('/api/account/identity/send', { token: first.token, body: { phone: '13800138000', consent: true } });
  await f.request('/api/account/identity/verify', { token: first.token, body: { challengeId: a.challengeId, code: f.sent[0].code } });
  assert.equal((await f.request('/api/friends/requests', { token: first.token, body: { userId: second.user.id }, status: 403 })).code, 'PEER_IDENTITY_REQUIRED');
  assert.equal((await f.request('/api/account/identity', { token: first.token })).verified, true);
  f.advance(61_000);
  const b = await f.request('/api/account/identity/send', { token: second.token, body: { phone: '13800138000', consent: true } });
  await f.request('/api/account/identity/verify', { token: second.token, body: { challengeId: b.challengeId, code: f.sent[1].code }, status: 409 });
  const bootstrap = await f.request('/api/bootstrap', { token: second.token });
  assert.equal(bootstrap.conversations.length, 0); assert.equal(bootstrap.friends.length, 0);
});

test('Aliyun adapter pins HTTPS host, signs POST body, and never follows redirects', async () => {
  const env = { IDENTITY_PROVIDER: 'aliyun-sms', ALIYUN_SMS_ACCESS_KEY_ID: 'unit-key', ALIYUN_SMS_ACCESS_KEY_SECRET: 'unit-secret', ALIYUN_SMS_SIGN_NAME: '测试', ALIYUN_SMS_TEMPLATE_CODE: 'SMS_123' };
  const request = signedSmsRequest({ accessKeyId: 'unit-key', accessKeySecret: 'unit-secret', signName: '测试', templateCode: 'SMS_123' }, '13800138000', '123456', { date: new Date('2026-10-29T00:00:00Z'), nonce: 'fixed' });
  assert.equal(request.url, 'https://dysmsapi.aliyuncs.com/'); assert.equal(request.method, 'POST');
  assert.match(request.headers.authorization, /^ACS3-HMAC-SHA256 Credential=unit-key,/);
  assert.equal(request.headers['x-acs-date'], '2026-10-29T00:00:00Z');
  let captured;
  const sender = createAliyunSms(env, async (url, options) => { captured = { url, options }; return { ok: true, text: async () => JSON.stringify({ Code: 'OK' }) }; });
  await sender.send('13800138000', '123456');
  assert.equal(captured.options.redirect, 'error'); assert.equal(new URL(captured.url).search, '');
  assert.equal(captured.options.headers['x-acs-content-sha256'].length, 64);
});
