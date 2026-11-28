import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {createQaReport} from './qa-harness.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||`artifacts/sticker-drag/${Date.now()}`),results=[],errors=[],observations=[],contexts=[];
const report=await createQaReport(resolve(output,'report.json'),{results,errors});let app,browser,origin,a,b,aa,bb,room,cdp;const sentBodies=[];
async function api(path,account,body){const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;}
async function record(name,operation){report.setStep(name);try{await operation();results.push({name,passed:true});console.log('PASS '+name);}catch(error){process.exitCode=1;results.push({name,passed:false,error:error.stack});console.error('FAIL '+name+'\n'+error.stack);await a?.screenshot({path:resolve(output,`failure-${results.length}.png`)}).catch(()=>{});}await report.write('running',{observations});}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'zh-CN',reducedMotion:'no-preference'});contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST'&&/\/conversations\/[^/]+\/messages$/.test(new URL(r.url()).pathname))sentBodies.push(JSON.parse(r.postData()));});await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();await page.locator('[data-connection-label][data-connected="true"]').waitFor();await page.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).click();await page.locator('#draft-input').waitFor();return page;}
const messages=async()=> (await api(`/conversations/${room.id}/messages`,aa)).messages;
async function openPicker(){if(await a.locator('#chat-modal-root').count())await a.keyboard.press('Escape');if(await a.locator('#emoji-tray[hidden]').count())await a.locator('[data-chat="emoji"]').click();await a.locator('#emoji-tray:not([hidden])').waitFor();await a.locator('[data-chat="category"][data-category="jelly"]').click();}
async function touch(type,x,y){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1,radiusX:3,radiusY:3,force:1}]});}
async function pickup(id='jelly-hug'){await openPicker();if(id.startsWith('doodle-'))await a.locator('[data-chat="category"][data-category="doodle"]').click();const source=a.locator(`[data-chat="sticker-preview"][data-sticker="${id}"]`);await source.scrollIntoViewIfNeeded();const r=await source.boundingBox();await touch('touchStart',r.x+r.width/2,r.y+r.height/2);await a.waitForTimeout(430);await a.locator('#live-surface.is-dragging-sticker').waitFor();await a.waitForTimeout(180);}
async function aim(){const r=await a.locator('#peer-panel').boundingBox();const x=r.x+r.width*.66,y=r.y+42+(r.height-60)*.45;await touch('touchMove',x,y);await a.locator('#peer-panel.is-drop-valid').waitFor();return{x,y};}
async function release(){await touch('touchEnd');await a.locator('.quote-drag-ghost').waitFor({state:'detached'});}
try{
  await mkdir(output,{recursive:true});app=await createApp({dbPath:':memory:'});const address=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${address.port}`;
  aa=await api('/auth/register',null,{username:'drag_sender',nickname:'小月',password:'drag-test-2026'});bb=await api('/auth/register',null,{username:'drag_recipient',nickname:'小云',password:'drag-test-2026'});room=await api('/rooms',aa,{privacyVersion:1,});await api('/rooms/join',bb,{privacyVersion:1,inviteCode:room.inviteCode});
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true});a=await client(aa);b=await client(bb);cdp=await a.context().newCDPSession(a);
  await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await b.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
  await a.locator('#draft-input').fill('拖放时不应一起发送的文字');await b.locator('#draft-input').fill('接收者仍在写');
  await record('表情面板打开双方区域仍等高，正确切换两套画风资源',async()=>{
    await openPicker();const measure=await a.evaluate(()=>({peer:document.querySelector('#peer-panel').getBoundingClientRect().height,own:document.querySelector('#self-panel').getBoundingClientRect().height}));observations.push(measure);assert.ok(Math.abs(measure.peer-measure.own)<2,JSON.stringify(measure));
    assert.equal(await a.locator('[data-chat="sticker-preview"]').count(),24);await a.locator('[data-chat="category"][data-category="doodle"]').click();assert.ok((await a.locator('[data-chat="sticker-preview"] img').first().getAttribute('src')).includes('/doodle-'));await a.locator('[data-chat="category"][data-category="jelly"]').click();await a.screenshot({path:resolve(output,'picker-equal-halves.png')});
  });
  await record('真实触摸长按拿起，面板下滑隐藏，双方恢复上下各半',async()=>{
    await pickup();assert.equal(await a.locator('#emoji-tray').isHidden(),true);const value=await a.evaluate(()=>{const p=document.querySelector('#peer-panel').getBoundingClientRect(),s=document.querySelector('#self-panel').getBoundingClientRect();return{peer:p.height,own:s.height};});assert.ok(Math.abs(value.peer-value.own)<2,JSON.stringify(value));assert.ok(value.peer>240);await aim();await a.screenshot({path:resolve(output,'held-sticker-target.png')});
  });
  await record('松手正式发送一次且双方显示对应落点，文字与输入区保持',async()=>{
    await release();await b.locator('#self-panel .quote-reveal.is-placed').waitFor();await a.locator('#peer-panel .quote-reveal.is-placed').waitFor();
    const rows=await messages();assert.equal(rows.length,1);assert.equal(rows[0].stickerId,'jelly-hug');assert.equal(rows[0].text,'');assert.ok(rows[0].placement);assert.equal(await a.locator('#draft-input').inputValue(),'拖放时不应一起发送的文字');assert.equal(await b.locator('#draft-input').inputValue(),'接收者仍在写');assert.equal(await a.locator('#chat-modal-root').count(),0);
    for(const page of [a,b]){const side=page===a?'peer-panel':'self-panel';const placement=await page.evaluate(async({side,point})=>{const{stickerStage,stickerFrame}=await import('/sticker-drag.js'),root=document.getElementById(side),frame=stickerFrame(stickerStage(root),point),actual=root.querySelector('.quote-reveal').getBoundingClientRect();return{expected:frame,actual:actual.toJSON()};},{side,point:rows[0].placement});assert.ok(Math.abs(placement.expected.x-placement.actual.x)<2&&Math.abs(placement.expected.y-placement.actual.y)<2,JSON.stringify(placement));observations.push({side,...placement});}
    await b.waitForTimeout(950);await b.screenshot({path:resolve(output,'recipient-placed-halo.png')});
  });
  await record('长按拖出有效区域松手取消，并恢复原表情面板',async()=>{
    const before=(await messages()).length;await pickup('jelly-listening');await touch('touchMove',5,130);await release();await a.locator('#emoji-tray:not([hidden])').waitFor();assert.equal((await messages()).length,before);assert.equal(await a.locator('.quote-drop-marker,.quote-drag-ghost').count(),0);
  });
  await record('按住前普通上滑仍可滚动，绝不误发',async()=>{
    await openPicker();const source=a.locator('[data-chat="sticker-preview"]').nth(1),r=await source.boundingBox();await touch('touchStart',r.x+r.width/2,r.y+r.height/2);await touch('touchMove',r.x+r.width/2,r.y+r.height/2-65);await touch('touchEnd');await a.waitForTimeout(420);assert.equal(await a.locator('.quote-drag-ghost').count(),0);assert.equal((await messages()).length,1);assert.ok(await a.locator('#chat-picker-results').evaluate(n=>n.scrollTop)>0,'ordinary touch scrolling stopped working');
  });
  await record('拖放失败只重试贴纸，使用同一消息标识，不发送草稿',async()=>{
    let fail=true;const pattern=/\/api\/conversations\/[^/]+\/messages$/;
    await a.route(pattern,async route=>{if(route.request().method()==='POST'&&fail){fail=false;return route.abort('failed');}await route.continue();});
    try{await pickup('jelly-thanks');await aim();await release();await a.locator('[data-chat="retry-placed"]').waitFor();const failed=sentBodies.at(-1);assert.equal((await messages()).length,1);await a.locator('[data-chat="retry-placed"]').click();await a.locator('#chat-placement-status').filter({hasText:'贴纸未确认'}).waitFor({state:'hidden'});const rows=await messages();assert.equal(rows.length,2);assert.equal(rows.at(-1).clientMessageId,failed.clientMessageId);assert.equal(rows.at(-1).text,'');assert.equal(await a.locator('#draft-input').inputValue(),'拖放时不应一起发送的文字');}
    finally{await a.unroute(pattern);}
  });
  await record('Escape与离开会取消拿起状态，不残留悬浮层或自动发送',async()=>{
    await pickup('doodle-hug').catch(async()=>{await touch('touchCancel');throw new Error('pickup failed');});
    await a.keyboard.press('Escape');assert.equal(await a.locator('.quote-drag-ghost').count(),0);await touch('touchEnd');
    await pickup();await a.goBack();await touch('touchEnd');await a.locator('#chat-search').waitFor();assert.equal(await a.locator('.quote-drag-ghost,.quote-drop-marker').count(),0);assert.equal((await messages()).length,2);
  });
  await record('无未捕获浏览器异常',async()=>assert.deepEqual(errors,[]));
}catch(error){process.exitCode=1;errors.push(error.stack);console.error(error);}
finally{for(const c of contexts)await c.close();await browser?.close();await app?.close();report.complete();await report.write(process.exitCode?'failed':'passed',{observations,notes:'Actual Chromium mobile touch events via CDP, real isolated HTTP/SSE and memory DB. Native phone gestures are not claimed by this browser run.'});}
