import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {chatNavigate,seedChatSession} from './chat-navigation-qa.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/chat-layout/20261017/browser');await mkdir(output,{recursive:true});
const results=[],errors=[];let app,browser,page,peerPage,origin;
async function api(path,account,body,status=200){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function touchSwipe(target,dx,dy=0){const box=await target.boundingBox();assert.ok(box);const x=dx>0?box.x+Math.min(65,box.width*.25):box.x+Math.min(box.width-84,300),y=box.y+box.height/2,cdp=await page.context().newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/8,y:y+dy*i/8,id:1}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();}
try{
 app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 const owner=await api('/auth/register',null,{username:'layout_owner',nickname:'小曾',password:'password123'},201),peer=await api('/auth/register',null,{username:'layout_peer',nickname:'大曾',password:'password123'},201),request=await api('/friends/requests',owner,{userId:peer.user.id});await api(`/friends/requests/${request.id}/accept`,peer,{});const room=await api('/conversations/friend',owner,{userId:peer.user.id});
 await api(`/conversations/${room.id}/messages`,peer,{text:'你还记得我是谁吗 🥹🥹😄🌙',clientMessageId:randomUUID()},201);
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
 async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});const tab=await context.newPage();tab.setDefaultTimeout(8000);tab.on('pageerror',e=>errors.push(e.message));
   await seedChatSession(tab,account.token);
   await tab.goto(origin);await tab.locator('#brand-splash').waitFor({state:'detached'});await tab.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).click();await tab.locator('#draft-input').waitFor();return tab;
 }
 page=await client(owner);
 await page.evaluate(()=>{window.gestureTrace=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])document.querySelector('#app').addEventListener(type,event=>window.gestureTrace.push({type,x:event.clientX,y:event.clientY,primary:event.isPrimary,pointer:event.pointerType,target:event.target.id||event.target.className,selected:getSelection()?.isCollapsed}),true)});
 await check('头像居中，顶部直接显示邀请和历史，聊天纸页省略重复标签',async()=>{
   const actions=await page.locator('.chat-header-actions button').evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')));
   assert.deepEqual(actions,['邀请来同页坐一会儿','聊天记录']);
   assert.equal(await page.locator('.chat-topbar [data-action="back-home"],.chat-header-more').count(),0);
   const center=await page.locator('.chat-identity').evaluate(n=>{const r=n.getBoundingClientRect(),p=n.closest('header').getBoundingClientRect();return Math.abs(r.x+r.width/2-p.x-p.width/2)});
   assert.ok(center<2);assert.doesNotMatch(await page.locator('.chat-topbar').innerText(),/左滑|右滑/);
   assert.doesNotMatch(await page.locator('#peer-panel').innerText(),/大曾|展开阅读|已发送|已留下/);
   assert.equal(await page.locator('#self-panel .panel-head').count(),0);
   await page.locator('#peer-text').filter({hasText:'你还记得我是谁吗'}).waitFor();
   await page.screenshot({path:resolve(output,'01-centered-chat.png')});
 });
 peerPage=await client(peer);await page.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await page.locator('#draft-input').fill('你好你好');await page.locator('#draft-input').blur();await page.locator('#live-surface:not(.is-editing)').waitFor();
 await check('扩写手柄在加号左侧并能打开扩写',async()=>{
   const tools=await page.locator('.chat-toolbar .icon-btn').evaluateAll(buttons=>buttons.map(button=>button.dataset.chat || button.dataset.challengeAction));
   assert.deepEqual(tools,['emoji','pen','open','more']);
   const game=page.getByRole('button',{name:'一起扩写',exact:true});
   assert.equal(await game.locator('svg').count(),1);
   await game.click();
   await page.locator('#chat-modal-root').getByText('一起扩写',{exact:true}).waitFor();
   await page.locator('[data-chat="close-chat-modal"]').click();
 });
 await check('真实触摸左滑打开历史，右滑返回实时聊天并保留草稿',async()=>{await touchSwipe(page.locator('#peer-panel'),-220);await page.locator('#history-surface').waitFor();await touchSwipe(page.locator('#history-surface'),220);await page.locator('#draft-input').waitFor();assert.equal(await page.locator('#draft-input').inputValue(),'你好你好');});
 await check('输入框内横向选字不翻页，竖向滚动不切页面',async()=>{await touchSwipe(page.locator('#draft-input'),-160);assert.equal(await page.locator('#draft-input').count(),1);await page.evaluate(()=>getSelection()?.removeAllRanges());await page.locator('#draft-input').blur();await touchSwipe(page.locator('#peer-panel'),5,90);assert.equal(await page.locator('#history-surface').count(),0);});
 await check('中文候选未确认时不会触发翻页',async()=>{await page.locator('#draft-input').dispatchEvent('compositionstart',{data:'nihao'});await touchSwipe(page.locator('#peer-panel'),210);assert.equal(await page.locator('#draft-input').count(),1);await page.locator('#draft-input').dispatchEvent('compositionend',{data:'你好'});await page.locator('#draft-input').blur();});
 await check('点击右上角时钟直接打开聊天记录，搜索在历史页',async()=>{
   await page.locator('.chat-header-actions').getByRole('button',{name:'聊天记录',exact:true}).click();
   await page.locator('#history-surface').waitFor();
   await page.getByRole('button',{name:'搜索聊天记录',exact:true}).waitFor();
   await chatNavigate(page,'back-live');await page.locator('#draft-input').waitFor();
 });
 await check('输入模式优先保留自己的区域，发送按钮在可见视口内',async()=>{for(const [width,height]of [[320,500],[390,500],[390,400],[430,550]]){await page.setViewportSize({width,height});await page.locator('#draft-input').focus();const g=await page.evaluate(()=>{const own=document.querySelector('#self-panel').getBoundingClientRect(),input=document.querySelector('#draft-input').getBoundingClientRect(),send=document.querySelector('#send-button').getBoundingClientRect(),peer=document.querySelector('#peer-panel').getBoundingClientRect();return {own:own.toJSON(),input:input.toJSON(),send:send.toJSON(),peer:peer.toJSON(),height:innerHeight,width:innerWidth,scroll:document.documentElement.scrollWidth}});assert.ok(g.own.height>=g.peer.height);assert.ok(g.input.height>=30);assert.ok(g.send.bottom<=g.height+1);assert.ok(g.input.bottom<=g.height+1);assert.ok(g.scroll<=g.width+1);await page.screenshot({path:resolve(output,`02-input-layout-${width}-${height}.png`)});}await page.setViewportSize({width:390,height:844});await page.locator('#draft-input').blur();});
 await check('右滑返回实际来源，不产生额外消息',async()=>{const count=(await api(`/conversations/${room.id}/messages`,owner)).messages.length;await touchSwipe(page.locator('.chat-topbar'),220);await page.locator('#chat-search').waitFor();assert.equal((await api(`/conversations/${room.id}/messages`,owner)).messages.length,count);});
 await check('对方留在扩写时持续提示，保留手柄圆点、草稿和输入焦点',async()=>{
   await page.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).click();
   const input=page.locator('#draft-input');
   await input.fill('这句聊天草稿要保留');
   await page.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
   await peerPage.locator('[data-challenge-action="open"]').click();
   await peerPage.locator('#challenge-rules-start').click();
   await peerPage.locator('#challenge-peer').waitFor({state:'visible'});
   const banner=page.locator('.challenge-join-reminder'), entry=page.locator('[data-challenge-action="open"]');
   await banner.getByText('大曾在扩写').waitFor();
   assert.doesNotMatch(await page.locator('#presence-label').innerText(),/私密起草/);
   assert.equal(await input.evaluate(node=>document.activeElement===node),true);
   await page.screenshot({path:resolve(output,'03-challenge-reminder.png')});
   await page.waitForTimeout(4500);
   assert.equal(await banner.isVisible(),true);
   assert.equal(await entry.getAttribute('data-peer-challenge'),'true');
   await banner.getByRole('button',{name:'去扩写'}).click();
   await page.locator('#challenge-peer').waitFor({state:'visible'});
   await banner.waitFor({state:'hidden'});
   assert.equal(await page.locator('#challenge-stage').innerText(),await peerPage.locator('#challenge-stage').innerText());
   assert.equal(await entry.getAttribute('data-peer-challenge'),'false');
   await page.locator('[data-challenge-action="back"]').click();
   await input.waitFor({state:'visible'});
   assert.equal(await input.inputValue(),'这句聊天草稿要保留');
   assert.equal(await entry.getAttribute('data-peer-challenge'),'false');
   await banner.getByText('大曾在扩写').waitFor();
   await peerPage.locator('[data-challenge-action="back"]').click();
   await banner.waitFor({state:'hidden'});
   await peerPage.locator('[data-challenge-action="open"]').click();
   await page.locator('[data-challenge-action="open"][data-peer-challenge="true"]').waitFor();
   await banner.getByText('大曾在扩写').waitFor();
   await peerPage.locator('[data-challenge-action="back"]').click();
   await page.locator('[data-challenge-action="open"][data-peer-challenge="false"]').waitFor();
   await banner.waitFor({state:'hidden'});
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors,keyboardScope:'Viewport resizing/focus simulations only. No system IME transparency or physical keyboard test.'},null,2));
}catch(error){errors.push(error.stack);process.exitCode=1;console.error(error);if(page)await writeFile(resolve(output,'gesture-trace.json'),JSON.stringify(await page.evaluate(()=>window.gestureTrace),null,2)).catch(()=>{});await page?.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{await browser?.close();await app?.close();}
