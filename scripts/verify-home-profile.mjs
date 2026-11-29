import { chatNavigate } from './chat-navigation-qa.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { browserRuntime } from './browser-runtime.mjs';
import { editProfileFields } from './profile-qa.mjs';
import { createQaReport, flushBrowserTasks } from './qa-harness.mjs';

// Each run owns an in-memory server and disposable browser accounts. Never use
// an already running server or any of the user's phone credentials/data.
const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/home-profile');
const results = [], errors = [], geometry = [], contexts = [];
const report = await createQaReport(resolve(output, 'qa-home-profile.json'), { results, errors });
const password = 'Home-profile-2026';
let app, browser, origin, a, b, accountA, accountB, accountC, friendChat, roomCode;
const action = (page, value) => page.locator(`[data-action="${value}"]`);
const social = (page, value) => page.locator(`[data-social-action="${value}"]`);
const menu = page => page.locator('#home-actions-menu');
async function api(path, account, body) {
  const response = await fetch(`${origin}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(account ? { Authorization: `Bearer ${account.token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await response.json(); assert.ok(response.ok, `${path}: ${JSON.stringify(json)}`); return json.data;
}
async function record(name, run) {
  report.setStep(name); const started = Date.now();
  await run(); results.push({ name, passed: true, durationMs: Date.now() - started });
  await report.write('running', { origin, geometry }); console.log(`PASS ${name}`);
}
async function client(account, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: true, locale: 'zh-CN', reducedMotion: 'reduce' });
  contexts.push(context);
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({token}) => {
    sessionStorage.setItem('chat-ing:single:token', token);
  }, { token: account.token });
  await page.goto(origin); await page.locator('#brand-splash').waitFor({ state: 'detached' });
  await homeReady(page); return page;
}
async function homeReady(page) {
  await page.locator('#chat-search').waitFor();
  await page.locator('[data-connection-label][data-connected="true"]').waitFor();
}
async function shot(page, name) {
  if (await page.locator('#toast').count()) await page.locator('#toast').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  await flushBrowserTasks(page);
  await page.screenshot({ path: resolve(output, `${name}.png`), fullPage: true });
}
async function ownProfile(page) {
  await page.getByRole('button', { name: '查看我的个人主页', exact: true }).click();
  await social(page, 'edit-profile').waitFor();
}
async function backHome(page) {
  if (await page.locator('#draft-input,#history-surface').count()) await chatNavigate(page, 'back-home');
  else if (await social(page, 'back').count()) await social(page, 'back').click();
  await action(page, 'tab').filter({ hasText: '消息' }).click();
  await homeReady(page);
}
async function openMenu(page) {
  await action(page, 'open-actions').click(); await menu(page).waitFor();
}
async function menuAction(page, value) {
  await openMenu(page); await menu(page).locator(`[data-action="${value}"]`).click();
  await menu(page).waitFor({ state: 'detached' });
}
async function inBounds(page, name) {
  const layout = await page.evaluate(() => {
    const device = document.querySelector('.device').getBoundingClientRect();
    const app = document.querySelector('#app');
    const selectors = ['.identity-topbar', '.messages-search', '.conversation', '#home-actions-menu', '.profile-page', '.profile-card', '.profile-identity', '.profile-menu', '.profile-menu-row'];
    const bounds = selectors.flatMap(selector => [...document.querySelectorAll(selector)].map(node => {
      const r = node.getBoundingClientRect(); return { selector, x: r.x, right: r.right, width: r.width };
    }));
    return { viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth, appWidth: app.clientWidth, appScrollWidth: app.scrollWidth, device: { x: device.x, right: device.right }, bounds };
  });
  geometry.push({ name, ...layout });
  assert.ok(layout.documentWidth <= layout.viewport.width + 1, `${name}: document has horizontal overflow`);
  assert.ok(layout.appScrollWidth <= layout.appWidth + 1, `${name}: app has horizontal overflow`);
  for (const box of layout.bounds) assert.ok(box.width > 0 && box.x >= layout.device.x - 1 && box.right <= layout.device.right + 1, `${name}: ${JSON.stringify(box)}`);
}

try {
  await mkdir(output, { recursive: true });
  const { createApp } = await import('../server/app.mjs');
  app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0, '127.0.0.1'); origin = `http://127.0.0.1:${port}`;
  const { chromium, executablePath } = browserRuntime();
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });
  accountA = await api('/auth/register', null, { username: 'home_moon', nickname: '小月', password });
  accountB = await api('/auth/register', null, { username: 'home_cloud', nickname: '云朵', password });
  accountC = await api('/auth/register', null, { username: 'home_leaf', nickname: '小叶', password });
  const request = await api('/friends/requests', accountA, { userId: accountB.user.id });
  await api(`/friends/requests/${request.id}/accept`, accountB, {});
  friendChat = await api('/conversations/friend', accountA, { userId: accountB.user.id });
  await api(`/conversations/${friendChat.id}/messages`, accountB, { text: '今天也想听你慢慢说。', clientMessageId: 'home-profile-fixture' });
  a = await client(accountA); b = await client(accountB);

  await record('消息页精简为头像、在线状态、加号、搜索与真实会话', async () => {
    assert.equal(await a.locator('.my-identity').count(), 1);
    assert.equal(await a.locator('.my-identity [data-connection-label]').textContent(), '在线');
    assert.equal(await action(a, 'open-actions').count(), 1);
    assert.equal(await action(a, 'create-room').count(), 0, '创建房间应只在打开加号菜单后出现');
    assert.equal(await action(a, 'join-room').count(), 0);
    assert.equal(await a.locator('.action-grid,.action-card,.connection-bar,.list-caption,.caption-badge').count(), 0);
    assert.equal(await a.locator('#chat-search').getAttribute('placeholder'), '搜索聊天名称');
    await a.locator(`[data-action="open-conversation"][data-id="${friendChat.id}"]`).waitFor();
    const round = await a.locator('.my-identity .avatar').evaluate(node => {
      const r = node.getBoundingClientRect(); return Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) >= r.width / 2;
    }); assert.ok(round);
    await inBounds(a, 'home-390'); await shot(a, '01-home');
  });
  await record('加号为右上锚定白菜单，菜单外点击关闭并归还焦点', async () => {
    await openMenu(a);
    assert.deepEqual(await menu(a).getByRole('menuitem').allTextContents(), ['创建双人房间', '搜索房间', '添加好友']);
    assert.equal(await action(a, 'open-actions').getAttribute('aria-expanded'), 'true');
    const anchor = await action(a, 'open-actions').boundingBox(), box = await menu(a).boundingBox();
    assert.ok(box.y >= anchor.y + anchor.height && box.y - anchor.y - anchor.height <= 14, '菜单应锚定在加号下方');
    assert.ok(Math.abs(box.x + box.width - anchor.x - anchor.width) <= 3, '菜单右端应与加号对齐');
    await inBounds(a, 'menu-390'); await shot(a, '02-plus-menu');
    await a.locator('.home-menu-overlay').click({ position: { x: 3, y: 350 } });
    await menu(a).waitFor({ state: 'detached' });
    assert.equal(await action(a, 'open-actions').getAttribute('aria-expanded'), 'false');
    assert.ok(await action(a, 'open-actions').evaluate(node => document.activeElement === node));
  });
  await record('菜单键盘箭头、首尾跳转、Tab环绕与Escape返回焦点', async () => {
    await action(a, 'open-actions').focus(); await a.keyboard.press('Enter'); await menu(a).waitFor();
    await a.waitForFunction(() => document.activeElement?.dataset.action === 'create-room');
    for (const [key, expected] of [['ArrowDown', 'join-room'], ['End', 'find-friend'], ['Home', 'create-room'], ['Shift+Tab', 'find-friend'], ['Tab', 'create-room'], ['ArrowUp', 'find-friend']]) {
      await a.keyboard.press(key); assert.equal(await a.evaluate(() => document.activeElement?.dataset.action), expected);
    }
    await a.keyboard.press('Escape'); await menu(a).waitFor({ state: 'detached' });
    assert.ok(await action(a, 'open-actions').evaluate(node => document.activeElement === node));
  });
  await record('添加好友仅在提交时按完整 Typair ID 精确查找', async () => {
    await menuAction(a, 'find-friend');
    const input = a.getByLabel('完整 Typair ID', { exact: true });
    const search = a.locator('#find-form').getByRole('button', { name: '搜索' });
    const results = a.locator('#user-results');
    const queries = [];
    const observe = request => { const url = new URL(request.url()); if (url.pathname === '/api/users') queries.push(url.searchParams.get('query')); };
    a.on('request', observe);
    await input.fill(accountC.user.username[0]);
    await a.waitForTimeout(400);
    assert.deepEqual(queries, []);
    assert.equal(await results.locator('.request-row').count(), 0);
    await search.click();
    await results.getByText('未找到该 Typair ID。').waitFor();
    await input.fill(accountC.user.nickname);
    await search.click();
    await results.getByText('未找到该 Typair ID。').waitFor();
    await input.fill(accountC.user.username);
    assert.equal(await results.textContent(), '');
    await search.click();
    await results.locator(`[data-action="request-friend"][data-id="${accountC.user.id}"]`).waitFor();
    assert.equal(await results.locator('.request-row').count(), 1);
    assert.deepEqual(queries, [accountC.user.username[0], accountC.user.nickname, accountC.user.username]);
    await input.fill(accountC.user.username.slice(0, -1));
    assert.equal(await results.locator('.request-row').count(), 0);
    a.off('request', observe);
    await action(a, 'close-modal').first().click(); await homeReady(a);
  });
  await record('通过加号真实创建房间，另一客户端通过邀请码加入', async () => {
    await menuAction(a, 'create-room');
    await a.locator('#create-room-form button[type="submit"]').click();
    roomCode = (await a.locator('.invite-code').textContent()).trim(); assert.match(roomCode, /^\d{6}$/);
    await action(a, 'close-modal').first().click();
    await menuAction(b, 'join-room');
    await b.getByLabel('6 位邀请码', { exact: true }).fill(roomCode);
    await b.getByRole('button', { name: '申请加入', exact: false }).click();
    await action(a, 'accept-room-request').click();
    await a.getByLabel('实时输入', { exact: true }).waitFor();
    await b.getByLabel('实时输入', { exact: true }).waitFor();
    await a.getByRole('button',{name:'返回上一级'}).click();
    await action(a, 'end-room').click();
    await homeReady(a); await homeReady(b);
  });
  await record('消息页只按会话显示名筛选，聊天始终只出现一次', async () => {
    await a.locator('#chat-search').fill('慢慢说');
    await a.getByText('没有匹配的聊天',{exact:true}).waitFor();
    await a.locator('#chat-search').fill('云');
    assert.equal(await action(a,'open-conversation').count(),1);
    assert.equal(await action(a,'open-conversation').getAttribute('data-id'),friendChat.id);
    await a.locator('#chat-search').fill(''); await homeReady(a);
    assert.equal(await action(a, 'create-room').count(), 0);
  });
  await record('头像进入封面加资料卡个人主页，各原有管理入口保留', async () => {
    await ownProfile(a);
    assert.equal(await social(a, 'edit-profile').count(), 1);
    assert.equal(await social(a, 'profile-more').count(), 0);
    for (const value of ['set-status','topics']) assert.equal(await social(a, value).count(),0);
    assert.equal(await a.locator('.chat-calendar').count(),1);
    assert.equal(await social(a, 'settings').count(), 0);
    assert.equal(await a.locator('.profile-cover').count(), 1);
    await inBounds(a, 'profile-390'); await shot(a, '03-profile');
  });
  await record('个人资料保存和日历保持可用，返回首页展示真实网络在线状态', async () => {
    await social(a, 'edit-profile').click();
    await editProfileFields(a, 'identity', { nickname: '小月同学', bio: '每一句，都值得被认真听见。' });
    await a.locator('[data-social-form="profile"] button[type="submit"]').click();
    await a.locator('#social-modal-root').waitFor({ state: 'detached' });
    assert.equal((await api(`/social/profiles/${accountA.user.id}`, accountA)).user.nickname, '小月同学');
    assert.equal((await api(`/social/profiles/${accountA.user.id}`, accountA)).chatCalendar.scope,'self');
    await backHome(a);
    assert.equal(await a.locator('.my-identity [data-connection-label]').textContent(), '在线');
    assert.equal(await a.locator('.my-identity strong').textContent(), '小月同学');
  });
  await record('聊天日历、设置和返回消息页保持可用，旧入口已移除', async () => {
    await ownProfile(a); await a.locator('[data-social-action="calendar-range"][data-range="year"]').click();
    assert.ok(await a.locator('.calendar-week').count() >= 53);
    assert.equal(await social(a, 'author-feed').count(),0); assert.equal(await social(a, 'notifications').count(),0);
    await action(a, 'open-settings').click();
    await a.getByRole('heading', { name: '设置', exact: true }).waitFor();
    await a.getByRole('button', { name: '关于 Typair' }).waitFor();
    await a.getByRole('button', { name: '返回我的主页' }).click();
    await backHome(a); assert.equal(await action(a, 'create-room').count(), 0);
  });
  await record('断网与恢复更新同一顶部在线状态，不添加重复状态栏', async () => {
    await a.context().setOffline(true);
    await a.locator('.my-identity [data-connection-label][data-connected="false"]').waitFor();
    assert.equal(await a.locator('.connection-bar').count(), 0);
    await a.context().setOffline(false);
    await a.locator('.my-identity [data-connection-label][data-connected="true"]').waitFor();
    assert.equal(await a.locator('#brand-splash').count(), 0);
    assert.equal(await a.locator('.my-identity [data-connection-label]').textContent(), '在线');
  });
  await record('320窄屏、390手机、768平板和1440桌面布局无横向溢出', async () => {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 1080 }]) {
      const page = await client(accountA, viewport), size = `${viewport.width}x${viewport.height}`;
      await inBounds(page, `home-${size}`);
      await openMenu(page); await inBounds(page, `menu-${size}`); await page.keyboard.press('Escape');
      await ownProfile(page); await inBounds(page, `profile-${size}`);
      if (viewport.width === 320 || viewport.width === 1440) await shot(page, `profile-${size}`);
      await page.context().close();
    }
  });
  await record('长资料和多行标签会撑开封面，聊天偏好完整显示在日历上方', async () => {
    await ownProfile(a); await social(a, 'edit-profile').click();
    await editProfileFields(a, 'identity', {
      nickname: '这是一个用于检查消息头和资料卡边界的非常长昵称小月同学',
      bio: '愿意认真听你说每一句日常。'.repeat(10)
    });
    const chatPreferences = '喜欢慢慢聊生活里的小事，也可以分享最近喜欢的书。\n有空会认真回每一条。';
    await editProfileFields(a, 'interests', {
      interests: '连续英文标签ABCDEFGHIJKLMN，电影与纪录片，周末城市散步，独立咖啡店和二手书店，阅读和写作',
      chatPreferences
    });
    await a.locator('[data-social-form="profile"] button[type="submit"]').click();
    await a.locator('#social-modal-root').waitFor({ state: 'detached' });
    for (const width of [390, 320]) {
      await a.setViewportSize({ width, height: 568 });
      await inBounds(a, `profile-long-${width}`);
      const preferences = a.locator('.profile-preferences p');
      assert.equal(await preferences.textContent(), chatPreferences);
      await preferences.scrollIntoViewIfNeeded();
      const layout = await preferences.evaluate(text => {
        const lastLine = new Range();
        lastLine.selectNodeContents(text);
        const line = [...lastLine.getClientRects()].at(-1);
        const calendar = document.querySelector('.profile-body').getBoundingClientRect();
        const tags = [...document.querySelectorAll('.interest-tags span')];
        return {
          count: tags.length,
          rows: new Set(tags.map(tag => tag.offsetTop)).size,
          clearance: calendar.top - line.bottom,
          lastLineVisible: text.contains(document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2))
        };
      });
      assert.equal(layout.count, 5);
      assert.ok(layout.rows > 1 && layout.clearance >= 16 && layout.lastLineVisible, JSON.stringify(layout));
    }
    await shot(a, '04-profile-long-320');
    await backHome(a); await inBounds(a, 'home-long-320'); await openMenu(a); await inBounds(a, 'menu-long-320');
    await shot(a, '05-home-menu-long-320'); await a.keyboard.press('Escape');
    await action(a, 'open-actions').waitFor();
  });
  await record('浏览器无未处理JavaScript异常，原账号存储前缀保持不变', async () => {
    assert.deepEqual(errors, []);
    assert.equal(await a.evaluate(() => sessionStorage.getItem('chat-ing:single:token')), accountA.token);
  });
} catch (error) {
  results.push({ name: report.currentStep, passed: false, error: error.stack });
  if (a) await shot(a, 'failure').catch(() => {});
  console.error(error); process.exitCode = 1;
} finally {
  const cleanup = await Promise.allSettled(contexts.map(context => context.close()));
  cleanup.push(...await Promise.allSettled([browser?.close(), app?.close()]));
  for (const entry of cleanup) if (entry.status === 'rejected') {
    results.push({ name: '清理隔离服务和浏览器', passed: false, error: entry.reason?.stack || String(entry.reason) }); process.exitCode = 1;
  }
  report.complete();
  await report.write(process.exitCode ? 'failed' : 'passed', { origin, geometry, screenshots: ['01-home.png', '02-plus-menu.png', '03-profile.png', 'profile-320x568.png', 'profile-1440x1080.png', '04-profile-long-320.png', '05-home-menu-long-320.png'] });
}
