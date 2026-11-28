import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/interaction-fixes/20261017/browser');
await mkdir(output,{recursive:true});
const results=[],errors=[],observations=[],contexts=[];
let app,browser,origin,a,b,aa,bb,room,cdp,releaseSend,releasePreferences;
async function api(path,account,body,status=200){const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'zh-CN',reducedMotion:'no-preference'});contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));await page.addInitScript(token=>{
 sessionStorage.setItem('chat-ing:single:token',token);window.profileMotions=[];const animate=Element.prototype.animate;Element.prototype.animate=function(frames,options){if(this.matches('.social-scroll'))window.profileMotions.push({frames,options});return animate.call(this,frames,options);};
},account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();return page;}
async function settle(page){await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(animation=>animation.playState==='running'&&animation.effect.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})));});}
async function touch(type,x,y){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}]});}
async function openPicker(){await a.locator('[data-chat="emoji"]').click();await a.locator('#emoji-tray:not([hidden])').waitFor();await a.locator('#emoji-tray').evaluate(async node=>{await Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.playState==='running'&&animation.effect.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})));});}
async function pickup(id){await openPicker();await a.locator(`[data-chat="category"][data-category="${id.startsWith('jelly-')?'jelly':'doodle'}"]`).click();const source=a.locator(`.chat-sticker-grid [data-chat="sticker-preview"][data-sticker="${id}"]`);await source.scrollIntoViewIfNeeded();const box=await source.boundingBox();await touch('touchStart',box.x+box.width/2,box.y+box.height/2);await a.locator('.quote-drag-ghost').waitFor();await a.waitForTimeout(200);return{x:box.x+box.width/2,y:box.y+box.height/2};}
async function dragTo(start,selector){const box=await a.locator(selector).boundingBox(),end={x:box.x+box.width*.55,y:box.y+box.height*.5};for(let i=1;i<=18;i++){const t=i/18;await touch('touchMove',start.x+(end.x-start.x)*t+Math.sin(Math.PI*t)*35,start.y+(end.y-start.y)*t);}return end;}
async function clearFeedback(){await a.waitForTimeout(3700);}
try{
 app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 aa=await api('/auth/register',null,{username:'interaction_a',nickname:'小曾',password:'password123'},201);bb=await api('/auth/register',null,{username:'interaction_b',nickname:'大曾',password:'password123'},201);
 const request=await api('/friends/requests',aa,{userId:bb.user.id});await api(`/friends/requests/${request.id}/accept`,bb,{});room=await api('/conversations/friend',aa,{userId:bb.user.id});
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true});a=await client(aa);b=await client(bb);cdp=await a.context().newCDPSession(a);
 await check('消息页右滑时个人主页从左侧进入',async()=>{
  await settle(a);await touch('touchStart',65,540);for(let i=1;i<=8;i++)await touch('touchMove',65+210*i/8,540);await touch('touchEnd');await a.locator('[data-social-action="edit-profile"]').waitFor();await settle(a);
  const motions=await a.evaluate(()=>window.profileMotions);const motion=motions.find(entry=>entry.options.duration===240&&entry.frames[0].transform==='translate3d(-390px,0px,0)');assert.ok(motion,JSON.stringify(motions));observations.push({profileMotion:motion});await a.screenshot({path:resolve(output,'01-profile-from-left.png')});await a.locator('[data-social-action="back"]').first().click();await a.locator('#chat-search').waitFor();
 });
 for(const page of [a,b]){await page.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).click();await page.locator('#draft-input').waitFor();}await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
 await check('快速切换画风时高亮与内容一致，偏好保存延迟不回滚当前选择',async()=>{
  await openPicker();const gate=new Promise(resolve=>releasePreferences=resolve);let held=false;await a.route('**/api/chat/preferences',async route=>{const response=await route.fetch();if(!held&&route.request().method()==='PATCH'){held=true;await gate;}await route.fulfill({response});});
  for(const category of ['doodle','jelly','doodle','recent','favorites','doodle']){await a.locator(`[data-chat="category"][data-category="${category}"]`).click();assert.deepEqual(await a.locator('.chat-emoji-categories [aria-pressed="true"]').evaluateAll(nodes=>nodes.map(node=>node.dataset.category)),[category]);if(['jelly','doodle'].includes(category)){const ids=await a.locator('.chat-sticker-grid [data-sticker]').evaluateAll(nodes=>nodes.map(node=>node.dataset.sticker));assert.ok(ids.length>0&&ids.every(id=>id.startsWith(category+'-')),ids.join(','));}}
  await a.screenshot({path:resolve(output,'02-category-consistent.png')});releasePreferences();await a.unrouteAll({behavior:'wait'});await a.locator('[data-chat="close-picker"]').click();
 });
 await a.locator('#draft-input').fill('我的草稿保留');await a.locator('#draft-input').blur();
 await check('拖过自己的输入区不会抢焦点或压缩对方区域，取消后可立即输入',async()=>{
  const start=await pickup('jelly-hug'),before=await a.locator('#peer-panel').boundingBox();await dragTo(start,'#self-panel');await a.locator('#draft-input').evaluate(input=>input.focus());await a.waitForTimeout(80);const during=await a.locator('#peer-panel').boundingBox();assert.ok(Math.abs(before.height-during.height)<2,JSON.stringify({before,during}));assert.equal(await a.locator('#draft-input').evaluate(input=>document.activeElement===input),false);assert.equal(await a.locator('#draft-input').evaluate(input=>input.readOnly),true);await a.screenshot({path:resolve(output,'03-own-drag-stable.png')});await touch('touchCancel');await a.locator('.quote-drag-ghost').waitFor({state:'detached'});assert.equal(await a.locator('#draft-input').evaluate(input=>input.readOnly),false);await a.locator('[data-chat="close-picker"]').click();await a.locator('#draft-input').fill('取消后可以继续写');await a.locator('#draft-input').blur();observations.push({dragGeometry:{before,during}});
 });
 await check('果冻松手后立即恢复表情按钮，HTTP回执等待期间仍可切换和再发送',async()=>{
  const start=await pickup('jelly-hug');await dragTo(start,'#peer-panel');const gate=new Promise(resolve=>releaseSend=resolve);let held=false;const pattern=/\/api\/conversations\/[^/]+\/messages$/;await a.route(pattern,async route=>{if(!held){held=true;await route.fetch().then(async response=>{await gate;await route.fulfill({response});});}else await route.continue();});await touch('touchEnd');await b.locator('.quote-reveal img[src$="jelly-hug.png"]').waitFor();
  const time=Date.now();await openPicker();assert.ok(Date.now()-time<1500);await a.locator('[data-chat="category"][data-category="doodle"]').click();assert.equal(await a.locator('[data-category="doodle"]').getAttribute('aria-pressed'),'true');await a.screenshot({path:resolve(output,'04-picker-during-flight.png')});await a.locator('[data-chat="close-picker"]').click();
  const second=await pickup('jelly-thanks');await dragTo(second,'#peer-panel');await touch('touchEnd');await b.locator('.quote-reveal img[src$="jelly-thanks.png"]').waitFor();const rows=(await api(`/conversations/${room.id}/messages`,aa)).messages;assert.equal(rows.length,2);assert.equal(await a.locator('#draft-input').inputValue(),'取消后可以继续写');releaseSend();await a.unrouteAll({behavior:'wait'});await openPicker();await a.locator('[data-chat="close-picker"]').click();
 });
 await clearFeedback();
 await check('拖到自己区域发送后双方区域高度保持稳定，手绘涂鸦仍为原地渐显',async()=>{
  const start=await pickup('doodle-hug');await dragTo(start,'#self-panel');const before=await a.locator('#peer-panel').boundingBox();await touch('touchEnd');await b.locator('#peer-panel .quote-reveal img[src$="doodle-hug.png"]').waitFor();await a.waitForTimeout(100);const after=await a.locator('#peer-panel').boundingBox();assert.ok(Math.abs(before.height-after.height)<2,JSON.stringify({before,after}));assert.equal(await a.locator('.quote-flight').count(),0);assert.equal(await a.locator('#draft-input').evaluate(input=>input.readOnly),false);await a.screenshot({path:resolve(output,'05-own-drop-stable.png')});observations.push({dropGeometry:{before,after}});
 });
 assert.deepEqual(errors,[]);results.push({name:'无未捕获浏览器异常',passed:true});
 await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors,observations,scope:'Isolated real HTTP/SSE and Chromium touch gestures. Native focus, OS drag-window completion and physical animation require user verification.'},null,2));
}catch(error){process.exitCode=1;errors.push(error.stack);console.error(error);await a?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors,observations},null,2));}
finally{releaseSend?.();releasePreferences?.();for(const context of contexts)await context.close();await browser?.close();await app?.close();}
