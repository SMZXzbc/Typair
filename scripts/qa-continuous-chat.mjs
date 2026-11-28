import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createQaReport, flushBrowserTasks, withTimeout } from './qa-harness.mjs';

const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/continuous-chat');
const results = [], errors = [], contexts = [];
const report = await createQaReport(resolve(output, 'qa-continuous-chat.json'), { results, errors });
let app, browser, origin, a, b;
async function api(path, token, body) {
  const response = await fetch(`${origin}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body ===undefined ? undefined : JSON.stringify(body) });
  const json = await response.json(); assert.ok(response.ok, JSON.stringify(json)); return json.data;
}
async function record(name, run) {
  report.setStep(name); const start = Date.now(); await run();
  results.push({ name, passed: true, durationMs: Date.now() - start }); await report.write('running', { origin }); console.log(`PASS ${name}`);
}
async function client(account) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN', reducedMotion: 'reduce' });
  contexts.push(context); const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.getByLabel('账号', { exact: true }).fill(account.user.username); await page.getByLabel('密码', { exact: true }).fill('Continuous-2026');
  await page.locator('#auth-submit').click(); await page.locator('#chat-search').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-connection-label][data-connected="true"]') !== null);
  return page;
}
const input = page => page.getByLabel('实时输入', { exact: true });
const send = page => page.getByRole('button', { name: '发送', exact: true });
async function status(page, text) { await page.waitForFunction(text => document.querySelector('#self-status')?.textContent.includes(text), text); }
async function open(page, id) {
  if (await page.locator('[data-action="back-home"]').count()) await page.locator('[data-action="back-home"]').click();
  await page.locator(`[data-action="open-conversation"][data-id="${id}"]`).click(); await input(page).waitFor();
}
try {
  await mkdir(output, { recursive: true }); app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1'); origin = `http://127.0.0.1:${port}`;
  const { chromium, executablePath } = browserRuntime(); browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });
  const accountA = await api('/auth/register', '', { username: 'continuous_a', nickname: '连续操作甲', password: 'Continuous-2026' });
  const accountB = await api('/auth/register', '', { username: 'continuous_b', nickname: '连续操作乙', password: 'Continuous-2026' });
  const request = await api('/friends/requests', accountA.token, { userId: accountB.user.id });
  await api(`/friends/requests/${request.id}/accept`, accountB.token, {});
  const friend = await api('/conversations/friend', accountA.token, { userId: accountB.user.id });
  const room = await api('/rooms', accountA.token, {privacyVersion:1,});
  const messagePattern = new RegExp(`/api/conversations/${friend.id}/messages$`);
  const history = () => api(`/conversations/${friend.id}/messages`, accountA.token);
  a = await client(accountA); b = await client(accountB); await open(a, friend.id); await open(b, friend.id);
  await record('发送前网络失败保留原稿，重试复用同一消息ID且仅入库一条', async () => {
    const attempts = [];
    const handler = async route => { attempts.push(route.request().postDataJSON()); if (attempts.length === 1) await route.abort('failed'); else await route.continue(); };
    await a.route(messagePattern, handler);
    try {
      await input(a).fill('网络失败后同一次重试'); await send(a).click(); await status(a, '发送失败');
      assert.equal(await input(a).inputValue(), '网络失败后同一次重试'); assert.ok(!(await send(a).isDisabled()));
      await send(a).click(); await status(a, '已说完');
      assert.equal(attempts.length, 2); assert.equal(attempts[0].clientMessageId, attempts[1].clientMessageId);
      assert.equal((await history()).messages.filter(message => message.text === '网络失败后同一次重试').length, 1);
    } finally { await a.unroute(messagePattern, handler); }
  });
  await record('失败后编辑文本开启新的消息ID，旧尝试不污染新消息', async () => {
    const attempts = [];
    const handler = async route => { attempts.push(route.request().postDataJSON()); if (attempts.length === 1) await route.abort('failed'); else await route.continue(); };
    await a.route(messagePattern, handler);
    try {
      await input(a).fill('失败后准备编辑'); await send(a).click(); await status(a, '发送失败');
      await input(a).fill('已经编辑为新的内容'); await send(a).click(); await status(a, '已说完');
      assert.equal(attempts.length, 2); assert.notEqual(attempts[0].clientMessageId, attempts[1].clientMessageId);
      const rows = (await history()).messages;
      assert.equal(rows.filter(message => message.text === '失败后准备编辑').length, 0);
      assert.equal(rows.filter(message => message.text === '已经编辑为新的内容').length, 1);
    } finally { await a.unroute(messagePattern, handler); }
  });
  await record('SSE已确认后HTTP确认丢失，发送状态不倒退且不能重复提交', async () => {
    let done; const finished = new Promise(resolve => { done = resolve; });
    const handler = async route => {
      try { await route.fetch(); await route.abort('failed'); done({}); }
      catch (error) { done({ error }); }
    };
    await a.route(messagePattern, handler);
    try {
      await input(a).fill('SSE先确认的正式消息'); await send(a).click();
      const outcome = await withTimeout(finished, '丢失HTTP确认的路由没有完成'); if (outcome.error) throw outcome.error;
      await status(a, '已说完'); await flushBrowserTasks(a); await status(a, '已说完');
      assert.equal(await input(a).inputValue(), 'SSE先确认的正式消息'); assert.ok(await send(a).isDisabled());
      assert.equal((await history()).messages.filter(message => message.text === 'SSE先确认的正式消息').length, 1);
    } finally { await a.unroute(messagePattern, handler); }
  });
  await record('同步重复点击发送只产生一条正式消息', async () => {
    await input(a).fill('快速连续点击也只发送一次');
    await a.locator('#send-button').evaluate(button => { button.click(); button.click(); button.click(); });
    await status(a, '已说完');
    assert.equal((await history()).messages.filter(message => message.text === '快速连续点击也只发送一次').length, 1);
  });
  await record('发送请求在途切换会话，迟到确认不覆盖另一会话正在编辑的草稿', async () => {
    let release, held, done;
    const gate = new Promise(resolve => { release = resolve; });
    const entered = new Promise(resolve => { held = resolve; });
    const finished = new Promise(resolve => { done = resolve; });
    const handler = async route => {
      try { held(); await gate; await route.continue(); done({}); }
      catch (error) { done({ error }); }
    };
    await a.route(messagePattern, handler);
    try {
      await input(a).fill('旧会话在途消息'); await send(a).click(); await withTimeout(entered, '发送请求没有被拦截');
      await open(a, room.id); await input(a).fill('新会话尚未发送的私密草稿');
      release(); const outcome = await withTimeout(finished, '在途发送未释放'); if (outcome.error) throw outcome.error;
      await b.waitForFunction(() => document.querySelector('#peer-text')?.textContent === '旧会话在途消息');
      await flushBrowserTasks(a);
      assert.equal(await input(a).inputValue(), '新会话尚未发送的私密草稿'); await status(a, '正在输入');
      assert.equal((await api(`/conversations/${room.id}/messages`, accountA.token)).messages.length, 0);
      await open(a, friend.id); await status(a, '已说完'); assert.equal(await input(a).inputValue(), '旧会话在途消息');
    } finally { release(); await withTimeout(finished, '清理在途发送超时'); await a.unroute(messagePattern, handler); }
  });
  await record('连续失败与切换过程无未处理的浏览器异常', async () => assert.deepEqual(errors, []));
  await a.screenshot({ path: resolve(output, 'continuous-chat-final.png'), fullPage: true });
} catch (error) {
  results.push({ name: report.currentStep, passed: false, error: error.stack }); process.exitCode = 1; console.error(error);
  for (const [page, name] of [[a, 'a'], [b, 'b']]) if (page) await page.screenshot({ path: resolve(output, `failure-${name}.png`), fullPage: true }).catch(() => {});
} finally {
  const cleanup = await Promise.allSettled(contexts.map(context => context.close()));
  cleanup.push(...await Promise.allSettled([browser?.close(), app?.close()]));
  for (const result of cleanup) if (result.status === 'rejected') { results.push({ name: '清理隔离资源', passed: false, error: String(result.reason) }); process.exitCode = 1; }
  report.complete(); await report.write(process.exitCode ? 'failed' : 'passed', { origin });
}
