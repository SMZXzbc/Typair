// Private blob URLs are scoped to the authenticated session and never persisted.
export class PrivateMediaCache {
  constructor({ token, maxEntries = 64, maxBytes = 24 * 1024 * 1024, timeoutMs = 15000, fetchImpl = globalThis.fetch, path = id => `/api/social/media/${encodeURIComponent(id)}` }) {
    if (typeof token !== 'function' || typeof fetchImpl !== 'function') throw new TypeError('图片缓存需要登录状态和读取函数');
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new RangeError('图片缓存数量应为正整数');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('图片读取超时应大于零');
    this.token = token; this.fetchImpl = fetchImpl; this.maxEntries = maxEntries; this.timeoutMs = timeoutMs; this.path = path; this.maxBytes = maxBytes;
    this.entries = new Map(); this.inflight = new Map(); this.controllers = new Map();
    this.generation = 0; this.clock = 0; this.pins = new Set(); this.session = this.token() || '';
  }

  ensureSession() {
    if ((this.token() || '') !== this.session) this.clear();
  }

  get(id) {
    this.ensureSession();
    if (!this.session || !id) return Promise.resolve('');
    if (typeof id !== 'string') return Promise.reject(new Error('图片标识无效'));
    const cached = this.entries.get(id);
    if (cached) {
      cached.lastUsed = ++this.clock;
      this.pruneLRU(id);
      return Promise.resolve(cached.url);
    }
    if (this.inflight.has(id)) return this.inflight.get(id);
    const session = this.session, generation = this.generation, controller = new AbortController();
    const current = () => this.generation === generation && this.session === session && (this.token() || '') === session;
    let timedOut = false, cancel;
    const aborted = new Promise((resolve, reject) => {
      cancel = () => reject(new DOMException('Aborted', 'AbortError'));
      controller.signal.addEventListener('abort', cancel, { once: true });
    });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
    this.controllers.set(id, controller);
    const pending = Promise.resolve().then(async () => {
      if (!current() || controller.signal.aborted) return '';
      const response = await Promise.race([this.fetchImpl.call(globalThis, this.path(id), {
        headers: { Authorization: `Bearer ${session}` }, cache: 'no-store', signal: controller.signal
      }), aborted]);
      if (!current()) return '';
      if (!response.ok) throw new Error('图片已不可访问');
      const blob = await Promise.race([response.blob(), aborted]);
      if (!current()) return '';
      const url = URL.createObjectURL(blob);
      this.entries.set(id, { url, session, bytes: blob.size, lastUsed: ++this.clock });
      // Do not revoke a URL before the get() caller has a chance to use it.
      // All pinned entries plus this one can temporarily exceed the limit.
      this.pruneLRU(id);
      return url;
    }).catch(error => {
      if (!current()) return '';
      if (error.name === 'AbortError') throw new Error(timedOut ? '图片读取超时，请稍后重试。' : '图片读取已暂停，请稍后重试。');
      if (error.message === '图片已不可访问') throw error;
      throw new Error('图片暂时无法读取，请检查网络后重试。');
    }).finally(() => {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', cancel);
      if (this.inflight.get(id) === pending) this.inflight.delete(id);
      if (this.controllers.get(id) === controller) this.controllers.delete(id);
    });
    // A clear before the fetch starts still needs a rejection observer on the
    // cancellation promise; no fetch/blob Promise.race has been installed yet.
    aborted.catch(() => {});
    this.inflight.set(id, pending);
    return pending;
  }

  retain(ids) {
    this.ensureSession();
    this.pins = new Set([...ids].filter(id => typeof id === 'string' && id));
    this.pruneLRU();
  }

  pruneLRU(protectId = '') {
    this.ensureSession();
    const candidates = [...this.entries].filter(([id]) => id !== protectId && !this.pins.has(id)).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    let bytes = [...this.entries.values()].reduce((total, entry) => total + (entry.bytes || 0), 0);
    for (const [id, entry] of candidates) {
      if (this.entries.size <= this.maxEntries && bytes <= this.maxBytes) break;
      bytes -= entry.bytes || 0;
      this.entries.delete(id);
      URL.revokeObjectURL(entry.url);
    }
  }

  clear() {
    this.generation++;
    this.session = this.token() || '';
    for (const controller of this.controllers.values()) controller.abort();
    for (const entry of this.entries.values()) URL.revokeObjectURL(entry.url);
    this.entries.clear(); this.inflight.clear(); this.controllers.clear(); this.pins.clear();
  }

  forget(id) {
    this.controllers.get(id)?.abort();
    const entry = this.entries.get(id);
    if (entry) URL.revokeObjectURL(entry.url);
    this.entries.delete(id); this.inflight.delete(id); this.controllers.delete(id);
  }
}
