import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

// Write a new running report before launching services/browsers. An initialization
// failure must never leave an older successful run looking like the latest one.
export async function createQaReport(path, { results, errors, startedAt = new Date().toISOString() }) {
  let phase = 'initializing';
  let currentStep = '初始化隔离服务和浏览器';
  async function write(status, extra = {}) {
    await mkdir(dirname(path), { recursive: true });
    const report = { startedAt, testedAt: new Date().toISOString(), finishedAt: status === 'running' ? null : new Date().toISOString(), status, phase, currentStep, isolatedDatabase: true, results, errors, ...extra };
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(report, null, 2));
    await rename(temporary, path);
  }
  await write('running');
  return {
    write,
    setStep(name) { currentStep = name; phase = 'executing'; },
    get currentStep() { return currentStep; },
    complete() { phase = 'completed'; }
  };
}

export async function withTimeout(promise, message, timeout = 12000) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeout); })]); }
  finally { clearTimeout(timer); }
}

// Hold exactly one real snapshot. Later matching requests continue normally.
// Every route handler is settled before it is removed, including on assertion
// failure. Per-request gates prevent one refresh from stealing another's release.
export async function holdFirstResponse(page, pattern) {
  let selected = false, request, releaseGate, resolveHeld, resolveFinished;
  const continuing = new Set(), continuationErrors = [];
  const gate = new Promise(resolve => { releaseGate = resolve; });
  const held = new Promise(resolve => { resolveHeld = resolve; });
  const finished = new Promise(resolve => { resolveFinished = resolve; });
  const handler = async route => {
    if (selected) {
      const pending = route.continue(); continuing.add(pending);
      try { await pending; }
      catch (error) { continuationErrors.push(error); }
      finally { continuing.delete(pending); }
      return;
    }
    selected = true;
    request = route.request();
    try {
      const response = await route.fetch({ timeout: 12000 });
      const body = await response.body();
      resolveHeld({ request, status: response.status(), body });
      await gate;
      await route.fulfill({ response, body });
      resolveFinished({});
    } catch (error) {
      // Forward through the awaited result, instead of creating an unhandled
      // rejection in Playwright's event callback. The test still fails on error.
      resolveHeld({ error });
      resolveFinished({ error });
    }
  };
  await page.route(pattern, handler);
  async function awaitFinished() {
    const result = await withTimeout(finished, '延迟路由没有结束', 15000);
    if (result.error) throw result.error;
  }
  return {
    get request() { return request; },
    async held() {
      const result = await withTimeout(held, '请求没有进入延迟路由', 15000);
      if (result.error) throw result.error;
      return result;
    },
    async release() {
      releaseGate();
      await awaitFinished();
    },
    async dispose() {
      releaseGate();
      try { if (selected) await awaitFinished(); }
      finally {
        while (continuing.size) await Promise.allSettled([...continuing]);
        await page.unroute(pattern, handler);
        if (continuationErrors.length) throw continuationErrors[0];
      }
    }
  };
}

export async function flushBrowserTasks(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
