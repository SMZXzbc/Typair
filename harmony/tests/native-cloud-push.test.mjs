import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { createApp } from '../../server/app.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 200; i++) { if (check()) return; await delay(10); } assert.fail('push state timeout'); }
async function fixture(t, configured = true) {
  const app = await createApp({ dbPath: ':memory:', env: {}, pushSender: configured ? { async send() { return { ok: true }; } } : null });
  const { port } = await app.listen(0, '127.0.0.1'); const origin = `http://127.0.0.1:${port}`;
  const runtime = nativeClient(), calls = [];
  runtime.chat.baseURL = origin; const { CloudPush } = runtime.loadSource('model/CloudPush');
  const sdk = { async token() { calls.push('token'); return 'native-push-token-000001'; }, async bind(profile) { calls.push('bind:' + profile); }, async clear() { calls.push('clear'); } };
  const cloud = new CloudPush(sdk);
  t.after(async () => { runtime.faults.release?.(); await cloud.update(null); runtime.chat.dispose(); runtime.social.dispose(); await app.close(); });
  await runtime.chat.initialize(); await runtime.chat.authenticate('cloud_native', 'password123', '云笺', true);
  const account = { origin, token: runtime.chat.api.token, userId: runtime.chat.user.id, deviceId: 'native-device-000000001', enabled: true };
  const count = table => app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return { app, origin, runtime, calls, sdk, cloud, account, count };
}

test('native cloud registration binds the anonymous account before uploading the device token', async t => {
  const f = await fixture(t); assert.match(await f.cloud.update(f.account), /前台与离线/);
  assert.deepEqual(f.calls.slice(0, 2), ['clear', 'token']); assert.match(f.calls[2], /^bind:[a-f0-9]{64}$/);
  assert.equal(f.count('push_devices'), 1); assert.equal(f.app.db.prepare('SELECT user_id FROM push_devices').get().user_id, f.account.userId);
  await f.cloud.update({ ...f.account, enabled: false }); assert.equal(f.count('push_devices'), 0); assert.equal(f.calls.at(-1), 'clear');
});

test('unconfigured cloud never obtains a push token or promises offline delivery', async t => {
  const f = await fixture(t, false); assert.match(await f.cloud.update(f.account), /尚未开通/);
  assert.deepEqual(f.calls, ['clear']); assert.equal(f.count('push_devices'), 0);
});

test('disable/logout during a pending SDK token request clears its binding and cannot register afterwards', async t => {
  const f = await fixture(t); let release, requested = false;
  f.sdk.token = () => { requested = true; return new Promise(resolve => { release = resolve; }); };
  const enabling = f.cloud.update(f.account); await until(() => requested);
  const disabling = f.cloud.update(null); release('native-push-token-000001');
  await Promise.all([enabling, disabling]); assert.equal(f.count('push_devices'), 0); assert.equal(f.calls.some(c => c.startsWith('bind:')), false); assert.equal(f.calls.at(-1), 'clear');
});

test('native account switching uses a different profile and removes the outgoing device registration', async t => {
  const f = await fixture(t); await f.cloud.update(f.account); const oldProfile = f.calls.find(c => c.startsWith('bind:'));
  await f.runtime.chat.authenticate('cloud_other', 'password123', '别笺', true);
  const next = { ...f.account, token: f.runtime.chat.api.token, userId: f.runtime.chat.user.id };
  await f.cloud.update(next); assert.equal(f.count('push_devices'), 1);
  assert.notEqual(f.calls.at(-1), oldProfile); assert.equal(f.app.db.prepare('SELECT user_id FROM push_devices').get().user_id, next.userId);
  assert.ok(f.calls.filter(c => c === 'clear').length >= 2);
});

test('actual chat notification setting syncs cloud state and status changes remove cloud registration', async t => {
  const f = await fixture(t); const vm = f.runtime.chat; vm.cloudPush = f.cloud;
  vm.notifier = { enable: async () => true, isEnabled: async () => true, clear() {}, cancelConversation() {}, publish: async () => {} };
  await vm.setNotifications(true); await until(() => vm.pushStatus.includes('前台与离线')); assert.equal(f.count('push_devices'), 1);
  await vm.setPresenceMode('dnd'); await until(() => f.count('push_devices') === 0); assert.equal(vm.notificationsEnabled, false);
  await vm.setPresenceMode('online'); await vm.setNotifications(true); await until(() => f.count('push_devices') === 1);
  await vm.logout(); await until(() => f.count('push_devices') === 0); assert.equal(vm.notificationsEnabled, false);
});

test('SDK clear failure blocks registration of another account until account isolation succeeds', async t => {
  const f = await fixture(t); f.sdk.clear = async () => { throw new Error('SDK unavailable'); };
  assert.match(await f.cloud.update(f.account), /暂不可用/); assert.equal(f.count('push_devices'), 0); assert.equal(f.calls.includes('token'), false);
});
