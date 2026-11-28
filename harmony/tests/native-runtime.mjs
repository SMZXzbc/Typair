// Executes the actual ArkTS social/chat controllers against an isolated real server.
// NetworkKit is bridged to Node fetch. This does not emulate ArkUI, a device picker, or a system keyboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../server/app.mjs';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const ts = require(resolve(process.env.CHAT_ING_DEVECO || 'D:/DevEco Studio', 'tools/hvigor/hvigor-ohos-plugin/node_modules/typescript'));
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../entry/src/main/ets');
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(check, reason, timeout = 8000) {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > timeout) throw new Error(reason); await delay(35); }
}
export function nativeClient(options = {}) {
  const metrics = { mediaReads: new Map(), decodedPixels: 0, releasedPixels: 0, decodeSizes: [] };
  const faults = { holdPath: '', holdMethod: 'POST', release: null, held: false, dropPath: '' };
  class HttpRequest {
    controller = new AbortController(); handlers = new Map();
    on(event, callback) { this.handlers.set(event, callback); }
    destroy() { this.controller.abort(); }
    async request(url, options) {
      const requestPath = new URL(url).pathname;
      if (options.method === 'GET' && requestPath.startsWith('/api/social/media/')) { metrics.mediaReads.set(requestPath, (metrics.mediaReads.get(requestPath) || 0) + 1); }
      const response = await fetch(url, { method: options.method, headers: options.header,
        body: options.method === 'GET' ? undefined : options.extraData, signal: this.controller.signal });
      const value = { responseCode: response.status, result: options.expectDataType === 1 ? await response.arrayBuffer() : await response.text() };
      if (faults.holdPath === new URL(url).pathname && options.method === faults.holdMethod) {
        faults.holdPath = ''; faults.held = true; await new Promise(resolveGate => { faults.release = resolveGate; });
      }
      if (faults.dropPath === new URL(url).pathname) { faults.dropPath = ''; throw new Error('test: committed response lost'); }
      return value;
    }
    async requestInStream(url, options) {
      const response = await fetch(url, { headers: options.header, signal: this.controller.signal });
      if (response.status !== 200) return response.status;
      for await (const bytes of response.body) this.handlers.get('dataReceive')?.(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      this.handlers.get('dataEnd')?.(); return response.status;
    }
  }
  const kits = {
    '@kit.NetworkKit': { http: { createHttp: () => new HttpRequest(), RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0, ARRAY_BUFFER: 1 } } },
    '@kit.ArkTS': { util: { generateRandomUUID: randomUUID, TextEncoder: class {encodeInto(value){return new TextEncoder().encode(value);}}, TextDecoder: { create: () => { const decoder = new TextDecoder(); return { decodeToString: (bytes, options) => decoder.decode(bytes, options) }; } } } },
    '@kit.ArkData': { preferences: {} }, '@kit.AbilityKit': {},
    '@kit.AccessibilityKit': { accessibility: { isAnimationReduceEnabledSync: () => false, onAnimationReduceStateChange() {}, offAnimationReduceStateChange() {} } },
    '@kit.BasicServicesKit': { deviceInfo: { sdkApiVersion: 26 } },
    '@kit.ImageKit': { image: { createImageSource: () => ({ release() {}, getImageInfo: async () => ({size:{width:1600,height:1200}}), createPixelMap: async options => { metrics.decodedPixels++; metrics.decodeSizes.push(options?.desiredSize); return { getImageInfo: async () => ({size:options?.desiredSize||{width:1600,height:1200}}), release() { metrics.releasedPixels++; } }; } }) } }
  };
  Object.assign(kits, options.kits || {});
  const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, ArrayBuffer, Uint8Array, Observed: value => value });
  const cache = new Map();
  // Local fixtures must not inherit the generated production server address.
  cache.set(resolve(sourceRoot, 'network/ServiceEndpoint.ets'), { exports: {
    ServiceEndpoint: Object.freeze(options.serviceEndpoint ?? { production: false, origin: 'http://127.0.0.1:4317' })
  } });
  function load(path) {
    if (cache.has(path)) return cache.get(path).exports;
    const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
    const module = { exports: {} }; cache.set(path, module);
    const localRequire = name => kits[name] || (name.startsWith('.') ? load(resolve(dirname(path), `${name}.ets`)) : (() => { throw new Error('Unsupported import ' + name); })());
    vm.runInContext(`(function(require,module,exports){${output}\n})`, context, { filename: path })(localRequire, module, module.exports);
    return module.exports;
  }
  const chat = load(resolve(sourceRoot, 'model/ChatStore.ets')).chat;
  const social = load(resolve(sourceRoot, 'model/SocialStore.ets')).social;
  const models = load(resolve(sourceRoot, 'model/SocialModels.ets'));
  return { chat, social, models, faults, metrics, loadSource: name => load(resolve(sourceRoot, name + ".ets")) };
}

