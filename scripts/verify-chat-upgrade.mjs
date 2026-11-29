import { chatNavigate } from './chat-navigation-qa.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { EMOJI_CATEGORIES, STICKERS, QUICK_REACTIONS, LIVE_REACTIONS } from '../web/chat-catalog.js';
import { pcmWav } from '../web/voice-recorder.js';
import { createQaReport, flushBrowserTasks, holdFirstResponse, withTimeout } from './qa-harness.mjs';
import { syncSharedAssets } from '../harmony/sync-shared-assets.cjs';

// Every account, message and uploaded byte belongs to this random-port memory
// fixture. This script never reads the user's DATA_DIR or service on port 4317.
const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || `artifacts/chat-upgrade/${new Date().toISOString().replace(/[:.]/g,'-')}`, 'browser');
const results = [], errors = [], observations = [], contexts = [], requests = [];
const report = await createQaReport(resolve(output, 'report.json'), { results, errors });
let app, browser, origin, a, b, accountA, accountB, conversation, originalMessage, sentSticker, sentImage, sentVoice;
const password = 'Chat-upgrade-QA-2026';
const chat = (page, action) => page.locator(`[data-chat="${action}"]`);
async function api(path, account, body, expected, method) {
  const response = await fetch(origin + '/api' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { ...(account ? { Authorization: 'Bearer ' + account.token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json();
  if (expected) assert.equal(response.status, expected, JSON.stringify(value)); else assert.ok(response.ok, `${path}: ${JSON.stringify(value)}`);
  return value.data;
}
async function record(name, run) {
  report.setStep(name); const startedAt = Date.now();
  try { const detail = await run(); results.push({ name, passed: true, durationMs: Date.now() - startedAt, ...(detail ? { detail } : {}) }); console.log('PASS ' + name); }
  catch (error) {
    results.push({ name, passed: false, durationMs: Date.now() - startedAt, error: error.stack }); process.exitCode = 1; console.error('FAIL ' + name + '\n' + error.stack);
    await a?.screenshot({ path: resolve(output, `failure-${results.length}.png`), fullPage: true }).catch(() => {});
  }
  await report.write('running', { origin, observations });
}
async function closeOverlays(page) {
  if (await page.locator('#media-viewer').count()) await page.keyboard.press('Escape');
  if (await page.locator('#chat-modal-root').count()) { await page.keyboard.press('Escape'); await page.locator('#chat-modal-root').waitFor({state:'detached'}); }
  if (await page.locator('#emoji-tray:not([hidden])').count()) await chat(page, 'close-picker').click();
}
async function live(page) {
  await closeOverlays(page);
  if (await page.locator('#history-surface').count()) await chatNavigate(page, 'back-live');
  if (await page.locator('#draft-input').count()) return;
  await page.locator('[data-action="tab"][data-tab="chats"]').click();
  await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).first().click();
  await page.locator('#draft-input').waitFor();
}
async function next(page) { await live(page); if (await page.locator('#chat-next:not([hidden])').count()) await chat(page, 'next').click(); }
async function history(page) { await closeOverlays(page); if (await page.locator('#draft-input').count()) await chatNavigate(page, 'show-history'); await page.locator('#history-surface').waitFor(); }
async function client(account, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 736, hasTouch: true, locale: 'zh-CN', reducedMotion: 'reduce', permissions: ['microphone'] }); contexts.push(context);
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/\/api\/(presence|conversations\/[^/]+\/draft)$/.test(new URL(request.url()).pathname)) requests.push({ path: new URL(request.url()).pathname, body: request.postData() }); });
  await page.addInitScript(token => sessionStorage.setItem('chat-ing:single:token', token), account.token);
  await page.goto(origin); await page.locator('#brand-splash').waitFor({ state: 'detached' }); await page.locator('#chat-search').waitFor(); await page.locator('[data-connection-label][data-connected="true"]').waitFor();
  await live(page); return page;
}
async function getMessages() { return (await api(`/conversations/${conversation.id}/messages?limit=100`, accountA)).messages; }
async function sendText(page, text) { await next(page); await page.locator('#draft-input').fill(text); await page.locator('#send-button').click(); await page.locator('#chat-outgoing').filter({ hasText: '已发送' }).waitFor(); }
async function openMore(page) { await live(page); await chat(page, 'more').click(); await page.locator('#chat-modal-root').waitFor(); }
async function searchEmoji(page, value) { await page.locator('#chat-emoji-search').fill(value); }
async function geometry(page, name) {
  await flushBrowserTasks(page);
  const value = await page.evaluate(() => {
    const send = document.querySelector('#send-button:not([hidden]),#chat-next:not([hidden])'), r = send.getBoundingClientRect(), viewport = visualViewport;
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { width: innerWidth, height: viewport?.height || innerHeight, scrollWidth: document.documentElement.scrollWidth, send: { x:r.x,y:r.y,width:r.width,height:r.height }, unobscured: hit === send || send.contains(hit), live: document.querySelector('#live-surface').className };
  }); observations.push({ scenario:name, ...value });
  assert.ok(value.scrollWidth <= value.width + 1, `${name}: 横向溢出`); assert.ok(value.send.y >= 0 && value.send.y + value.send.height <= value.height + 1, `${name}: 发送越出视口`); assert.ok(value.unobscured, `${name}: 发送被遮住`);
}
async function shortGeometry(page, name) {
  await geometry(page,name);
  const value=await page.evaluate(()=>{
    const peer=document.querySelector('#chat-peer-scroll'),input=document.querySelector('#draft-input'),panel=document.querySelector('#self-panel');
    const p=peer.getBoundingClientRect(),i=input.getBoundingClientRect(),s=panel.getBoundingClientRect();
    return{peerHeight:p.height,peerLineHeight:parseFloat(getComputedStyle(document.querySelector('#peer-text')).lineHeight),inputHeight:i.height,inputVisibleHeight:Math.max(0,Math.min(i.bottom,s.bottom,innerHeight)-Math.max(i.top,s.top,0))};
  });observations.push({scenario:name+' readable regions',...value});
  assert.ok(value.inputVisibleHeight>=45,`${name}: 可见输入区不足45px ${JSON.stringify(value)}`);
  assert.ok(value.peerHeight+1>=value.peerLineHeight*2,`${name}: 对方区域不足两行 ${JSON.stringify(value)}`);
}
try {
  await mkdir(output, { recursive:true });
  await record('仅48个原创小引号，手机与网页图片完全一致且可解码', async () => {
    syncSharedAssets(resolve('harmony/entry'));
    assert.equal(EMOJI_CATEGORIES.length,0);assert.equal(STICKERS.length,48);assert.equal(new Set(STICKERS.map(s=>s.id)).size,48);
    for(const pack of ['jelly','doodle'])assert.equal(STICKERS.filter(s=>s.pack===pack).length,24);
    for(const id of QUICK_REACTIONS.concat(LIVE_REACTIONS))assert.ok(STICKERS.some(s=>s.id===id));
    for(const sticker of STICKERS){const bytes=await readFile(resolve('web/assets/stickers',sticker.file)),native=await readFile(resolve('harmony/entry/src/main/resources/rawfile/stickers',sticker.file));assert.deepEqual(bytes,native);const m=await sharp(bytes).metadata();assert.equal(m.width,512);assert.equal(m.height,512);assert.equal(m.hasAlpha,true);}
    return {packs:2,stickers:48};
  });
  const { createApp } = await import('../server/app.mjs'); const { browserRuntime } = await import('./browser-runtime.mjs');
  app = await createApp({ dbPath:':memory:' }); const address = await app.listen(0,'127.0.0.1'); origin=`http://127.0.0.1:${address.port}`;
  accountA=await api('/auth/register',null,{username:'chat_upgrade_a',nickname:'体验小月',password},201); accountB=await api('/auth/register',null,{username:'chat_upgrade_b',nickname:'体验云朵',password},201);
  const request=await api('/friends/requests',accountA,{userId:accountB.user.id});await api(`/friends/requests/${request.id}/accept`,accountB,{});conversation=await api('/conversations/friend',accountA,{userId:accountB.user.id});
  for(let i=0;i<75;i++){ const m=await api(`/conversations/${conversation.id}/messages`,i%2?accountA:accountB,{text:`正式记录 ${i}：每一句都值得认真阅读。`,clientMessageId:'chat-upgrade-history-'+i},201); if(i===74)originalMessage=m; }
  const {chromium,executablePath}=browserRuntime();browser=await chromium.launch({executablePath,headless:true,chromiumSandbox:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  a=await client(accountA);b=await client(accountB);
  await record('双人实际SSE在线状态与默认同页手写',async()=>{await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await b.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await a.locator('#live-surface.layout-paper').waitFor();await geometry(a,'390 default duo');await a.screenshot({path:resolve(output,'01-duo-390.png'),fullPage:true});});
  await record('表情搜索清空、分类退出筛选与收起面板恢复阅读空间',async()=>{
    await chat(a,'emoji').click();
    await searchEmoji(a,'no-such-emotion-qa');
    await a.locator('.chat-picker-empty').filter({hasText:'这里还没有表情'}).waitFor();
    await chat(a,'clear-emoji-search').click();
    assert.equal(await a.locator('#chat-emoji-search').inputValue(),'');
    assert.equal(await a.locator('#chat-emoji-search').evaluate(node=>document.activeElement===node),true);
    await searchEmoji(a,'no-such-emotion-qa');
    await a.locator('[data-chat="category"][data-category="jelly"]').click();
    assert.equal(await a.locator('#chat-emoji-search').inputValue(),'');
    assert.ok(await a.locator('[data-chat="sticker-preview"]').count()>0);
    await a.locator('[data-chat="category"][data-category="favorites"]').click();
    await a.locator('.chat-picker-empty').filter({hasText:'这里还没有表情'}).waitFor();
    await chat(a,'close-picker').click();
    assert.equal(await a.locator('#live-surface').evaluate(node=>node.classList.contains('is-editing')),false);
    await geometry(a,'picker dismissed');
    const hit=await chat(a,'emoji').boundingBox();assert.ok(hit.width>=44&&hit.height>=44);
    await a.screenshot({path:resolve(output,'02-picker-dismissed-polish.png'),fullPage:true});
    try {
      await a.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>500});visualViewport.dispatchEvent(new Event('resize'));});
      assert.equal(await a.locator('body').evaluate(node=>node.classList.contains('chat-keyboard')),true);
      await a.setViewportSize({width:768,height:844});
      await a.evaluate(()=>visualViewport.dispatchEvent(new Event('resize')));
      assert.equal(await a.locator('body').evaluate(node=>node.classList.contains('chat-keyboard')),false);
      assert.equal(await a.locator('#live-surface').evaluate(node=>node.classList.contains('is-editing')),false);
    } finally {
      await a.evaluate(()=>{delete visualViewport.height;});
      await a.setViewportSize({width:390,height:844});
      await a.evaluate(()=>visualViewport.dispatchEvent(new Event('resize')));
    }
  });
  await record('三种布局在320、390和768宽度下表情面板与发送始终可用',async()=>{
    for(const width of [320,390,768]) { await a.setViewportSize({width,height:844});for(const layout of ['duo','context','paper']) { await chat(a,'settings').click();await a.locator(`[data-chat="layout"][data-layout="${layout}"]`).click();await a.locator(`#live-surface.layout-${layout}`).waitFor();await geometry(a,`${width} ${layout}`);await chat(a,'emoji').click();await a.locator('#emoji-tray:not([hidden])').waitFor();await geometry(a,`${width} ${layout} picker`);await a.screenshot({path:resolve(output,`layout-${width}-${layout}.png`),fullPage:true});await chat(a,'close-picker').click();}}
    await a.setViewportSize({width:390,height:844});await chat(a,'settings').click();await a.locator('[data-chat="layout"][data-layout="duo"]').click();
  });
  for(const [width,height] of [[390,500],[320,440]])for(const layout of ['duo','context','paper'])await record(`${width}×${height}键盘可用高度下${layout}布局的发送、输入和对方两行文字`,async()=>{
    try{await a.setViewportSize({width,height});await closeOverlays(a);await chat(a,'settings').click();await a.locator(`[data-chat="layout"][data-layout="${layout}"]`).click();await a.locator('#draft-input').focus();await shortGeometry(a,`${width}x${height} ${layout} focus`);await chat(a,'emoji').click();await shortGeometry(a,`${width}x${height} ${layout} picker`);await a.screenshot({path:resolve(output,`short-${width}-${height}-${layout}.png`),fullPage:true});}
    finally{await closeOverlays(a);await a.setViewportSize({width:390,height:844});await chat(a,'settings').click();await a.locator('[data-chat="layout"][data-layout="duo"]').click();}
  });
  await record('进入聊天时迟到的最近记录快照不覆盖期间收到的新正式消息',async()=>{
    await chatNavigate(a, 'back-home');await api('/chat/preferences',accountA,{layout:'context'},undefined,'PATCH');
    const gate=await holdFirstResponse(a,new RegExp(`/api/conversations/${conversation.id}/messages\\?limit=20$`));
    try{await a.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await gate.held();await a.locator('#draft-input').waitFor();await api(`/conversations/${conversation.id}/messages`,accountB,{text:'进入期间到达的最新正式消息',clientMessageId:'qa-activation-new'},201);await a.locator('#peer-text').filter({hasText:'进入期间到达的最新正式消息'}).waitFor();await gate.release();await a.locator('#live-surface.layout-context').waitFor();await a.locator('#chat-context').filter({hasText:'进入期间到达的最新正式消息'}).waitFor();}
    finally{await gate.dispose();await closeOverlays(a);await chat(a,'settings').click();await a.locator('[data-chat="layout"][data-layout="duo"]').click();}
  });
  await record('中文拼音搜索两套原创表情，预览不改写文字或自动发送',async()=>{
    await next(a);await a.locator('#draft-input').fill('甲乙');const count=(await getMessages()).length;await chat(a,'emoji').click();await searchEmoji(a,'baobao');assert.equal(await chat(a,'sticker-preview').count(),2);await a.locator('[data-chat="sticker-preview"][data-sticker="doodle-hug"]').click();await a.locator('.chat-sticker-preview').waitFor();assert.equal(await a.locator('#draft-input').inputValue(),'甲乙');assert.equal((await getMessages()).length,count);await a.screenshot({path:resolve(output,'02-original-preview.png'),fullPage:true});await closeOverlays(a);
  });
  await record('收藏最近画风偏好隔离账号，旧表情入口全部移除',async()=>{
    await chat(a,'emoji').click();await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-hug"]').click();await chat(a,'favorite-sticker').click();await chat(a,'attach-sticker').click();await a.locator('.chat-draft-sticker').waitFor();await flushBrowserTasks(a);
    const prefs=await api('/chat/preferences',accountA),other=await api('/chat/preferences',accountB);assert.ok(prefs.favoriteStickers.includes('jelly-hug'));assert.ok(prefs.recentStickers.includes('jelly-hug'));assert.deepEqual(other.favoriteStickers,[]);assert.deepEqual(prefs.favoriteEmoji,[]);assert.deepEqual(prefs.recentEmoji,[]);assert.ok(!JSON.stringify(prefs).includes('甲乙'));
    await chat(a,'emoji').click();const savedPack=a.waitForResponse(response=>new URL(response.url()).pathname==='/api/chat/preferences'&&response.request().method()==='PATCH'&&response.request().postDataJSON()?.stickerPack==='doodle');await a.locator('[data-chat="category"][data-category="doodle"]').click();await savedPack;assert.equal(await chat(a,'sticker-preview').count(),24);assert.equal(await a.locator('[data-chat="insert"],[data-chat="favorite-emoji"],[data-chat="delete-emoji"]').count(),0);await flushBrowserTasks(a);assert.equal((await api('/chat/preferences',accountA)).stickerPack,'doodle');await a.locator('[data-chat="category"][data-category="jelly"]').click();await chat(a,'close-picker').click();await chat(a,'clear-attachment').click();
  });
  await record('连续收藏时旧保存回执不覆盖尚在保存的新选择',async()=>{
    await chat(a,'emoji').click();await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-goodnight"]').click();let count=0,ready1,ready2,release1,release2;
    const held1=new Promise(r=>ready1=r),held2=new Promise(r=>ready2=r),gate1=new Promise(r=>release1=r),gate2=new Promise(r=>release2=r),pattern=/\/api\/chat\/preferences$/;
    await a.route(pattern,async route=>{if(route.request().method()!=='PATCH')return route.continue();const number=++count,response=await route.fetch();if(number===1){ready1();await gate1;}else if(number===2){ready2();await gate2;}await route.fulfill({response,body:await response.body()});});
    try{await chat(a,'favorite-sticker').click();await withTimeout(held1,'第一笔收藏未进入保存');await a.keyboard.press('Escape');await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-happy"]').click();await chat(a,'favorite-sticker').click();release1();await withTimeout(held2,'第二笔收藏未进入保存');release2();await flushBrowserTasks(a);const prefs=await api('/chat/preferences',accountA);assert.ok(prefs.favoriteStickers.includes('jelly-goodnight')&&prefs.favoriteStickers.includes('jelly-happy'));}
    finally{release1();release2();await a.unroute(pattern);await closeOverlays(a);}
  });
  await record('暂停共享立即清除对方草稿，私密编辑不发送文本，恢复明确共享当前内容',async()=>{
    await next(a);await a.locator('#draft-input').fill('双方可以看见的实时文字');await b.locator('#peer-text').filter({hasText:'双方可以看见的实时文字'}).waitFor();await a.locator('#chat-private').click();await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();await b.waitForFunction(()=>!document.querySelector('#peer-text').textContent.includes('双方可以看见的实时文字'));
    const marker='私密文字不会离开本机 7e362b';const before=requests.length;await a.locator('#draft-input').fill(marker);await flushBrowserTasks(a);await new Promise(r=>setTimeout(r,550));assert.ok(!requests.slice(before).some(r=>r.body?.includes(marker)));assert.ok(!(await getMessages()).some(m=>m.text===marker));
    await a.locator('#chat-private').click();await b.locator('#peer-text').filter({hasText:marker}).waitFor();assert.equal(await a.locator('#chat-private').getAttribute('aria-pressed'),'false');
  });
  await record('私密起草在离开重进、历史往返及SSE断线恢复后仍不共享，只有明确恢复才发送',async()=>{
    await next(a);await a.locator('#chat-private').click();await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();
    const marker='重进和断线后仍然私密 461e63';const before=requests.length;
    await b.evaluate(value=>{window.__privateLeaks=[];window.__privateObserver?.disconnect();window.__privateObserver=new MutationObserver(()=>{if(document.querySelector('#peer-text')?.textContent.includes(value))window.__privateLeaks.push(Date.now());});window.__privateObserver.observe(document.querySelector('#app'),{subtree:true,childList:true,characterData:true});},marker);
    try{
      await a.locator('#draft-input').fill(marker);await chatNavigate(a, 'back-home');await a.locator('#chat-search').waitFor();await live(a);await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();assert.equal(await a.locator('#draft-input').inputValue(),marker);assert.equal(await a.locator('#chat-private').getAttribute('aria-pressed'),'true');
      await history(a);await live(a);await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();assert.equal(await a.locator('#chat-private').getAttribute('aria-pressed'),'true');
      await a.context().setOffline(true);await a.locator('#presence-label').filter({hasText:'连接中'}).waitFor();const reconnected=a.waitForRequest(r=>new URL(r.url()).pathname==='/api/events');await a.context().setOffline(false);await reconnected;await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();assert.equal(await a.locator('#draft-input').inputValue(),marker);assert.equal(await a.locator('#chat-private').getAttribute('aria-pressed'),'true');
      await a.waitForTimeout(550);assert.deepEqual(await b.evaluate(()=>window.__privateLeaks),[]);assert.ok(!requests.slice(before).some(r=>r.path.endsWith('/draft')&&r.body?.includes(marker)));const presence=requests.slice(before).filter(r=>r.path==='/api/presence').map(r=>JSON.parse(r.body||'{}')).filter(v=>v.conversationId===conversation.id&&v.view==='live');assert.ok(presence.length>=3);assert.ok(presence.every(v=>v.shareDraft===false),'重新进入/恢复时意外把私密标志改回了共享');assert.ok(!(await getMessages()).some(m=>m.text===marker));
      await b.evaluate(()=>window.__privateObserver.disconnect());await a.locator('#chat-private').click();await b.locator('#peer-text').filter({hasText:marker}).waitFor();assert.equal(await a.locator('#chat-private').getAttribute('aria-pressed'),'false');
    }finally{await a.context().setOffline(false);await b.evaluate(()=>window.__privateObserver?.disconnect());if(await a.locator('#chat-private[aria-pressed="true"]').count())await a.locator('#chat-private').click();}
  });
  await record('组合输入期间正式消息到达不替换节点、焦点或候选文字',async()=>{
    const input=a.locator('#draft-input');await input.fill('正在输入');await input.focus();const handle=await input.elementHandle();await input.dispatchEvent('compositionstart');await handle.evaluate(n=>{n.value='正在输入候选拼音';n.setSelectionRange(4,4);});
    await api(`/conversations/${conversation.id}/messages`,accountB,{text:'对方此刻确认的消息',clientMessageId:'qa-during-ime'},201);await a.locator('#peer-text').filter({hasText:'对方此刻确认的消息'}).waitFor();assert.deepEqual(await handle.evaluate(n=>({same:n===document.querySelector('#draft-input'),focused:document.activeElement===n,value:n.value,selection:n.selectionStart})),{same:true,focused:true,value:'正在输入候选拼音',selection:4});await input.dispatchEvent('compositionend');await b.locator('#peer-text').filter({hasText:'正在输入候选拼音'}).waitFor();
  });
  await record('无附言的待发送贴纸不被另一设备的本人正式消息或重进快照覆盖',async()=>{
    await next(a);await a.locator('#draft-input').fill('');await chat(a,'emoji').click();await a.locator('[data-chat="picker-tab"][data-tab="stickers"]').click();await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-hug"]').click();await chat(a,'attach-sticker').click();await a.locator('.chat-draft-sticker').waitFor();assert.equal(await a.locator('#draft-input').inputValue(),'');
    const previous=(await getMessages()).filter(m=>m.stickerId==='jelly-hug'&&!m.text).length;const remote=await api(`/conversations/${conversation.id}/messages`,accountA,{text:'另一设备发出的本人正式消息',clientMessageId:'qa-own-other-device-rich'},201);
    // The shared empty draft can legitimately replace the live peer text.
    // Assert the formal message by stable ID in history instead.
    await history(b);await b.locator(`[data-message-id="${remote.id}"]`).waitFor();await live(b);await flushBrowserTasks(a);await a.locator('.chat-draft-sticker').waitFor();assert.equal(await a.locator('#draft-input').inputValue(),'');assert.equal(await a.locator('#send-button').isDisabled(),false);assert.ok(!(await a.locator('#self-status').textContent()).includes('已发送'));
    await chatNavigate(a, 'back-home');await live(a);await a.locator('.chat-draft-sticker').waitFor();assert.equal(await a.locator('#draft-input').inputValue(),'');assert.equal(await a.locator('#send-button').isDisabled(),false);assert.equal((await getMessages()).filter(m=>m.stickerId==='jelly-hug'&&!m.text).length,previous);
    await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();const messages=await getMessages(),sent=messages.at(-1);assert.equal(sent.kind,'sticker');assert.equal(sent.stickerId,'jelly-hug');assert.equal(sent.text,'');assert.notEqual(sent.id,remote.id);assert.equal(messages.filter(m=>m.stickerId==='jelly-hug'&&!m.text).length,previous+1);assert.equal(messages.filter(m=>m.id===remote.id&&m.kind==='text').length,1);
  });
  await record('贴纸先预览再放入编辑区，附言后显式发送并可在历史查看',async()=>{
    await next(a);await chat(a,'emoji').click();await a.locator('[data-chat="picker-tab"][data-tab="stickers"]').click();const count=(await getMessages()).length;await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-hug"]').click();await a.locator('.chat-sticker-preview').waitFor();assert.equal((await getMessages()).length,count);await chat(a,'attach-sticker').click();await a.locator('.chat-draft-sticker').waitFor();assert.equal((await getMessages()).length,count);await a.locator('#draft-input').fill('给你一个拥抱');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();sentSticker=(await getMessages()).at(-1);assert.equal(sentSticker.kind,'sticker');assert.equal(sentSticker.stickerId,'jelly-hug');assert.equal(sentSticker.text,'给你一个拥抱');await b.locator('.quote-reveal').waitFor();assert.equal(await b.locator('#peer-text .chat-sticker-message img').count(),0);await history(a);await a.locator(`[data-message-id="${sentSticker.id}"] .chat-sticker-message img`).waitFor();await a.screenshot({path:resolve(output,'03-sticker-history.png'),fullPage:true});
  });
  await record('正式消息回应按稳定消息ID添加、替换和撤回，不产生新消息',async()=>{
    const count=(await getMessages()).length;const target=a.locator(`[data-message-id="${sentSticker.id}"]`);await target.locator('[data-chat="react-menu"]').click();await a.locator('#chat-modal-root [data-chat="reaction"][data-emoji="jelly-hug"]').click();await target.locator('[data-chat="reaction"][data-emoji="jelly-hug"]').waitFor();
    await target.locator('[data-chat="react-menu"]').click();await a.locator('#chat-modal-root [data-chat="reaction"][data-emoji="jelly-ok"]').click();await target.locator('[data-chat="reaction"][data-emoji="jelly-ok"]').waitFor();assert.equal(await target.locator('[data-chat="reaction"][data-emoji="jelly-hug"]').count(),0);await target.locator('[data-chat="reaction"][data-emoji="jelly-ok"]').click();await target.locator('[data-chat="reaction"][data-emoji="jelly-ok"]').waitFor({state:'detached'});assert.equal((await getMessages()).length,count);
  });
  await record('历史回复绑定正式原消息，发送后引用能定位到同一上下文',async()=>{
    await a.locator(`[data-message-id="${sentSticker.id}"] [data-chat="reply"]`).click();await a.locator('#draft-input').waitFor();await a.locator('#chat-reply-draft').filter({hasText:'给你一个拥抱'}).waitFor();await a.locator('#draft-input').fill('引用后认真回复');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();const m=(await getMessages()).at(-1);assert.equal(m.replyTo.id,sentSticker.id);await history(a);await a.locator(`[data-message-id="${m.id}"] [data-chat="locate"]`).click();await a.locator(`[data-message-id="${sentSticker.id}"]`).waitFor();
  });
  await record('当前会话搜索只返回正式消息，结果可定位较早历史',async()=>{
    await a.locator('.chat-history-search[data-chat="search"]').click();await a.locator('#chat-search-local').fill('正式记录 3：');await a.locator('#chat-search-results [data-chat="locate"]').waitFor();assert.equal(await a.locator('#chat-search-results [data-chat="locate"]').count(),1);await a.locator('#chat-search-results [data-chat="locate"]').click();await a.locator('.message').filter({hasText:'正式记录 3：'}).waitFor();await a.screenshot({path:resolve(output,'04-search-context.png'),fullPage:true});
  });
  await record('手动添加共享表情盒，双方可用且只有添加者可移除',async()=>{
    await live(a);await chat(a,'emoji').click();await a.locator('[data-chat="picker-tab"][data-tab="shared"]').click();await chat(a,'add-expression').click();await a.locator('#expression-value').selectOption('jelly-goodnight');await a.locator('#expression-label').fill('我们的小晚安');await a.locator('#chat-expression-form button[type="submit"]').click();await a.locator('[data-chat="use-expression"]').filter({hasText:'我们的小晚安'}).waitFor();
    const expressions=(await api(`/conversations/${conversation.id}/expressions`,accountA)).expressions;const item=expressions.find(e=>e.label==='我们的小晚安');assert.ok(item);await live(b);await chat(b,'emoji').click();await b.locator('[data-chat="picker-tab"][data-tab="shared"]').click();await b.locator('[data-chat="use-expression"]').filter({hasText:'我们的小晚安'}).waitFor();assert.equal(await b.locator(`[data-chat="delete-expression"][data-id="${item.id}"]`).count(),0);await api(`/conversations/${conversation.id}/expressions/${item.id}/delete`,accountB,{},403);await closeOverlays(b);await closeOverlays(a);
  });
  await record('关闭仍在保存的表情盒表单后，迟到回执不重新打开面板',async()=>{
    await live(a);await chat(a,'emoji').click();await a.locator('[data-chat="picker-tab"][data-tab="shared"]').click();await chat(a,'add-expression').click();await a.locator('#expression-value').selectOption('doodle-relax');await a.locator('#expression-label').fill('关闭后的迟到保存');
    const gate=await holdFirstResponse(a,new RegExp(`/api/conversations/${conversation.id}/expressions$`));
    try{await a.locator('#chat-expression-form button[type="submit"]').click();await gate.held();await a.keyboard.press('Escape');assert.equal(await a.locator('#chat-modal-root').count(),0,'忙碌表单的Escape没有关闭面板');if(await a.locator('#emoji-tray:not([hidden])').count())await chat(a,'close-picker').click();await gate.release();await a.waitForTimeout(450);await flushBrowserTasks(a);assert.equal(await a.locator('#chat-modal-root,#emoji-tray:not([hidden])').count(),0,'关闭表单后旧请求重新打开了表情盒');}
    finally{await gate.dispose();await closeOverlays(a);}
  });
  await record('暗号经过双方同意才启用，草稿不触发，正式发送只记录一次',async()=>{
    await openMore(a);await chat(a,'codewords').click();await a.locator('#chat-codeword').fill('月光小暗号');await a.locator('#chat-codeword-form button[type="submit"]').click();await a.locator('.chat-codewords').filter({hasText:'等待双方同意'}).waitFor();const item=(await api(`/conversations/${conversation.id}/codewords`,accountA)).codewords.find(c=>c.phrase==='月光小暗号');assert.equal(item.enabled,false);await closeOverlays(a);
    await openMore(b);await chat(b,'codewords').click();await b.locator(`[data-chat="accept-codeword"][data-id="${item.id}"]`).click();await b.locator('.chat-codewords').filter({hasText:'双方已同意'}).waitFor();await closeOverlays(b);
    await next(a);await a.locator('#draft-input').fill('月光小暗号');await b.locator('#peer-text').filter({hasText:'月光小暗号'}).waitFor();assert.equal(await b.locator('.quote-reveal').count(),0);await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();const m=(await getMessages()).at(-1);assert.equal(m.effect,'moon');assert.equal((await getMessages()).filter(x=>x.text==='月光小暗号').length,1);await b.locator('.quote-reveal').filter({hasText:'晚安'}).waitFor();
  });
  await record('此刻拥抱仅双方同页可用且不进入正式历史',async()=>{
    await new Promise(r=>setTimeout(r,1850));const count=(await getMessages()).length;await openMore(a);await a.locator('[data-chat="live-reaction"][data-emoji="jelly-hug"]').click();await b.locator('.quote-reveal').filter({hasText:'抱抱'}).waitFor();assert.equal((await getMessages()).length,count);await chatNavigate(b, 'show-history');await openMore(a);assert.equal(await a.locator('[data-chat="live-reaction"][data-emoji="jelly-hug"]').isDisabled(),true);await closeOverlays(a);await live(b);
  });
  await record('图片选择、预览、取消、附言显式发送与鉴权画廊',async()=>{
    await next(a);const png=await sharp({create:{width:640,height:480,channels:4,background:'#A89AD8'}}).png().toBuffer();const count=(await getMessages()).length;await a.locator('#chat-image-file').setInputFiles({name:'QA-image.png',mimeType:'image/png',buffer:png});await a.locator('#chat-attachment-preview img').waitFor();assert.equal((await getMessages()).length,count);await chat(a,'clear-attachment').click();assert.equal(await a.locator('#chat-attachment-preview img').count(),0);
    await a.locator('#chat-image-file').setInputFiles({name:'QA-image.png',mimeType:'image/png',buffer:png});await a.locator('#chat-attachment-preview img').waitFor();await a.locator('#draft-input').fill('图片附言');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();sentImage=(await getMessages()).at(-1);assert.equal(sentImage.kind,'image');assert.equal(sentImage.media.length,1);const unauth=await fetch(origin+'/api/chat/media/'+sentImage.media[0].id);assert.equal(unauth.status,401);await b.locator('#peer-text [data-chat="image"] img').waitFor();await b.locator('#peer-text [data-chat="image"]').click();await b.locator('#media-viewer').waitFor();await b.screenshot({path:resolve(output,'05-image-gallery.png'),fullPage:true});await b.keyboard.press('Escape');
  });
  await record('私密图片读取失败显示可重试入口，点击重新鉴权读取画廊',async()=>{
    await next(a);await live(b);let first=true;const pattern=new RegExp('/api/chat/media/[^/]+$');await b.route(pattern,async route=>{if(first){first=false;return route.abort('failed');}return route.continue();});
    try{const png=await sharp({create:{width:480,height:640,channels:4,background:'#83B6A8'}}).png().toBuffer();await a.locator('#chat-image-file').setInputFiles({name:'retry-image.png',mimeType:'image/png',buffer:png});await a.locator('#chat-attachment-preview img').waitFor();await a.locator('#draft-input').fill('可重试图片');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();await b.locator('#peer-text .chat-media-error:not([hidden])').waitFor();await b.locator('#peer-text [data-chat="image"]').click();await b.locator('#media-viewer img:not([hidden])').waitFor();assert.ok(await b.locator('#media-viewer img').evaluate(n=>n.complete&&n.naturalWidth>0));await b.keyboard.press('Escape');}
    finally{await b.unroute(pattern);await closeOverlays(b);}
  });
  await record('真实AudioWorklet录制模拟麦克风，先试听再发送，历史音频可解码',async()=>{
    await next(a);await openMore(a);await chat(a,'record').click();await a.locator('[data-chat="stop-recording"]:not(:disabled)').waitFor();await new Promise(r=>setTimeout(r,1100));const count=(await getMessages()).length;await chat(a,'stop-recording').click();await a.locator('#chat-attachment-preview audio').waitFor();assert.equal((await getMessages()).length,count);await a.locator('#draft-input').fill('一段语音');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();sentVoice=(await getMessages()).at(-1);assert.equal(sentVoice.kind,'voice');assert.ok(sentVoice.media[0].durationMs>=200);await b.locator('#peer-text audio').waitFor();await b.locator('#peer-text audio').evaluate(n=>{n.preload='auto';n.load();});await b.waitForFunction(()=>document.querySelector('#peer-text audio')?.readyState>=2);await a.screenshot({path:resolve(output,'06-voice.png'),fullPage:true});
  });
  await record('语音取消释放录音，不意外发送或留下预览',async()=>{await next(a);await openMore(a);await chat(a,'record').click();await a.locator('[data-chat="stop-recording"]:not(:disabled)').waitFor();const count=(await getMessages()).length;await chat(a,'cancel-recording').click();assert.equal(await a.locator('#chat-modal-root').count(),0);assert.equal(await a.locator('#chat-attachment-preview audio').count(),0);assert.equal((await getMessages()).length,count);});
  await record('已提交但回执丢失的丰富消息，重试沿用原ID且无重复',async()=>{
    await next(a);await chat(a,'emoji').click();await a.locator('[data-chat="picker-tab"][data-tab="stickers"]').click();await a.locator('[data-chat="sticker-preview"][data-sticker="jelly-received"]').click();await chat(a,'attach-sticker').click();await a.locator('#draft-input').fill('不重复的丰富重试');let first=true;const ids=[];
    const pattern=new RegExp(`/api/conversations/${conversation.id}/messages$`);await a.route(pattern,async route=>{if(route.request().method()!=='POST')return route.continue();ids.push(route.request().postDataJSON().clientMessageId);if(first){first=false;await route.fetch();await route.abort('failed');}else await route.continue();});
    try{await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:/发送失败|已发送/}).waitFor();if(await a.locator('#self-status').textContent()==='发送失败'){await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();}assert.equal((await getMessages()).filter(m=>m.text==='不重复的丰富重试').length,1);assert.equal(new Set(ids).size,1);}finally{await a.unroute(pattern);}
  });
  await record('读取历史中段时正式消息和回应刷新保持可见锚点',async()=>{
    await history(a);await a.locator('#history-surface').evaluate(n=>n.scrollTop=370);await flushBrowserTasks(a);const anchor=()=>a.evaluate(()=>{const s=document.querySelector('#history-surface'),r=s.getBoundingClientRect(),n=[...s.querySelectorAll('.message')].find(x=>x.getBoundingClientRect().bottom>r.top+8);return{id:n.dataset.messageId,offset:n.getBoundingClientRect().top-r.top};});const before=await anchor();await api(`/conversations/${conversation.id}/messages`,accountB,{text:'阅读中段时的新消息',clientMessageId:'qa-anchor-new'},201);await a.locator('.message').filter({hasText:'阅读中段时的新消息'}).waitFor();await flushBrowserTasks(a);const after=await anchor();assert.equal(after.id,before.id);assert.ok(Math.abs(after.offset-before.offset)<4);observations.push({scenario:'history anchor',before,after});
  });
  await record('较早消息回应通过实时事件刷新并保留当前历史锚点',async()=>{
    await history(a);const target=a.locator(`[data-message-id="${originalMessage.id}"]`);await target.waitFor();await a.locator('#history-surface').evaluate(n=>n.scrollTop=300);await flushBrowserTasks(a);const anchor=()=>a.evaluate(()=>{const s=document.querySelector('#history-surface'),r=s.getBoundingClientRect(),n=[...s.querySelectorAll('.message')].find(x=>x.getBoundingClientRect().bottom>r.top+8);return{id:n.dataset.messageId,offset:n.getBoundingClientRect().top-r.top};});const before=await anchor();await api(`/conversations/${conversation.id}/messages/${before.id}/reaction`,accountB,{emoji:'jelly-thanks'});await a.locator(`[data-message-id="${before.id}"] [data-chat="reaction"][data-emoji="jelly-thanks"]`).waitFor();await flushBrowserTasks(a);const after=await anchor();assert.equal(after.id,before.id);assert.ok(Math.abs(after.offset-before.offset)<4);observations.push({scenario:'older message reaction anchor',before,after});
  });
  await record('正常动效下表情面板仅首次打开播放190ms，关闭及系统减少动态立即取消且发送正常',async()=>{
    await next(a);await a.emulateMedia({reducedMotion:'no-preference'});await a.waitForFunction(()=>document.body.dataset.motion==='on');
    await a.evaluate(()=>{window.__pickerNativeAnimate=Element.prototype.animate;window.__pickerAnimations=[];Element.prototype.animate=function(...args){const animation=Reflect.apply(window.__pickerNativeAnimate,this,args);if(this.id==='emoji-tray')window.__pickerAnimations.push(animation);return animation;};});
    try{
      const opened=await a.evaluate(()=>{document.querySelector('[data-chat="emoji"]').click();return document.getAnimations().filter(x=>x.effect?.target?.id==='emoji-tray').map(x=>({state:x.playState,duration:x.effect.getTiming().duration,frames:x.effect.getKeyframes().map(f=>({opacity:f.opacity,transform:f.transform}))}));});
      assert.equal(opened.length,1);assert.equal(opened[0].state,'running');assert.equal(opened[0].duration,190);assert.ok(opened[0].duration<=220);observations.push({scenario:'picker first open motion',animations:opened});
      const redrawCount=await a.evaluate(()=>{document.querySelector('[data-chat="category"][data-category="doodle"]').click();const input=document.querySelector('#chat-emoji-search');input.value='月亮';input.dispatchEvent(new Event('input',{bubbles:true}));return window.__pickerAnimations.length;});assert.equal(redrawCount,1,'分类或搜索重播了面板入场动画');
      const closed=await a.evaluate(()=>{document.querySelector('[data-chat="close-picker"]').click();document.querySelector('[data-chat="emoji"]').click();const animation=window.__pickerAnimations.at(-1),beforeClose=animation.playState;document.querySelector('[data-chat="close-picker"]').click();return{beforeClose,state:animation.playState,active:document.getAnimations().filter(x=>x.effect?.target?.id==='emoji-tray').length,empty:document.querySelector('#emoji-tray').childElementCount===0,hidden:document.querySelector('#emoji-tray').hidden};});assert.deepEqual(closed,{beforeClose:'running',state:'idle',active:0,empty:true,hidden:true});
      const reopened=await a.evaluate(()=>{document.querySelector('[data-chat="emoji"]').click();return{count:window.__pickerAnimations.length,state:window.__pickerAnimations.at(-1).playState};});assert.deepEqual(reopened,{count:3,state:'running'});
      await a.emulateMedia({reducedMotion:'reduce'});await a.waitForFunction(()=>document.body.dataset.motion==='off');assert.equal(await a.evaluate(()=>window.__pickerAnimations.at(-1).playState),'idle');assert.equal(await a.evaluate(()=>document.getAnimations().filter(x=>x.effect?.target?.id==='emoji-tray'&&x.playState==='running').length),0);await closeOverlays(a);await a.locator('#draft-input').fill('减少动态后仍可正式发送');await a.locator('#send-button').click();await a.locator('#self-status').filter({hasText:'已发送'}).waitFor();assert.equal((await getMessages()).filter(m=>m.text==='减少动态后仍可正式发送').length,1);
    }finally{await a.evaluate(()=>{if(window.__pickerNativeAnimate)Element.prototype.animate=window.__pickerNativeAnimate;delete window.__pickerNativeAnimate;delete window.__pickerAnimations;});await a.emulateMedia({reducedMotion:'reduce'});await closeOverlays(a);}
  });
  await record('暗色主题与减少动态效果下各控件、文字和消息保持可用',async()=>{
    await live(a);await a.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await chat(a,'emoji').click();await a.locator('[data-chat="category"][data-category="doodle"]').click();await geometry(a,'dark reduced motion');await a.screenshot({path:resolve(output,'07-dark-reduced-motion.png'),fullPage:true});await chat(a,'close-picker').click();await a.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  });
  await record('离开聊天关闭表情、弹层、媒体和短时反馈，不残留可访问内容',async()=>{
    await openMore(a);await chat(a,'codewords').click();await a.keyboard.press('Escape');await chatNavigate(a, 'back-home');assert.equal(await a.locator('#chat-modal-root,#emoji-tray,#media-viewer,.quote-reveal').count(),0);await a.locator('#chat-search').waitFor();await a.screenshot({path:resolve(output,'08-clean-home.png'),fullPage:true});
  });
  await record('所有浏览器场景没有未捕获JavaScript错误',async()=>{assert.deepEqual(errors,[]);});
}catch(error){process.exitCode=1;results.push({name:report.currentStep,passed:false,error:error.stack});console.error(error);await a?.screenshot({path:resolve(output,'initialization-or-fatal.png'),fullPage:true}).catch(()=>{});}
finally{
  for(const item of await Promise.allSettled(contexts.map(c=>c.close())))if(item.status==='rejected'){errors.push(item.reason.message);process.exitCode=1;}
  for(const item of await Promise.allSettled([browser?.close(),app?.close()]))if(item.status==='rejected'){errors.push(item.reason.message);process.exitCode=1;}
  report.complete();await report.write(process.exitCode?'failed':'passed',{origin,observations,fixture:{database:':memory:',randomPort:true,accounts:2,seedFormalMessages:75},notes:'Real Chromium DOM, HTTP, SSE, authenticated binary uploads and AudioWorklet. Microphone uses Chromium synthetic audio hardware; physical microphone, mobile OS keyboard and native device touch performance are not claimed. Composition events and reduced viewport cover client handling; actual OS IME is not automated.'});
}
