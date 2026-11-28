import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { flushBrowserTasks, holdFirstResponse, withTimeout } from './qa-harness.mjs';

// Isolate Playwright's interception lifecycle from product rendering. This
// diagnostic uses only health requests and an in-memory service on a random port.
const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/route-lifecycle');
await mkdir(output, { recursive: true });
const results = [];
let app, browser;
try {
  app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1');
  const origin = `http://127.0.0.1:${port}`;
  const { chromium, executablePath } = browserRuntime();
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });
  const page = await browser.newPage();
  await page.goto(`${origin}/api/health`);
  const pattern = /\/api\/health\?qa=/;
  for (let iteration = 0; iteration < 25; iteration++) {
    let release, resolveHeld, resolveDone;
    const held = new Promise(resolve => { resolveHeld = resolve; });
    const done = new Promise(resolve => { resolveDone = resolve; });
    const handler = async route => {
      try {
        const response = await route.fetch();
        await new Promise(resolve => { release = resolve; resolveHeld(); });
        await route.fulfill({ response });
        resolveDone({});
      } catch (error) { resolveDone({ error: error.message }); }
    };
    await page.route(pattern, handler);
    await page.evaluate(iteration => { window.__legacy = fetch(`/api/health?qa=${iteration}`).then(r => r.json()).catch(error => ({ error: error.message })); }, iteration);
    await withTimeout(held, '旧路由未拦截');
    // Exercise the precise old cleanup order: release followed by unroute,
    // without awaiting completion of the async handler.
    release();
    await page.unroute(pattern, handler);
    const result = await withTimeout(done, '旧路由清理未结束');
    results.push({ mode: 'legacy-cleanup', iteration, ...result });
    await page.evaluate(() => window.__legacy);
  }
  for (let iteration = 0; iteration < 25; iteration++) {
    const delayed = await holdFirstResponse(page, pattern);
    try {
      await page.evaluate(iteration => { window.__requests = [fetch(`/api/health?qa=held-${iteration}`).then(r => r.json())]; }, iteration);
      const snapshot = await delayed.held();
      assert.equal(JSON.parse(snapshot.body.toString()).data.ok, true);
      const second = await page.evaluate(iteration => fetch(`/api/health?qa=passing-${iteration}`).then(r => r.json()), iteration);
      assert.equal(second.data.ok, true, '后来的请求必须继续，不覆盖第一条释放器');
      // dispose is also the error-path cleanup: it must release, await the
      // handler and remove interception without dropping the first response.
    } finally { await delayed.dispose(); }
    await flushBrowserTasks(page);
    const first = await page.evaluate(() => Promise.all(window.__requests));
    assert.equal(first[0].data.ok, true);
    results.push({ mode: 'settled-cleanup-with-overlap', iteration, passed: true });
  }
  const legacyErrors = results.filter(result => result.error);
  console.log(JSON.stringify({ legacyErrorCount: legacyErrors.length, legacyFirstError: legacyErrors[0]?.error, settledPasses: results.filter(result => result.passed).length }, null, 2));
} catch (error) {
  results.push({ mode: 'diagnostic', error: error.stack }); process.exitCode = 1; console.error(error);
} finally {
  await browser?.close(); await app?.close();
  await writeFile(resolve(output, 'route-lifecycle.json'), JSON.stringify({ testedAt: new Date().toISOString(), results }, null, 2));
}
