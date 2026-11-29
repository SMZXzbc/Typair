import { chatNavigate } from './chat-navigation-qa.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createQaReport, flushBrowserTasks, holdFirstResponse } from './qa-harness.mjs';

const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/mobile-refinement/20261017/browser');
await mkdir(output, { recursive: true });
const results = [], errors = [], retiredRequests = [], observations = [];
const report = await createQaReport(resolve(output, 'report.json'), { results, errors });
let app, browser, page, origin, owner, peer, conversation;
const social = action => page.locator(`[data-social-action="${action}"]`);
const action = name => page.locator(`[data-action="${name}"]`);
async function api(path, account, body, status = 200) {
  const response = await fetch(origin + '/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(account ? { Authorization: 'Bearer ' + account.token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json(); assert.equal(response.status, status, JSON.stringify(value)); return value.data;
}
async function check(name, run) {
  report.setStep(name); const start = Date.now();
  await run(); results.push({ name, passed: true, durationMs: Date.now() - start });
  await report.write('running', { observations, retiredRequests }); console.log('PASS ' + name);
}
async function home(tab = 'chats') {
  await page.locator('#chat-search,#contact-search').evaluateAll(nodes=>nodes.forEach(n=>n.blur()));
  if (await social('back').count()) await social('back').first().click();
  if (await page.locator('#draft-input,#history-surface').count()) await chatNavigate(page, 'back-home');
  await page.locator(`[data-action="tab"][data-tab="${tab}"]`).click();
}
async function profile() { await home(); await social('profile').first().click(); await page.locator('.profile-hub').waitFor(); }
async function widthCheck() {
  const data = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.ok(data.scrollWidth <= data.width + 1, JSON.stringify(data));
}
try {
  app = await createApp({ dbPath: ':memory:' }); const { port } = await app.listen(0, '127.0.0.1'); origin = 'http://127.0.0.1:' + port;
  owner = await api('/auth/register', null, { username: 'mobile_owner', password: 'password123', nickname: '移动测试' }, 201);
  peer = await api('/auth/register', null, { username: 'mobile_peer', password: 'password123', nickname: '另一位朋友' }, 201);
  const request = await api('/friends/requests', owner, { userId: peer.user.id }); await api('/friends/requests/' + request.id + '/accept', peer, {});
  conversation = await api('/conversations/friend', owner, { userId: peer.user.id });
  for (let i = 0; i < 75; i++) await api(`/conversations/${conversation.id}/messages`, owner, { text: '历史记录 ' + i, clientId: 'mobile-qa', draftRevision: i + 1, clientMessageId: 'mobile-message-' + i }, 201);
  const runtime = browserRuntime(); browser = await runtime.chromium.launch({ executablePath: runtime.executablePath, headless: true, chromiumSandbox: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN', reducedMotion: 'reduce' });
  page = await context.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/\/api\/social\/(feed|posts|notifications|invitations)(\/|\?|$)/.test(request.url())) retiredRequests.push(request.url()); });
  await page.addInitScript(token => sessionStorage.setItem('chat-ing:single:token', token), owner.token);
  await page.goto(origin); await page.locator('#brand-splash').waitFor({ state: 'detached' }); await page.locator('#chat-search').waitFor();
  await check('主导航包含消息和联系人，设置从个人主页打开，主页没有动态入口', async () => {
    assert.deepEqual(await page.locator('.tabs .tab > span:last-of-type').allTextContents(), ['消息', '联系人']);
    await profile(); assert.equal(await page.getByText('生活碎片', { exact: true }).count(), 0);
    for (const name of ['author-feed', 'profile-record', 'notifications', 'invitations', 'compose']) assert.equal(await social(name).count(), 0);
    await action('open-settings').click();
    await page.getByRole('heading', { name: '设置', exact: true }).waitFor();
    await action('settings-back').click();
    await page.locator('.profile-hub').waitFor();
    await page.screenshot({ path: resolve(output, '01-profile.png') });
  });
  await check('资料请求未完成时立即返回，迟到响应不能重新打开页面', async () => {
    await home(); const held = await holdFirstResponse(page, '**/api/social/profiles/' + owner.user.id);
    try { await social('profile').first().click(); await held.held(); await social('back').first().click(); await page.locator('#chat-search').waitFor(); await held.release(); await flushBrowserTasks(page); assert.equal(await page.locator('.profile-hub').count(), 0); }
    finally { await held.dispose(); }
  });
  await check('联系人打开资料后返回准确回到联系人', async () => {
    await home('friends'); await page.locator(`[data-social-action="profile"][data-id="${peer.user.id}"]`).click(); await page.locator('.profile-hub').waitFor(); await social('back').click(); await page.locator('#contact-search').waitFor(); assert.equal(await page.locator('[data-tab="friends"]').getAttribute('aria-current'), 'page');
  });
  await check('浏览器返回按主页、聊天、历史逐层恢复', async () => {
    await home(); await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click(); await page.locator('#draft-input').waitFor(); await chatNavigate(page, 'show-history'); await page.locator('#history-surface').waitFor();
    await page.goBack(); await page.locator('#draft-input').waitFor(); await page.goBack(); await page.locator('#chat-search').waitFor();
  });
  await check('从联系人打开好友聊天，返回仍在联系人页', async () => {
    await home('friends');
    await page.locator(`[data-action="chat-friend"][data-id="${peer.user.id}"]`).click();
    await page.locator('#draft-input').waitFor();
    await chatNavigate(page, 'back-home');
    await page.locator('#contact-search').waitFor();
    assert.equal(await page.locator('[data-tab="friends"]').getAttribute('aria-current'), 'page');
  });
  await check('编辑、预览和字段返回互不串页，资料保存后立即显示', async () => {
    await profile(); await social('edit-profile').click(); await page.getByRole('button',{name:'编辑名字与签名',exact:true}).click(); await page.locator('[name="bio"]').fill('现在只专注聊天'); await page.locator('.profile-field-save').click(); await page.locator('#profile-overview-form').waitFor();
    await social('profile-preview').click(); assert.match(await page.locator('#social-modal-root').innerText(), /现在只专注聊天/); await social('profile-overview').click(); await social('close-editor').click(); assert.match(await page.locator('.profile-bio').innerText(), /现在只专注聊天/);
    assert.equal(await social('profile-more').count(), 0);
  });
  await check('320–1440px 页面、编辑器与短视口没有横向溢出', async () => {
    for (const [width,height] of [[320,568],[390,844],[430,500],[768,1024],[1440,900]]) {
      await page.setViewportSize({width,height}); await widthCheck(); await social('edit-profile').click(); await widthCheck(); await social('close-editor').click();
    }
    await page.setViewportSize({width:390,height:844});
  });
  await check('快速切换标签保留各自搜索内容且没有误跳页', async () => {
    await home(); await page.locator('#chat-search').fill('历史记录'); await home('friends'); await page.locator('#contact-search').fill('另一位');
    for(let i=0;i<20;i++){await home();await home('friends');}
    assert.equal(await page.locator('#contact-search').inputValue(),'另一位');await home();assert.equal(await page.locator('#chat-search').inputValue(),'历史记录');await page.locator('#chat-search').fill('');
  });
  await check('聊天草稿跨历史往返保留，分页保留阅读位置', async () => {
    await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await page.locator('#draft-input').waitFor();await page.locator('#draft-input').fill('还没有发送的草稿');await chatNavigate(page, 'show-history');await page.locator('.message').first().waitFor();
    await page.locator('#history-surface').evaluate(node=>{node.scrollTop=120;});const before=await page.locator('.message').first().getAttribute('data-message-id');
    const older=action('load-older');if(await older.count()){await older.click();await flushBrowserTasks(page);assert.equal(await page.locator(`[data-message-id="${before}"]`).count(),1);}
    await chatNavigate(page, 'back-live');assert.equal(await page.locator('#draft-input').inputValue(),'还没有发送的草稿');
  });
  await check('缓存会话立即呈现；离开后迟到详情不会重新打开聊天',async()=>{
    await home();const held=await holdFirstResponse(page,`**/api/conversations/${conversation.id}`);
    try{await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await held.held();await page.locator('#draft-input').waitFor();await chatNavigate(page, 'back-home');await page.locator('#chat-search').waitFor();await held.release();await flushBrowserTasks(page);assert.equal(await page.locator('#draft-input').count(),0);}
    finally{await held.dispose();}
  });
  await check('鉴权缩略图按尺寸读取，图库支持双指缩放、双击复原且保留草稿',async()=>{
    const bytes=await sharp({create:{width:1300,height:900,channels:3,background:'#7568dc'}}).png().toBuffer();
    const response=await fetch(`${origin}/api/conversations/${conversation.id}/media?kind=image`,{method:'POST',headers:{Authorization:'Bearer '+peer.token,'Content-Type':'image/png'},body:bytes});assert.equal(response.status,201);const media=(await response.json()).data;
    await api(`/conversations/${conversation.id}/messages`,peer,{kind:'image',mediaIds:[media.id],text:'缩略图测试',clientMessageId:'mobile-gallery'},201);
    const thumb=await fetch(`${origin}/api/chat/media/${media.id}?edge=256`,{headers:{Authorization:'Bearer '+owner.token}});assert.equal(thumb.status,200);const meta=await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();assert.equal(meta.width,256);
    await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await page.locator('#draft-input').waitFor();await page.locator('#peer-text .chat-image-message img[data-loaded="yes"]').waitFor();
    assert.ok(await page.locator('#peer-text .chat-image-message img').evaluate(node=>node.naturalWidth<=256));
    const draft=await page.locator('#draft-input').inputValue();await page.locator('#peer-text [data-chat="image"]').click();await page.locator('#media-viewer img:not([hidden])').waitFor();
    const stage=await page.locator('.media-viewer-stage').boundingBox(),cdp=await page.context().newCDPSession(page),y=stage.y+stage.height/2,cx=stage.x+stage.width/2;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx-40,y,id:1},{x:cx+40,y,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx-90,y,id:1},{x:cx+90,y,id:2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await flushBrowserTasks(page);
    assert.ok(parseInt(await page.locator('#media-viewer output').innerText())>100);
    await page.locator('#media-viewer img').dblclick();assert.equal(await page.locator('#media-viewer output').innerText(),'100%');
    await page.screenshot({path:resolve(output,'03-gallery.png')});await cdp.detach();await page.locator('[data-viewer="close"]').click();assert.equal(await page.locator('#draft-input').inputValue(),draft);
  });
  await check('连续50次主页往返没有重复跳转或遗留弹层',async()=>{
    await home();const durations=[];
    for(let index=0;index<50;index++){const started=Date.now();await social('profile').first().click();await page.locator('.profile-hub').waitFor();await social('back').click();await page.locator('#chat-search').waitFor();durations.push(Date.now()-started);}
    const ordered=durations.toSorted((a,b)=>a-b);observations.push({scope:'Desktop Chromium end-to-end round trips; not device FPS or touch latency',iterations:50,medianMs:ordered[25],p95Ms:ordered[47],maxMs:ordered.at(-1)});
    assert.equal(await page.locator('#social-modal-root,#media-viewer,.profile-hub').count(),0);assert.equal(await page.locator('.tabs').count(),1);
  });
  await check('正常使用没有动态接口请求和未处理异常', async () => { assert.deepEqual(retiredRequests,[]);assert.deepEqual(errors,[]);await page.screenshot({path:resolve(output,'02-home.png')}); });
  report.complete();await report.write('passed',{observations,retiredRequests});
} catch(error) {
  errors.push(error.stack);process.exitCode=1;console.error(error);await page?.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});await report.write('failed',{observations,retiredRequests});
} finally {await browser?.close();await app?.close();}

