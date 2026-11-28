import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';

function productionClient(t, transportError = null) {
  const origin = 'https://configured.example';
  const calls = [];
  const runtime = nativeClient({
    serviceEndpoint: { production: true, origin },
    kits: {
      '@kit.NetworkKit': { http: {
        RequestMethod: { GET: 'GET', POST: 'POST' },
        HttpDataType: { STRING: 0, ARRAY_BUFFER: 1 },
        createHttp() {
          calls.push({});
          return {
            destroy() {},
            async request(url, options) {
              Object.assign(calls.at(-1), { url, headers: options.header });
              if (transportError) throw transportError;
              return { responseCode: 200, result: JSON.stringify({ data: { ok: true } }) };
            }
          };
        }
      } }
    }
  });
  // These cases exercise transport after the separate first-launch consent gate.
  runtime.loadSource('model/LegalStore').legal.accepted = true;
  const { ApiClient } = runtime.loadSource('network/ApiClient');
  const api = new ApiClient();
  t.after(() => { api.stop(); runtime.chat.dispose(); runtime.social.dispose(); });
  return { origin, runtime, api, calls };
}

test('production clients block foreign JSON, media, event streams and saved development addresses before transport', async t => {
  const f = productionClient(t);
  f.api.token = 'fake-test-bearer';
  for (const origin of ['http://127.0.0.1:4317', 'https://foreign.example']) {
    f.api.baseURL = origin;
    await assert.rejects(f.api.request('/me'), /正式版本仅连接/);
    await assert.rejects(f.api.binary('/media/example'), /正式版本仅连接/);
    f.api.connect();
    await assert.rejects(f.runtime.chat.saveServer(origin), /正式版本使用已配置/);
  }
  assert.equal(f.calls.length, 0);
});

test('production clients send authorized requests to the configured HTTPS origin', async t => {
  const f = productionClient(t);
  f.api.token = 'fake-test-bearer';
  const result = await f.api.request('/me');
  assert.equal(result.ok, true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, f.origin + '/api/me');
  assert.equal(f.calls[0].headers.Authorization, 'Bearer fake-test-bearer');
});

test('platform network failures expose a useful code without copying request details into the UI', async t => {
  const f = productionClient(t, Object.assign(new Error('Internal error: private-request-data'), { code: 2300999 }));
  for (const request of [() => f.api.request('/me'), () => f.api.binary('/media/example')]) {
    await assert.rejects(request(), error => {
      assert.equal(error.code, 'NETWORK_2300999');
      assert.equal(error.status, 0);
      assert.match(error.message, /2300999/);
      assert.doesNotMatch(error.message, /private-request-data|Internal error/);
      return true;
    });
  }
});

test('request cancellation keeps its original identity instead of becoming a network failure', async t => {
  const abort = new DOMException('operation cancelled', 'AbortError');
  const f = productionClient(t, abort);
  await assert.rejects(f.api.request('/me'), error => error === abort);
});
