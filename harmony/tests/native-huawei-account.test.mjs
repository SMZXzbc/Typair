import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.mjs';
import { nativeClient } from './native-runtime.mjs';
import { clientId, jwks, idToken } from '../../tests/huawei-fixture.mjs';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 160; i++) { if (check()) return; await wait(25); } assert.fail('native request did not reach its gate'); }
async function fixture(t, signedIn = true) {
  const app = await createApp({ dbPath: ':memory:', env: {}, huaweiAccount: { clientId, getKeys: async () => jwks } });
  const { port } = await app.listen(0, '127.0.0.1'), runtime = nativeClient();
  const { chat, social } = runtime; await chat.initialize(); await chat.saveServer(`http://127.0.0.1:${port}`);
  const { HuaweiAccountStore } = runtime.loadSource('model/HuaweiAccountStore'), account = new HuaweiAccountStore(chat);
  chat.huaweiAuthorizer = { authorize: async c => idToken(c.nonce) };
  if (signedIn) await chat.authenticate('native_huawei', 'password123', '纸笺', true);
  t.after(async () => { runtime.faults.release?.(); account.dispose(); chat.dispose(); social.dispose(); await app.close(); });
  return { ...runtime, app, account, HuaweiAccountStore };
}

test('native binding verifies password, keeps identity and enables Huawei login with normal secure-session persistence', async t => {
  const f = await fixture(t), original = f.chat.user.id; await f.account.load(); assert.equal(f.account.configured, true); assert.equal(f.account.bound, false);
  assert.equal(await f.account.bind('wrongpass'), false); assert.match(f.account.error, /当前密码/); assert.ok(f.chat.user);
  assert.equal(await f.account.bind('password123'), true); assert.equal(f.account.bound, true); assert.equal(f.chat.user.id, original);
  await f.chat.logout(); let saved = '', handoffs = 0;
  f.chat.sessionVault = { write(session) { saved = session.token; }, clear() {} };
  await f.chat.authenticateWithHuawei(async () => { handoffs++; });
  assert.equal(f.chat.user.id, original); assert.equal(f.chat.sessionState, 'ready'); assert.ok(f.chat.snapshotReady); assert.equal(handoffs, 1); assert.equal(saved, f.chat.api.token);
});

test('native password recovery validates fields and resets only through the bound Huawei identity', async t => {
  const f = await fixture(t); await f.account.bind('password123'); const original = f.chat.user.id; await f.chat.logout();
  assert.equal(await f.account.resetPassword('native_huawei', 'short', 'short'), false); assert.match(f.account.error, /8–128/);
  assert.equal(await f.account.resetPassword('native_huawei', 'newpassword123', 'different'), false); assert.match(f.account.error, /不一致/);
  assert.equal(await f.account.resetPassword('wrong_typair_id', 'newpassword123', 'newpassword123'), false); assert.match(f.account.error, /不匹配/);
  assert.equal(await f.account.resetPassword('native_huawei', 'newpassword123', 'newpassword123'), true);
  assert.equal(f.chat.user, null); assert.match(f.chat.notice, /密码已重设/);
  await assert.rejects(f.chat.authenticate('native_huawei', 'password123', '', false));
  await f.chat.authenticate('native_huawei', 'newpassword123', '', false); assert.equal(f.chat.user.id, original);
});

test('native unbind clears stored credentials and leaves password login available', async t => {
  const f = await fixture(t); await f.account.bind('password123'); let cleared = 0;
  f.chat.sessionVault = { async clear() { cleared++; } }; f.chat.api.stop();
  assert.equal(await f.account.bind('password123', true), true); assert.equal(f.chat.user, null); assert.ok(cleared); assert.equal(f.chat.api.token, '');
  await f.chat.authenticateWithHuawei(async () => {}); assert.equal(f.chat.user, null); assert.match(f.chat.error, /尚未绑定/);
  await f.chat.authenticate('native_huawei', 'password123', '', false); assert.equal(f.chat.user.username, 'native_huawei');
});

test('native cancellation and unbound login leave a retryable error without a phantom session', async t => {
  const f = await fixture(t, false);
  f.chat.huaweiAuthorizer = { authorize: async () => { throw new Error('已取消华为授权，可以重新尝试'); } };
  await f.chat.action(async () => f.chat.authenticateWithHuawei(async () => {})); assert.match(f.chat.error, /取消/); assert.equal(f.chat.busy, false); assert.equal(f.chat.user, null);
  f.chat.huaweiAuthorizer = { authorize: async c => idToken(c.nonce, 'unbound-owner') };
  await f.chat.authenticateWithHuawei(async () => {}); assert.match(f.chat.error, /尚未绑定/); assert.equal(f.chat.api.token, '');
});

test('leaving the binding page during system authorization cannot bind an account in the background', async t => {
  const f = await fixture(t); let entered, release;
  const waiting = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; }); t.after(() => release());
  f.chat.huaweiAuthorizer = { authorize: async c => { entered(); await gate; return idToken(c.nonce); } };
  const task = f.account.bind('password123'); await waiting; f.account.dispose(); release(); assert.equal(await task, false);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM huawei_bindings').get().n, 0); assert.ok(f.chat.user);
});

test('an old Huawei login or password-recovery response cannot replace a newer login', async t => {
  const f = await fixture(t); await f.account.bind('password123'); await f.chat.logout();
  f.faults.holdPath = '/api/auth/huawei/login'; const pending = f.chat.authenticateWithHuawei(async () => {}); await until(() => f.faults.held);
  await f.chat.authenticate('native_huawei_next', 'password123', '下一位', true); f.faults.release(); await pending; assert.equal(f.chat.user.username, 'native_huawei_next');
  await f.chat.logout(); f.faults.held = false; f.faults.holdPath = '/api/auth/huawei/reset';
  const reset = f.account.resetPassword('native_huawei', 'resetpassword123', 'resetpassword123'); await until(() => f.faults.held);
  await f.chat.authenticate('native_huawei_next', 'password123', '', false); f.faults.release(); assert.equal(await reset, false); assert.equal(f.chat.user.username, 'native_huawei_next'); assert.doesNotMatch(f.chat.notice, /密码已重设/);
});

test('native Account Kit adapter binds state and nonce, returns only the ID token and maps cancellation', async () => {
  let captured, mode = 'good';
  const authentication = {
    IdTokenSignAlgorithm: { RS256: 2 }, AuthenticationErrorCode: { USER_CANCELED: 1001502012 },
    HuaweiIDProvider: class { createLoginWithHuaweiIDRequest() { return {}; } },
    AuthenticationController: class { async executeRequest(request) { captured = request; if (mode === 'cancel') throw { code: 1001502012 }; return { state: mode === 'wrong' ? 'different' : request.state, data: { idToken: 'signed-test-token', openID: 'never-return' } }; } }
  };
  const f = nativeClient({ kits: { '@kit.AccountKit': { authentication } } }), { HuaweiAccountDevice } = f.loadSource('network/HuaweiAccountDevice');
  const device = new HuaweiAccountDevice({}), challenge = { id: 'id', state: 'server-state', nonce: 'server-nonce', expiresAt: Date.now() + 1000 };
  assert.equal(await device.authorize(challenge), 'signed-test-token'); assert.equal(captured.nonce, challenge.nonce); assert.equal(captured.state, challenge.state); assert.equal(captured.idTokenSignAlgorithm, 2);
  mode = 'wrong'; await assert.rejects(device.authorize(challenge), /不完整/); mode = 'cancel'; await assert.rejects(device.authorize(challenge), /取消/); f.chat.dispose(); f.social.dispose();
});
