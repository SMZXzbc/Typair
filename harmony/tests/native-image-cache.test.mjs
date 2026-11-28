import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';

test('native thumbnail decode uses display size, shares concurrent work, and releases only after the last display lease', async () => {
  const runtime = nativeClient(), { ImageCache } = runtime.loadSource('model/ImageCache');
  let reads = 0; const cache = new ImageCache(async () => { reads++; return new ArrayBuffer(8); }, 100);
  const [a,b] = await Promise.all([cache.acquire('picture',128),cache.acquire('picture',128)]);
  assert.equal(reads,1); assert.equal(runtime.metrics.decodedPixels,1);
  assert.deepEqual({...runtime.metrics.decodeSizes[0]},{width:128,height:96});
  cache.clear(); assert.equal(runtime.metrics.releasedPixels,0);
  a.release(); assert.equal(runtime.metrics.releasedPixels,0);
  b.release(); b.release(); assert.equal(runtime.metrics.releasedPixels,1);
});

test('native cache eviction respects byte budget and does not free another visible image', async () => {
  const runtime = nativeClient(), { ImageCache } = runtime.loadSource('model/ImageCache');
  const cache = new ImageCache(async () => new ArrayBuffer(8), 50000);
  const first = await cache.acquire('first',128), second = await cache.acquire('second',128);
  assert.equal(runtime.metrics.releasedPixels,0);
  first.release(); assert.equal(runtime.metrics.releasedPixels,1);
  second.release(); cache.clear(); assert.equal(runtime.metrics.releasedPixels,2);
});

test('native image queue limits concurrent reads and decodes to two', async () => {
  const runtime = nativeClient(), { ImageCache } = runtime.loadSource('model/ImageCache');
  let running=0,peak=0;
  const cache = new ImageCache(async () => { running++; peak=Math.max(peak,running); await new Promise(resolve=>setTimeout(resolve,4)); running--; return new ArrayBuffer(8); });
  const leases=await Promise.all(Array.from({length:12},(_,index)=>cache.acquire('image-'+index,128)));
  assert.equal(peak,2); leases.forEach(lease=>lease.release());cache.clear();
  assert.equal(runtime.metrics.decodedPixels,runtime.metrics.releasedPixels);
});

test('native an obsolete image failure cannot remove a newer same-key request after cache clear', async () => {
  const runtime = nativeClient(), { ImageCache } = runtime.loadSource('model/ImageCache');
  const releases=[];let reads=0;
  const cache=new ImageCache(async()=>{reads++;return new Promise(resolve=>releases.push(()=>resolve(new ArrayBuffer(8))));});
  const old=cache.acquire('same',128); const rejected=assert.rejects(old,/取消|更新/);
  cache.clear();const current=cache.acquire('same',128);releases[0]();await rejected;
  const shared=cache.acquire('same',128);assert.equal(reads,2);releases[1]();
  const leases=await Promise.all([current,shared]);leases.forEach(lease=>lease.release());cache.clear();
  assert.equal(runtime.metrics.decodedPixels,1);assert.equal(runtime.metrics.releasedPixels,1);
});
