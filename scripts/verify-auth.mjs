import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createQaReport, flushBrowserTasks, holdFirstResponse } from './qa-harness.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createApp } from '../server/app.mjs';

// Real HTTP, browser forms and isolated in-memory accounts; never contact the
// user's running service or use their stored session, account or database.
const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/auth');
const results = [], errors = [], contexts = new Set();
const report = await createQaReport(resolve(output, 'qa-auth.json'), { results, errors });
const password = 'Typair-auth-2026';
let app, browser, origin, fixture;

async function record(name, run) {
  report.setStep(name);
  const start = Date.now();
  const detail = await run();
  results.push({ name, passed: true, durationMs: Date.now() - start, ...(detail ? { detail } : {}) });
  await report.write('running', { origin });
  console.log(`PASS ${name}`);
}
async function client(viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN', reducedMotion: 'reduce' });
  contexts.add(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await page.locator('#brand-splash').waitFor({ state: 'detached' });
  await page.locator('#auth-form').waitFor();
  return page;
}
async function close(page) { const context = page.context(); await context.close(); contexts.delete(context); }
async function registerMode(page) { await page.locator('[data-action="auth-mode"][data-mode="register"]').click(); await page.locator('#confirm-password').waitFor(); }
async function loginMode(page) { await page.locator('.auth-footer [data-action="auth-mode"][data-mode="login"]').click(); await page.locator('#confirm-password').waitFor({ state: 'detached' }); }
async function fillLogin(page, username = fixture.user.username) {
  await page.getByLabel('账号', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
}
async function fillRegister(page, username) {
  await fillLogin(page, username);
  await page.getByLabel('昵称', { exact: true }).fill('界面验收用户');
  await page.getByLabel('确认密码', { exact: true }).fill(password);
}
async function ready(page) {
  await page.locator('#chat-search').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-connection-label][data-connected="true"]') !== null);
}
async function shot(page, name) { await page.screenshot({ path: resolve(output, `${name}.png`), fullPage: true }); }
async function geometry(page, mode, size) {
  const layout = await page.locator('.auth-page').evaluate(node => {
    const fields = [...node.querySelectorAll('input')].map(input => {
      const r = input.getBoundingClientRect();
      return { id: input.id, width: r.width, height: r.height, left: r.left, right: r.right };
    });
    const r = node.getBoundingClientRect(), button = node.querySelector('#auth-submit').getBoundingClientRect();
    return { pageWidth: document.documentElement.scrollWidth, viewport: innerWidth, width: node.clientWidth, scrollWidth: node.scrollWidth, left: r.left, right: r.right, button: { width: button.width, height: button.height, center: button.x + button.width / 2 }, fields };
  });
  assert.ok(layout.pageWidth <= layout.viewport + 1, `${mode} ${size}: 文档横向溢出`);
  assert.ok(layout.scrollWidth <= layout.width + 1, `${mode} ${size}: 表单横向溢出`);
  assert.ok(layout.button.height >= 44, `${mode}: 提交按钮的点击区域太小`);
  if (mode.startsWith('login')) {
    assert.equal(layout.button.width, layout.button.height, '登录按钮为圆形');
    assert.ok(Math.abs(layout.button.center - (layout.fields[0].left + layout.fields[0].right) / 2) < 1, '登录按钮应居中');
  } else {
    assert.ok(layout.button.width > layout.button.height * 3, '注册按钮保持通栏布局');
  }
  for (const field of layout.fields) {
    assert.ok(field.width > 120 && field.height >= 40, `${field.id}: 输入区域太小`);
    assert.ok(field.left >= layout.left - 1 && field.right <= layout.right + 1, `${field.id}: 输入框超出页面`);
  }
  // Scroll the real owning container, then hit-test the bottom action. A
  // footer existing in the DOM is insufficient when short viewports clip it.
  const footer = page.locator('.auth-footer button');
  await footer.scrollIntoViewIfNeeded();
  const reachable = await footer.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  assert.ok(reachable, `${mode} ${size}: 底部入口被遮挡或不可达`);
  return layout;
}

try {
  await mkdir(output, { recursive: true });
  app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${port}`;
  const response = await fetch(`${origin}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'auth_fixture', nickname: '登录验收用户', password }) });
  assert.equal(response.status, 201);
  fixture = (await response.json()).data;
  const { chromium, executablePath } = browserRuntime();
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });

  await record('登录展示圆形箭头，注册展示创建账号标题和居中的登录入口', async () => {
    const page = await client();
    assert.equal(await page.getByRole('tablist').count(), 0);
    assert.equal(await page.locator('#auth-form input').count(), 2);
    assert.equal(await page.locator('.auth-heading').textContent(), '欢迎回来');
    const login = page.getByRole('button', { name: '登录 Typair', exact: true });
    assert.equal(await login.locator('.auth-submit-label').count(), 0);
    assert.equal(await login.evaluate(button => getComputedStyle(button).borderRadius), '50%');
    assert.equal(await login.locator('svg').count(), 1);
    const emptyColor = await login.evaluate(button => getComputedStyle(button).backgroundColor);
    await fillLogin(page);
    await page.waitForFunction(color => getComputedStyle(document.querySelector('#auth-submit')).backgroundColor !== color, emptyColor);
    await page.locator('#password').blur();
    assert.equal(await page.locator('.auth-footer button').textContent(), '注册');
    assert.ok(await page.locator('.auth-brand img').evaluate(image => image.complete && image.naturalWidth > 0));
    await shot(page, '01-login');
    await registerMode(page);
    assert.equal(await page.locator('#auth-form input').count(), 4);
    assert.equal(await page.locator('.auth-heading').textContent(), '创建账号');
    const create = page.getByRole('button', { name: '创建账号', exact: true });
    assert.equal(await create.locator('.auth-submit-label').textContent(), '创建账号');
    assert.equal(await create.locator('svg').count(), 0);
    assert.deepEqual(await page.locator('#auth-form input').evaluateAll(inputs => inputs.map(input => input.placeholder)),
      ['输入账号', '怎么称呼你', '至少 8 位', '再次输入']);
    assert.equal(await page.locator('.auth-toolbar button').count(), 0);
    const footer = page.locator('.auth-footer');
    assert.equal(await footer.locator('span').textContent(), '已有账号？');
    assert.equal(await footer.evaluate(node => getComputedStyle(node).justifyContent), 'center');
    assert.equal(await page.locator('#confirm-password').getAttribute('required'), '');
    await shot(page, '02-register');
    await loginMode(page);
    assert.equal(await page.locator('#confirm-password').count(), 0);
    assert.equal(await page.locator('#brand-splash').count(), 0, '切换两模式不应再次播放启动动画');
    await close(page);
  });

  await record('必填项与账号格式由表单拦截，不发出无效认证请求', async () => {
    const page = await client();
    let posts = 0;
    page.on('request', request => { if (request.method() === 'POST' && /\/api\/auth\/(login|register)$/.test(request.url())) posts++; });
    await page.locator('#auth-submit').click();
    assert.equal(await page.locator('#username').evaluate(input => input.validity.valueMissing), true);
    await fillLogin(page, 'bad account');
    await page.locator('#auth-submit').click();
    assert.equal(await page.locator('#username').evaluate(input => input.validity.patternMismatch), true);
    await registerMode(page);
    await fillRegister(page, 'valid_account');
    await page.locator('#nickname').fill('');
    await page.locator('#auth-submit').click();
    assert.equal(await page.locator('#nickname').evaluate(input => input.validity.valueMissing), true);
    await flushBrowserTasks(page);
    assert.equal(posts, 0);
    await close(page);
  });

  await record('两次密码不一致时无 POST、聚焦确认栏，修改后清除错误', async () => {
    const page = await client(); await registerMode(page);
    let posts = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/auth/register')) posts++; });
    await fillRegister(page, 'auth_mismatch');
    await page.locator('#confirm-password').fill('A-different-password');
    await page.locator('#auth-submit').click();
    assert.match(await page.locator('#auth-error').textContent(), /不一致/);
    assert.equal(await page.locator('#confirm-password').getAttribute('aria-invalid'), 'true');
    assert.ok(await page.locator('#confirm-password').evaluate(input => document.activeElement === input));
    await flushBrowserTasks(page); assert.equal(posts, 0);
    await page.locator('#confirm-password').fill(password);
    assert.equal(await page.locator('#auth-error').textContent(), '');
    assert.equal(await page.locator('#confirm-password').getAttribute('aria-invalid'), null);
    await close(page);
  });

  await record('密码显隐保持原输入节点、值、焦点和插入位置', async () => {
    const page = await client(); await registerMode(page);
    for (const [id, label] of [['password', '密码'], ['confirm-password', '确认密码']]) {
      const input = page.locator(`#${id}`), toggle = page.locator(`[data-action="toggle-auth-password"][data-target="${id}"]`);
      await input.fill('abcdefgh123');
      await input.evaluate(node => { window.__authInput = node; node.focus(); node.setSelectionRange(3, 6); });
      await toggle.click();
      assert.equal(await input.getAttribute('type'), 'text');
      assert.equal(await toggle.getAttribute('aria-label'), `隐藏${label}`);
      assert.deepEqual(await input.evaluate(node => ({ same: window.__authInput === node, focused: document.activeElement === node, start: node.selectionStart, end: node.selectionEnd })), { same: true, focused: true, start: 3, end: 6 });
      await page.keyboard.type('X');
      assert.equal(await input.inputValue(), 'abcXgh123');
      await toggle.click();
      assert.equal(await input.getAttribute('type'), 'password');
      assert.equal(await toggle.getAttribute('aria-label'), `显示${label}`);
      assert.equal(await input.inputValue(), 'abcXgh123');
      assert.equal(await input.evaluate(node => node.selectionStart), 4);
    }
    await close(page);
  });

  await record('登录与注册往返清除密码及错误，原页面切换可操作', async () => {
    const page = await client(); await fillLogin(page);
    await registerMode(page);
    assert.equal(await page.locator('#password').inputValue(), '');
    await fillRegister(page, 'auth_clear');
    await page.locator('#confirm-password').fill('mismatch-password'); await page.locator('#auth-submit').click();
    await loginMode(page);
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.equal(await page.locator('#auth-error').textContent(), '');
    await registerMode(page);
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.equal(await page.locator('#confirm-password').inputValue(), '');
    await close(page);
  });

  await record('真实登录成功并保留既有 sessionStorage 凭据标识，刷新恢复账号', async () => {
    const page = await client(); await fillLogin(page);
    const responsePromise = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/auth/login'));
    await page.locator('#auth-submit').click();
    assert.equal((await responsePromise).status(), 200);
    await ready(page);
    const token = await page.evaluate(() => sessionStorage.getItem('chat-ing:single:token'));
    assert.ok(token);
    await page.reload(); await ready(page);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('chat-ing:single:token')), token);
    assert.equal(await page.locator('#auth-form').count(), 0);
    await close(page);
  });

  await record('注册真实创建账号并进入主界面，忙碌期间禁止重复请求或切换', async () => {
    const page = await client(); await registerMode(page); await fillRegister(page, 'auth_created');
    const held = await holdFirstResponse(page, '**/api/auth/register');
    let posts = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/auth/register')) posts++; });
    try {
      await page.locator('#auth-submit').click();
      const response = await held.held();
      assert.equal(response.status, 201);
      const payload = held.request.postDataJSON();
      assert.deepEqual(Object.keys(payload).sort(), ['nickname', 'password', 'username'], '确认密码仅用于本地校验');
      assert.equal(await page.locator('#auth-form').getAttribute('aria-busy'), 'true');
      assert.equal(await page.locator('#auth-submit').isDisabled(), true);
      for (const button of await page.locator('[data-action="auth-mode"]').all()) assert.equal(await button.isDisabled(), true);
      assert.ok(await page.locator('#password').evaluate(input => input.readOnly));
      await page.locator('#auth-form').evaluate(form => { form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true })); form.requestSubmit(); });
      await flushBrowserTasks(page); assert.equal(posts, 1);
      await held.release(); await ready(page);
      const token = await page.evaluate(() => sessionStorage.getItem('chat-ing:single:token'));
      const me = await fetch(`${origin}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal((await me.json()).data.username, 'auth_created');
    } finally { await held.dispose(); await close(page); }
  });

  await record('登录失败保留字段、恢复可操作状态且能重试成功', async () => {
    const page = await client(); await fillLogin(page);
    let first = true, posts = 0, release, requested;
    const gate = new Promise(resolveGate => { release = resolveGate; });
    const entered = new Promise(resolveEntered => { requested = resolveEntered; });
    const handler = async route => {
      posts++;
      if (first) {
        first = false; requested(); await gate;
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: '服务暂不可用，请稍后再试' } }) });
      }
      else await route.continue();
    };
    await page.route('**/api/auth/login', handler);
    try {
      await page.locator('#auth-submit').click(); await entered;
      assert.equal(await page.locator('#auth-submit').isDisabled(), true);
      assert.equal(await page.locator('.auth-footer button').isDisabled(), true);
      await page.locator('#auth-form').evaluate(form => form.requestSubmit());
      await flushBrowserTasks(page); assert.equal(posts, 1);
      release();
      await page.waitForFunction(() => document.querySelector('#auth-error')?.textContent.includes('暂不可用'));
      await page.waitForFunction(() => !document.querySelector('#auth-submit')?.disabled);
      assert.equal(await page.locator('#username').inputValue(), fixture.user.username);
      assert.equal(await page.locator('#password').inputValue(), password);
      assert.equal(await page.locator('#password').evaluate(input => input.readOnly), false);
      assert.equal(await page.locator('.auth-footer button').isEnabled(), true);
      assert.equal(await page.locator('#auth-form').getAttribute('aria-busy'), null);
      await page.locator('#auth-submit').click(); await ready(page);
      assert.equal(posts, 2);
    } finally { release(); await page.unroute('**/api/auth/login', handler); await close(page); }
  });

  await record('窄屏、高屏、平板、桌面及键盘短视口均无横向溢出，底部入口可达', async () => {
    const viewports = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }, { width: 390, height: 420 }];
    const layouts = [];
    for (const viewport of viewports) {
      const page = await client(viewport), size = `${viewport.width}x${viewport.height}`;
      for (const mode of ['login', 'register']) {
        if (mode === 'register') await registerMode(page);
        const layout = await geometry(page, mode, size); layouts.push({ size, mode, fields: layout.fields.length });
        await shot(page, `${mode}-${size}`);
      }
      await close(page);
    }
    return { layouts };
  });

  await record('长错误与 200% 字号仍换行且底部可操作', async () => {
    const page = await client({ width: 320, height: 568 });
    const message = '连接暂时不可用，请检查网络后重试。'.repeat(8) + 'VeryLongUnbrokenServerError'.repeat(12);
    await page.route('**/api/auth/login', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message } }) }));
    await fillLogin(page); await page.locator('#auth-submit').click();
    await page.waitForFunction(text => document.querySelector('#auth-error')?.textContent === text, message);
    await geometry(page, 'login-long-error', '320x568');
    await page.addStyleTag({ content: '.auth-page input, .auth-page button, .auth-error { font-size: 200% !important; }' });
    await geometry(page, 'login-large-text-and-error', '320x568');
    await shot(page, '03-large-text-long-error');
    await registerMode(page);
    await geometry(page, 'register-large-text', '320x568');
    await close(page);
  });

  await record('浏览器无未处理 JavaScript 异常', async () => assert.deepEqual(errors, []));
} catch (error) {
  results.push({ name: report.currentStep, passed: false, error: error.stack });
  for (const [index, context] of [...contexts].entries()) {
    const page = context.pages()[0];
    if (page) await shot(page, `failure-${index}`).catch(() => {});
  }
  console.error(error); process.exitCode = 1;
} finally {
  const cleanup = await Promise.allSettled([...contexts].map(context => context.close()));
  cleanup.push(...await Promise.allSettled([browser?.close(), app?.close()]));
  for (const result of cleanup) if (result.status === 'rejected') {
    results.push({ name: '清理本轮隔离资源', passed: false, error: result.reason?.stack || String(result.reason) }); process.exitCode = 1;
  }
  report.complete();
  await report.write(process.exitCode ? 'failed' : 'passed', { origin, screenshots: ['01-login.png', '02-register.png'], limitations: ['网页短视口模拟键盘占用空间；真实系统键盘与 HarmonyOS 原生界面由独立真机验证覆盖。'] });
}
