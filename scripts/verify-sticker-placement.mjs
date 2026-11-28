import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { STICKERS } from '../web/chat-catalog.js';

const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/sticker-placement-fix/20261018/browser');
const results = [], errors = [], contexts = [];
let app, browser, origin, a, b, sender, recipient, conversation, cdp;
const text = '这里有正在书写的长文字，手动松手的位置不能被自动避让覆盖。'.repeat(45);
async function api(path, user, body) {
  const response = await fetch(origin + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(user ? { Authorization: 'Bearer ' + user.token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json(); assert.ok(response.ok, JSON.stringify(value)); return value.data;
}
async function client(user) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN' }); contexts.push(context);
  const page = await context.newPage(); page.setDefaultTimeout(8000); page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(token => sessionStorage.setItem('chat-ing:single:token', token), user.token);
  await page.goto(origin); await page.locator('#brand-splash').waitFor({ state: 'detached' });
  await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click(); await page.locator('#draft-input').waitFor(); return page;
}
async function touch(type, x, y) { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] }); }
async function pickup(sticker) {
  if (await a.locator('#emoji-tray[hidden]').count()) await a.locator('[data-chat="emoji"]').click();
  await a.locator(`[data-chat="category"][data-category="${sticker.pack}"]`).click();
  const source = a.locator(`.chat-sticker-grid [data-chat="sticker-preview"][data-sticker="${sticker.id}"]`); await source.scrollIntoViewIfNeeded();
  const rect = await source.boundingBox(); await touch('touchStart', rect.x + rect.width / 2, rect.y + rect.height / 2);
  await a.locator('.quote-drag-ghost').waitFor();
  await a.waitForFunction(() => !document.getAnimations().some(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity && Number(animation.effect?.getTiming().duration) <= 200));
}
async function drop(sticker, side, fraction, index) {
  await pickup(sticker);
  const target = side === 'self-panel' ? 'sender' : 'recipient';
  const aim = await a.evaluate(async ({ side, fraction }) => {
    const { stickerStage, stickerFrame } = await import('/sticker-drag.js');
    const stage = stickerStage(document.getElementById(side)), frame = stickerFrame(stage, { x: fraction, y: fraction });
    return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  }, { side, fraction });
  await touch('touchMove', aim.x, aim.y); await a.locator(`#${side}.is-drop-valid`).waitFor();
  await touch('touchEnd'); await a.locator('.quote-drag-ghost').waitFor({ state: 'detached' });
  await a.waitForFunction(({ side, file }) => document.querySelector(`#${side} .quote-reveal img`)?.getAttribute('src')?.endsWith(file), { side, file: sticker.file });
  const remoteSide = target === 'recipient' ? 'self-panel' : 'peer-panel';
  await b.waitForFunction(({ side, file }) => document.querySelector(`#${side} .quote-reveal img`)?.getAttribute('src')?.endsWith(file), { side: remoteSide, file: sticker.file });
  // Use the public history order for the latest row; message IDs are UUIDs.
  const history = await api(`/conversations/${conversation.id}/messages`, sender), placement = history.messages.at(-1).placement;
  assert.equal(placement.target, target); assert.equal(placement.corner, undefined);
  assert.ok(Math.abs(placement.x - fraction) < .002 && Math.abs(placement.y - fraction) < .002, JSON.stringify({ placement, fraction }));
  for (const [page, panel] of [[a, side], [b, remoteSide]]) {
    const measured = await page.evaluate(async ({ panel, placement }) => {
      const { stickerStage, stickerFrame } = await import('/sticker-drag.js'); const root = document.getElementById(panel), expected = stickerFrame(stickerStage(root), placement), actual = root.querySelector('.quote-reveal').getBoundingClientRect();
      return { expected, actual: actual.toJSON() };
    }, { panel, placement });
    assert.ok(Math.abs(measured.expected.x - measured.actual.x) < 2 && Math.abs(measured.expected.y - measured.actual.y) < 2, JSON.stringify(measured));
    assert.ok(measured.actual.width > 100, 'Manual drop unexpectedly shrank into corner');
  }
  assert.equal(await a.locator('#draft-input').inputValue(), text); assert.equal(await b.locator('#draft-input').inputValue(), text);
  results.push({ sticker: sticker.id, side, fraction, passed: true });
  console.log(`PASS ${index}: ${sticker.id} ${side} @ ${fraction}`);
  if (index === 1 || index === 25) await a.screenshot({ path: resolve(output, `${sticker.pack}-release-location.png`) });
}
try {
  await mkdir(output, { recursive: true }); app = await createApp({ dbPath: ':memory:' }); const { port } = await app.listen(0, '127.0.0.1'); origin = `http://127.0.0.1:${port}`;
  sender = await api('/auth/register', null, { username: 'placement_sender', nickname: '甲', password: 'placement-test-2026' }); recipient = await api('/auth/register', null, { username: 'placement_recipient', nickname: '乙', password: 'placement-test-2026' });
  const request = await api('/friends/requests', sender, { userId: recipient.user.id }); await api(`/friends/requests/${request.id}/accept`, recipient, {}); conversation = await api('/conversations/friend', sender, { userId: recipient.user.id });
  const runtime = browserRuntime(); browser = await runtime.chromium.launch({ executablePath: runtime.executablePath, headless: true }); a = await client(sender); b = await client(recipient); cdp = await a.context().newCDPSession(a);
  await a.locator('#presence-label').filter({ hasText: '此刻都在' }).waitFor();
  await a.locator('#draft-input').fill(text); await a.locator('#draft-input').blur(); await b.locator('#draft-input').fill(text); await b.locator('#draft-input').blur();
  await a.locator('#peer-text').filter({ hasText: text }).waitFor();
  let index = 0;
  for (const sticker of STICKERS) await drop(sticker, index % 2 ? 'self-panel' : 'peer-panel', [.1, .5, .9][index % 3], ++index);
  for (const pack of ['jelly', 'doodle']) for (const side of ['peer-panel', 'self-panel']) for (const fraction of [0, 1]) await drop(STICKERS.find(sticker => sticker.pack === pack), side, fraction, ++index);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, index); assert.deepEqual(errors, []);
} catch (error) { process.exitCode = 1; errors.push(error.stack); console.error(error); await a?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {}); }
finally {
  for (const context of contexts) await context.close(); await browser?.close(); await app?.close();
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ checkedAt: new Date().toISOString(), status: process.exitCode ? 'failed' : 'passed', passed: results.length, results, errors, scope: 'Real mobile Chromium touch, isolated HTTP/SSE and memory DB. Native OS gestures not claimed.' }, null, 2));
}
