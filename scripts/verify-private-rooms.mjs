import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { holdFirstResponse, flushBrowserTasks } from './qa-harness.mjs';
import { seedChatSession } from './chat-navigation-qa.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/private-rooms/20261018/browser');await mkdir(output,{recursive:true});
const results=[],errors=[];let app,browser,origin,a,b;
const start=Date.now();
async function api(path,account,body,status=200){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j.data;}
async function check(name,run){const at=Date.now();await run();results.push({name,passed:true,ms:Date.now()-at});console.log('PASS '+name);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'running',results,errors},null,2));}
async function joinRoom(owner,guest){
  await a.locator('[data-action="open-actions"]').click();await a.locator('[data-action="create-room"]').click();await a.locator('#room-alias').fill('青禾');await a.locator('#create-room-form button[type="submit"]').click();
  await a.locator('.invite-code').waitFor();const code=(await a.locator('.invite-code').innerText()).trim();await a.locator('#modal-root [data-action="close-modal"]').click();
  await b.locator('[data-action="open-actions"]').click();await b.locator('[data-action="join-room"]').click();await b.locator('#invite-code').fill(code);await b.locator('#guest-alias').fill('小雨');await b.locator('#join-form button[type="submit"]').click();await b.locator('.room-waiting h2').waitFor();
  assert.equal(await b.locator('#draft-input').count(),0);await a.locator('[data-action="accept-room-request"]').waitFor();
  const room=(await api('/bootstrap',owner)).conversations.find(c=>c.type==='room');await api(`/conversations/${room.id}/messages`,guest,undefined,404);
  await a.locator('[data-action="accept-room-request"]').click();await b.locator('#draft-input').waitFor();await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();return room;
}
try{
  app=await createApp({dbPath:':memory:',onError:error=>errors.push('server:'+error.message)});const{port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
  const owner=await api('/auth/register',null,{username:'privacy_web_owner',nickname:'真实主人',password:'password123'},201),guest=await api('/auth/register',null,{username:'privacy_web_guest',nickname:'真实来客',password:'password123'},201);
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
  async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));await seedChatSession(page,account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();return page;}
  a=await client(owner);b=await client(guest);let room;
  await check('从创建、别名到申请确认的完整操作，未通过申请不能读取',async()=>{room=await joinRoom(owner,guest);assert.equal(await a.locator('.chat-identity h1').innerText(),'小雨');assert.equal(await b.locator('.chat-identity h1').innerText(),'青禾');await a.screenshot({path:resolve(output,'01-live-room.png')});});
  await check('房间标题栏只有本次内容入口，隐私及举报仍可单独打开',async()=>{
    assert.equal(await a.locator('.chat-header-actions button').count(),1);
    await a.locator('.chat-header-actions').getByRole('button',{name:'本次内容',exact:true}).waitFor();
    await a.getByRole('button',{name:'房间与隐私'}).click();
    await a.locator('#modal-root [data-safety="report-user"]').click();
    await a.locator('.safety-overlay [data-safety-form="report"]').waitFor();
    assert.equal(await a.locator('.safety-overlay [name="evidenceConsent"]').count(),0);
    await a.locator('.safety-overlay header [data-safety="home"]').click();
    await a.locator('.safety-overlay [data-safety="close"]').click();
    await a.locator('#modal-root [data-action="close-modal"]').click();
  });
  const secret='PRIVATE_WEB_'+randomUUID();
  await check('持续输入、自己先写和发送后临时回看，保持输入与滚动顺畅',async()=>{
    await a.locator('#draft-input').fill(secret);await b.waitForFunction(text=>document.getElementById('peer-text')?.textContent===text,secret);
    await a.locator('[data-action="toggle-room-sharing"]').click();await a.locator('#draft-input').fill('自己先写不外发');await b.locator('#presence-label').filter({hasText:'私密起草'}).waitFor();assert.notEqual(await b.locator('#peer-text').innerText(),'自己先写不外发');await a.locator('#draft-input').fill(secret);await a.locator('[data-action="toggle-room-sharing"]').click();await b.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
    await a.locator('#send-button').click();await b.waitForFunction(text=>document.getElementById('peer-text')?.textContent===text,secret);
    await a.locator('[data-action="show-history"]').click();await a.locator('#history-surface').waitFor();assert.ok((await a.locator('#history-surface').innerText()).includes(secret));
    const message=await a.locator('.message').first();await message.dispatchEvent('contextmenu');assert.equal(await a.locator('[data-chat="copy-history-text"]').count(),0);await a.keyboard.press('Escape');
    await a.locator('[data-chat="search"]').click();await a.keyboard.press('Escape');
    await a.evaluate(()=>history.back());await a.locator('#draft-input').waitFor();
  });
  await check('窄屏和键盘缩短视口：退出、输入和发送可操作，无横向溢出',async()=>{
    for(const[width,height]of[[320,568],[390,500],[390,400],[430,844]]){await a.setViewportSize({width,height});await a.locator('#draft-input').focus();const result=await a.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,send:document.querySelector('#chat-next:not([hidden]),#send-button:not([hidden])').getBoundingClientRect().bottom,input:document.querySelector('#draft-input').getBoundingClientRect().height,viewport:innerHeight}));assert.equal(result.overflow,false);assert.ok(result.send<=result.viewport+1,JSON.stringify(result));assert.ok(result.input>=24);await a.screenshot({path:resolve(output,`02-layout-${width}-${height}.png`)});}await a.setViewportSize({width:390,height:844});await a.locator('#draft-input').blur();
  });
  await check('切后台立即遮蔽；前台须重新验证，断网仍保持遮蔽',async()=>{
    await a.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await a.locator('#room-privacy-cover').waitFor();await a.screenshot({path:resolve(output,'03-background-shield.png')});
    await a.context().setOffline(true);await a.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'visible'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});await a.locator('#room-privacy-cover').waitFor();assert.ok(await a.locator('#room-privacy-cover').isVisible());await a.context().setOffline(false);await a.locator('#room-privacy-cover').waitFor({state:'detached'});
  });
  await check('浏览器返回先确认，取消后继续写；退出后双方列表、正文、搜索与足迹均无记录',async()=>{
    await a.evaluate(()=>history.back());await a.getByRole('heading',{name:'退出并结束本次房间？'}).waitFor();await a.locator('#modal-root [data-action="close-modal"]').last().click();await a.locator('#draft-input').waitFor();
    await a.locator('[data-action="confirm-end"]').first().click();await a.locator('[data-action="end-room"]').click();await a.locator('#chat-search').waitFor();await b.locator('#chat-search').waitFor();
    for(const page of[a,b]){assert.equal((await page.locator('body').innerText()).includes(secret),false);assert.equal(await page.locator('.private-room-row').count(),0);await page.reload();await page.locator('#chat-search').waitFor();assert.equal(await page.locator('.private-room-row').count(),0);}
    assert.deepEqual((await api('/social/search?query='+encodeURIComponent(secret),owner)).messages,[]);assert.deepEqual((await api('/social/profiles/'+owner.user.id,owner)).chatCalendar.days,[]);assert.equal(app.db.prepare('SELECT COUNT(*) n FROM messages').get().n,0);await a.screenshot({path:resolve(output,'04-clean-home.png')});
  });
  await check('退出时迟到的历史响应无法复活内容，重新创建使用全新的房间',async()=>{
    room=await joinRoom(owner,guest);assert.equal(await a.locator('#draft-input').inputValue(),'');await a.locator('#draft-input').fill('迟到历史仍应消失');await a.locator('#send-button').click();
    const hold=await holdFirstResponse(a,`**/api/conversations/${room.id}/messages?limit=40*`);
    try{await a.locator('[data-action="show-history"]').click();await hold.held();await b.locator('[data-action="confirm-end"]').first().click();await b.locator('[data-action="end-room"]').click();await a.locator('#chat-search').waitFor();await hold.release();await flushBrowserTasks(a);assert.equal(await a.locator('#history-surface').count(),0);assert.equal((await a.locator('body').innerText()).includes('迟到历史仍应消失'),false);}finally{await hold.dispose();}
  });
  await check('离线退出立即清空本机，恢复网络后结束对方房间',async()=>{
    room=await joinRoom(owner,guest);await a.locator('#draft-input').fill('离线退出的草稿');await a.context().setOffline(true);await a.locator('[data-action="confirm-end"]').first().click();await a.locator('[data-action="end-room"]').click();await a.locator('#chat-search').waitFor();assert.equal((await a.locator('body').innerText()).includes('离线退出的草稿'),false);await a.context().setOffline(false);await b.locator('#chat-search').waitFor();assert.deepEqual((await api('/bootstrap',owner)).conversations,[]);
  });
  await check('关闭创建或加入弹层后，迟到回执不会重新打开房间或留下申请',async()=>{
    const createHold=await holdFirstResponse(a,'**/api/rooms');
    try{await a.locator('[data-action="open-actions"]').click();await a.locator('[data-action="create-room"]').click();await a.locator('#create-room-form button[type="submit"]').click();await createHold.held();await a.locator('#modal-root [data-action="close-modal"]').click();await createHold.release();await a.locator('.private-room-row').waitFor({state:'detached'});assert.equal(await a.locator('#draft-input').count(),0);}finally{await createHold.dispose();}
    const waiting=await api('/rooms',owner,{privacyVersion:1,alias:'等待者'},201);await a.locator(`.private-room-row[data-id="${waiting.id}"]`).click();
    const joinHold=await holdFirstResponse(b,'**/api/rooms/join');
    try{await b.locator('[data-action="open-actions"]').click();await b.locator('[data-action="join-room"]').click();await b.locator('#invite-code').fill(waiting.inviteCode);await b.locator('#join-form button[type="submit"]').click();await joinHold.held();await b.locator('#modal-root [data-action="close-modal"]').click();await joinHold.release();await b.locator('.private-room-row').waitFor({state:'detached'});assert.equal(await b.locator('.room-waiting').count(),0);await a.locator('.room-admission').waitFor({state:'detached'});}finally{await joinHold.dispose();}
    await api('/conversations/'+waiting.id+'/end',owner,{});await a.locator('#chat-search').waitFor();
  });
  assert.deepEqual(errors,[]);
}catch(error){errors.push(error.stack);process.exitCode=1;console.error(error);await a?.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify({status:errors.length?'failed':'passed',results,errors,ms:Date.now()-start,scope:'Real HTTP/SSE, two isolated mobile browser contexts. Background/foreground events and viewport keyboard geometry are simulated; this is not a physical phone IME or frame-rate measurement.'},null,2));await browser?.close();await app?.close();}
