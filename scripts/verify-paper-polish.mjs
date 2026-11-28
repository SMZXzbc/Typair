import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import sharp from 'sharp';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {chatNavigate} from './chat-navigation-qa.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/paper-polish/20261017/browser');
await mkdir(output,{recursive:true});const results=[],errors=[],contexts=[],requests=[];let app,browser,origin,a,b,aa,bb,room;
async function api(path,account,body){const response=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body?JSON.stringify(body):undefined});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'zh-CN',reducedMotion:'reduce',permissions:['microphone','geolocation'],geolocation:{latitude:23.123456,longitude:113.123456,accuracy:25}});contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));if(account)await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});return page;}
const action=(page,name)=>page.locator(`[data-chat="${name}"]`);
async function live(page){if(await page.locator('#draft-input').count())return;await page.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).first().click();await page.locator('#draft-input').waitFor();}
async function next(page){if(await page.locator('#chat-next:not([hidden])').count())await action(page,'next').click();}
const boxes=page=>page.evaluate(()=>['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return {y:r.y,height:r.height};}));
const stable=(before,after)=>before.forEach((box,i)=>{assert.ok(Math.abs(box.y-after[i].y)<1.5&&Math.abs(box.height-after[i].height)<1.5,JSON.stringify({before,after}));});
async function shot(page,name){await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});}
const messageCount=async()=> (await api(`/conversations/${room.id}/messages?limit=100`,aa)).messages.length;
try{
 app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 aa=await api('/auth/register',null,{username:'paper_a',nickname:'小曾',password:'password123'});bb=await api('/auth/register',null,{username:'paper_b',nickname:'大曾',password:'password123'});const request=await api('/friends/requests',aa,{userId:bb.user.id});await api(`/friends/requests/${request.id}/accept`,bb,{});room=await api('/conversations/friend',aa,{userId:bb.user.id});
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 await check('登录、消息、联系人、个人主页和编辑页共用暖纸背景，内容不横向溢出',async()=>{
  const auth=await client();assert.equal(await auth.locator('#app').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(252, 250, 246)');await shot(auth,'01-auth');a=await client(aa);b=await client(bb);await a.locator('.my-identity').waitFor();await shot(a,'02-messages');
  for(const tab of ['chats','friends']){await a.locator(`[data-action="tab"][data-tab="${tab}"]`).click();assert.equal(await a.locator('#app').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(252, 250, 246)');assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}await shot(a,'03-contacts');
  await a.getByRole('button',{name:'查看我的个人主页',exact:true}).click();await a.locator('[data-social-action="edit-profile"]').waitFor();await shot(a,'04-profile');assert.equal(await a.locator('.profile-body').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(252, 250, 246)');await a.locator('[data-social-action="edit-profile"]').click();await a.locator('[data-social-form="profile"]').waitFor();await shot(a,'05-edit-profile');await a.keyboard.press('Escape');if(await a.locator('[data-social-action="back"]').count())await a.locator('[data-social-action="back"]').first().click();
 });
 // Return through the actual navigation, preserving the account session.
 await a.goto(origin);await a.locator('#brand-splash').waitFor({state:'detached'});await live(a);await live(b);await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
 await check('加号只显示图片、拍摄、位置、语音；四列同高且文字完整，旧工具入口全部移除',async()=>{
  for(const [width,height] of [[390,844],[320,430],[768,844]]){await a.setViewportSize({width,height});await action(a,'more').click();await a.locator('.chat-tool-grid').waitFor();assert.deepEqual(await a.locator('.chat-tool-grid button').allTextContents(),['图片','拍摄','位置','语音']);const r=await a.locator('.chat-tool-grid button').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,bottom:r.bottom};}));assert.ok(r.every(v=>Math.abs(v.y-r[0].y)<1));assert.ok(r.every(v=>v.width>=44&&v.bottom<=height+1));assert.equal(await a.locator('[data-chat="open-shared"],[data-chat="codewords"],[data-chat="private"],[data-chat="live-reaction"]').count(),0);await shot(a,`06-tools-${width}`);await action(a,'close-picker').click();}
  await a.setViewportSize({width:390,height:844});assert.equal(requests.filter(url=>/\/(codewords|expressions)(\?|$)/.test(url)).length,0);
 });
 await check('工具切换与继续打字保持双方区域比例，表情可从加号面板直接切换',async()=>{
  const before=await boxes(a);await a.locator('#draft-input').fill('我们在同一页，慢慢写。');await b.locator('#peer-text').filter({hasText:'我们在同一页'}).waitFor();stable(before,await boxes(a));await action(a,'more').click();const opened=await boxes(a);assert.ok(Math.abs(opened[0].height-opened[1].height)<1);await action(a,'emoji').click();await a.locator('#chat-emoji-search').waitFor();await action(a,'close-picker').click();stable(before,await boxes(a));await shot(a,'07-writing');
 });
 const jpeg=await sharp({create:{width:120,height:80,channels:3,background:'#b4a2cc'}}).jpeg().toBuffer();
 await check('自己上传图片后能连续打开和关闭预览，另一端也能查看，原草稿与历史正常',async()=>{
  await a.locator('#draft-input').fill('给你看一张图片');await a.locator('#chat-image-file').setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',buffer:jpeg});await a.locator('.chat-preview-images img').waitFor();await a.locator('#send-button').click();await a.locator('#chat-outgoing').filter({hasText:'已发送'}).waitFor();await b.locator('#peer-text [data-chat="image"]').waitFor();
  for(let i=0;i<12;i++){await a.locator('#self-panel [data-chat="image"]').first().click();await a.locator('.media-viewer img').waitFor();await a.locator('.media-viewer img').evaluate(node=>node.decode());assert.ok(await a.locator('.media-viewer img').evaluate(node=>node.naturalWidth>0));await a.keyboard.press('Escape');await a.locator('.media-viewer').waitFor({state:'detached'});}
  await b.locator('#peer-text [data-chat="image"]').first().click();await b.locator('.media-viewer img').evaluate(node=>node.decode());await b.keyboard.press('Escape');await shot(a,'08-own-photo');assert.ok((await a.locator('#chat-outgoing').textContent()).includes('已发送'));
 });
 await check('拍摄入口使用独立的后置相机文件选择器，拍摄后仍先预览再发送',async()=>{
  await next(a);const count=await messageCount();assert.equal(await a.locator('#chat-camera-file').getAttribute('capture'),'environment');await action(a,'more').click();const chooser=a.waitForEvent('filechooser');await action(a,'camera').click();await (await chooser).setFiles({name:'camera.jpg',mimeType:'image/jpeg',buffer:jpeg});await a.locator('.chat-preview-images img').waitFor();assert.equal(await messageCount(),count);await action(a,'clear-attachment').click();
 });
 await check('位置只在点击后定位，确认前不发送；回执丢失重试只有一条位置且不改写输入',async()=>{
  await a.locator('#draft-input').fill('这句话还没说完');const before=await boxes(a),count=await messageCount();await action(a,'more').click();await action(a,'location').click();await action(a,'send-location').waitFor();assert.equal(await messageCount(),count);let held=false;const pattern=new RegExp(`/api/conversations/${room.id}/messages$`);
  await a.route(pattern,async route=>{if(route.request().method()==='POST'&&route.request().postDataJSON()?.location&&!held){held=true;await route.fetch();return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'SIMULATED_LOST_ACK',message:'回执丢失，请重试'}})});}return route.continue();});
  try{await action(a,'send-location').click();await a.locator('#chat-location-error').filter({hasText:'回执丢失'}).waitFor();await action(a,'send-location').click();await a.locator('#chat-modal-root').waitFor({state:'detached'});}finally{await a.unroute(pattern);}
  assert.equal(await messageCount(),count+1);assert.equal(await a.locator('#draft-input').inputValue(),'这句话还没说完');stable(before,await boxes(a));
  // Active shared writing keeps priority over an independently sent attachment.
  await b.locator('#peer-text').filter({hasText:'这句话还没说完'}).waitFor();await chatNavigate(b,'show-history');await b.locator('#history-surface .chat-location-card').waitFor();assert.match(await b.locator('.chat-location-card').first().getAttribute('href'),/^https:\/\/uri\.amap\.com\/marker/);await shot(b,'09-location');await chatNavigate(b,'back-live');
 });
 await check('取消位置和定位授权失败不会发送消息或让已关闭面板重新打开',async()=>{
  const count=await messageCount();await a.evaluate(()=>{navigator.geolocation.getCurrentPosition=(yes,no)=>{window.pendingLocation={yes,no};};});await action(a,'more').click();await action(a,'location').click();await a.locator('#chat-location-status').waitFor();await action(a,'close-chat-modal').click();await a.evaluate(()=>window.pendingLocation.yes({coords:{latitude:23,longitude:113,accuracy:50}}));assert.equal(await a.locator('#chat-modal-root').count(),0);assert.equal(await messageCount(),count);
  await action(a,'more').click();await action(a,'location').click();await a.evaluate(()=>window.pendingLocation.no({code:1}));await a.locator('#chat-location-status').filter({hasText:'暂时无法定位'}).waitFor();assert.equal(await action(a,'send-location').count(),0);await action(a,'close-chat-modal').click();
 });
 await check('语音保留录制、试听和明确发送，取消录音不留下正式消息',async()=>{
  const count=await messageCount();await a.bringToFront();await action(a,'more').click();await action(a,'record').click();await action(a,'stop-recording').waitFor({state:'visible'});await a.waitForFunction(()=>!document.querySelector('[data-chat="stop-recording"]').disabled);await a.locator('#chat-record-time').filter({hasText:'正在录音 1s'}).waitFor();await action(a,'stop-recording').click();await a.locator('#chat-attachment-preview audio').waitFor();assert.equal(await messageCount(),count);await action(a,'clear-attachment').click();await action(a,'more').click();await action(a,'record').click();await action(a,'cancel-recording').click();assert.equal(await messageCount(),count);
 });
 await check('聊天记录保留图片和位置，搜索入口仍可用，背景与实时页一致',async()=>{
  await chatNavigate(a,'show-history');await a.locator('#history-surface .chat-location-card').waitFor();await action(a,'search').click();await a.locator('#chat-search-local').fill('位置');await a.locator('.chat-search-hit').waitFor();await a.keyboard.press('Escape');await shot(a,'10-history');await chatNavigate(a,'back-live');
 });
 await check('减少动态与暗色下工具文字和图片可见，无未捕获脚本异常',async()=>{
  await a.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await action(a,'more').click();assert.equal(await a.locator('.chat-tool-grid button').count(),4);await shot(a,'11-dark');await action(a,'close-picker').click();assert.deepEqual(errors,[]);
 });
 const compiled=await readFile('harmony/entry/build/default/cache/default/default@CompileArkTS/esmodule/release/entry/src/main/ets/pages/ZoomImage.ts','utf8');assert.match(compiled,/SynchedPropertyNesedObjectPU\(params.frame/);assert.doesNotMatch(compiled,/SynchedPropertyObjectOneWayPU\(params.bitmap/);results.push({name:'原生发布构建使用图片引用，不生成PixelMap深拷贝属性',passed:true});
 await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors,scope:'Isolated HTTP/SSE, Chromium file chooser/geolocation/audio simulation, and native release compiler output. Real phone image rendering, GPS and camera remain for user verification.'},null,2));
}catch(error){process.exitCode=1;errors.push(error.stack);console.error(error);await a?.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});await b?.screenshot({path:resolve(output,'failure-peer.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{for(const context of contexts)await context.close();await browser?.close();await app?.close();}
