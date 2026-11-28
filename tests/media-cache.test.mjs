import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivateMediaCache } from '../web/private-media-cache.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const response = text => new Response(new Blob([text], { type: 'image/png' }));
const textOf = async url => (await fetch(url)).text();
const revoked = url => assert.rejects(fetch(url));

test('private media deduplicates inflight fetches, authenticates, caches and revokes blob URLs', async t => {
  const waiting = deferred(), calls = [];
  const cache = new PrivateMediaCache({ token: () => 'account-a', fetchImpl: (url, options) => { calls.push({ url, options }); return waiting.promise; } });
  t.after(() => cache.clear());
  const first = cache.get('photo/one'), duplicate = cache.get('photo/one');
  assert.equal(first, duplicate); assert.equal(cache.inflight.size, 1);
  await Promise.resolve();
  assert.equal(calls.length, 1); assert.equal(calls[0].url, '/api/social/media/photo%2Fone');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer account-a'); assert.equal(calls[0].options.cache, 'no-store');
  waiting.resolve(response('first private image'));
  const url = await first;
  assert.equal(await textOf(url), 'first private image'); assert.equal(await cache.get('photo/one'), url); assert.equal(calls.length, 1);
  assert.equal(cache.inflight.size, 0); assert.equal(cache.entries.get('photo/one').session, 'account-a');
  const generation = cache.generation; cache.clear();
  assert.equal(cache.generation, generation + 1); assert.equal(cache.entries.size, 0); await revoked(url);
});

test('native fetch receives the global object rather than the cache as its receiver', async t => {
  const cache = new PrivateMediaCache({ token: () => 'account-a', fetchImpl: function () { assert.equal(this, globalThis); return Promise.resolve(response('browser receiver')); } });
  t.after(() => cache.clear());
  assert.equal(await textOf(await cache.get('receiver')), 'browser receiver');
});

test('changing account aborts old requests, revokes prior URLs and never reuses another session cache', async t => {
  let token = 'account-a'; const requests = [];
  const cache = new PrivateMediaCache({ token: () => token, fetchImpl: (url, options) => { const pending = deferred(); requests.push({ ...pending, url, options }); return pending.promise; } });
  t.after(() => cache.clear());
  const saved = cache.get('saved'); await Promise.resolve(); requests[0].resolve(response('account-a saved'));
  const oldUrl = await saved;
  const old = cache.get('same-id'); await Promise.resolve();
  token = 'account-b';
  const fresh = cache.get('same-id'); await Promise.resolve();
  assert.equal(requests[1].options.signal.aborted, true); assert.equal(await old, ''); await revoked(oldUrl);
  requests[1].resolve(response('late account-a bytes')); requests[2].resolve(response('account-b bytes'));
  const newUrl = await fresh;
  assert.equal(await textOf(newUrl), 'account-b bytes'); assert.equal(cache.entries.size, 1); assert.equal(cache.entries.get('same-id').session, 'account-b');
  token = ''; assert.equal(await cache.get('same-id'), ''); assert.equal(cache.entries.size, 0); await revoked(newUrl);
  assert.equal(requests.length, 3);
});

test('clear during response body loading prevents late blobs and immediately settles ignored aborts', async t => {
  const body = deferred(), entered = deferred();
  const cache = new PrivateMediaCache({ token: () => 'account-a', fetchImpl: async () => ({ ok: true, blob: () => { entered.resolve(); return body.promise; } }) });
  t.after(() => cache.clear());
  const pending = cache.get('late-body'); await entered.promise;
  cache.clear(); assert.equal(await pending, '');
  body.resolve(new Blob(['late sensitive body'])); await Promise.resolve(); await Promise.resolve();
  assert.equal(cache.entries.size, 0); assert.equal(cache.inflight.size, 0);
  // A cancellation before the first microtask must also be handled, with no
  // unhandled rejection and no accidental network request.
  let requests = 0;
  const immediate = new PrivateMediaCache({ token: () => 'account-a', fetchImpl: () => { requests++; return Promise.resolve(response('unused')); } });
  const cancelled = immediate.get('cancelled'); immediate.clear();
  assert.equal(await cancelled, ''); assert.equal(requests, 0);
});

test('LRU retains visible images, refreshes recency and protects a newly returned URL when all others are pinned', async t => {
  const cache = new PrivateMediaCache({ token: () => 'account-a', maxEntries: 2, fetchImpl: async url => response(url) });
  t.after(() => cache.clear());
  const a = await cache.get('a'), b = await cache.get('b');
  cache.retain(['a']); const c = await cache.get('c');
  assert.deepEqual([...cache.entries.keys()], ['a', 'c']); await revoked(b); assert.ok(await textOf(a));
  cache.retain([]); await cache.get('a'); const d = await cache.get('d');
  assert.deepEqual([...cache.entries.keys()], ['a', 'd']); await revoked(c);
  cache.retain(['a', 'd', 'e']); const e = await cache.get('e');
  assert.equal(cache.entries.size, 3); assert.ok(await textOf(e));
  const f = await cache.get('f');
  assert.equal(cache.entries.size, 4); assert.ok(await textOf(f));
  cache.retain(['a', 'd', 'e']); assert.equal(cache.entries.size, 3); await revoked(f);
  cache.retain([]); assert.equal(cache.entries.size, 2); await revoked(a);
  assert.ok(await textOf(d)); assert.ok(await textOf(e));
});

test('HTTP failures and timeout errors are readable and retryable rather than cached permanently', async t => {
  let attempts = 0;
  const cache = new PrivateMediaCache({ token: () => 'account-a', fetchImpl: async () => ++attempts === 1 ? new Response('', { status: 404 }) : response('retry succeeded') });
  t.after(() => cache.clear());
  await assert.rejects(cache.get('retry'), /图片已不可访问/);
  assert.equal(cache.inflight.size, 0); assert.equal(cache.entries.size, 0);
  assert.equal(await textOf(await cache.get('retry')), 'retry succeeded'); assert.equal(attempts, 2);
  const slow = new PrivateMediaCache({ token: () => 'account-a', timeoutMs: 20, fetchImpl: () => new Promise(() => {}) });
  t.after(() => slow.clear());
  await assert.rejects(slow.get('timeout'), /图片读取超时，请稍后重试/);
  assert.equal(slow.inflight.size, 0); assert.equal(slow.controllers.size, 0); assert.equal(slow.entries.size, 0);
});
