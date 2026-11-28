import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {LEGAL_VERSION} from '../server/legal.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {chatNavigate} from './chat-navigation-qa.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/home-actions/20261017/browser');await mkdir(output,{recursive:true});
const results=[],errors=[];let app,browser,page,origin;
async function api(path,account,body,status=200){const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
const row=id=>page.locator(`.conversation-shell[data-id="${id}"]`);
async function swipe(id,direction){
 let box;for(let attempt=0;attempt<15&&!box;attempt++){await row(id).waitFor({state:'visible'});box=await row(id).boundingBox();if(!box)await page.waitForTimeout(20);}assert.ok(box,'Conversation row must remain visible after an asynchronous refresh');
 const session=await page.context().newCDPSession(page),start=direction>0?box.x+70:box.x+box.width-52,end=direction>0?box.x+box.width-25:box.x+50,y=box.y+box.height/2;
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y,id:1}]});
 for(let i=1;i<=8;i++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+(end-start)*i/8,y,id:1}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await session.detach();if(direction<0)await row(id).locator('.conversation-actions').waitFor({state:'visible'});
}
async function screenSwipe(direction,dy=0){
 const box=await page.locator('.page-content').boundingBox(),x=direction>0?box.x+60:box.x+box.width-60,y=box.y+box.height-65,cdp=await page.context().newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
 for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+direction*200*i/8,y:y+dy*i/8,id:1}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
}
try{
 app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 const owner=await api('/auth/register',null,{username:'swipe_owner',nickname:'小曾',password:'password123'},201),peer=await api('/auth/register',null,{username:'swipe_peer',nickname:'大曾C',password:'password123'},201);
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'zh-CN',reducedMotion:'reduce'});page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(({token, version}) => {
   sessionStorage.setItem('chat-ing:single:token', token);
   localStorage.setItem('typair:legal-consent', JSON.stringify({policyVersion:version,termsVersion:version,ageBand:'adult',privacy:true,terms:true,acceptedAt:new Date().toISOString()}));
 }, {token:owner.token,version:LEGAL_VERSION});
 await page.goto(origin);await page.locator('#chat-search').waitFor();await page.locator('#brand-splash').waitFor({state:'detached'});
 await check('空消息列表只保留一句提示，通过右上角加号开始聊天',async()=>{assert.equal(await page.locator('#conversation-list .empty-list-hint').textContent(),'点击右上角 ＋，开始聊天');assert.equal(await page.locator('#conversation-list button,#conversation-list h2,#conversation-list .first-conversation').count(),0);await page.locator('[data-action="open-actions"]').click();await page.locator('[role="menuitem"][data-action="find-friend"]').waitFor();await page.keyboard.press('Escape');});
 const request=await api('/friends/requests',owner,{userId:peer.user.id});await api(`/friends/requests/${request.id}/accept`,peer,{});const room=await api('/conversations/friend',owner,{userId:peer.user.id});
 await api(`/conversations/${room.id}/messages`,owner,{text:'在列表里直接接着聊',clientMessageId:randomUUID()},201);await row(room.id).waitFor();
 await check('异步加载后的第一条聊天紧接搜索框',async()=>{assert.equal(await page.locator('#conversation-list .empty-state').count(),0);const search=await page.locator('#chat-search').boundingBox(),first=await row(room.id).boundingBox();assert.ok(first.y-search.y-search.height<55);await page.screenshot({path:resolve(output,'01-clean-messages.png')});});
 await check('两处搜索只匹配显示名，结果不重复并可一键清空',async()=>{
   const search=page.locator('#chat-search'),clear=page.getByRole('button',{name:'清空搜索'});
   await search.fill(' c ');
   assert.deepEqual(await page.locator('.conversation .name').allTextContents(),['大曾C']);
   assert.equal(await page.locator('#global-search-results,.global-results').count(),0);
   await row(room.id).locator('.conversation').click();
   await page.locator('[data-action="show-history"]').click();
   await page.getByRole('button',{name:'搜索聊天记录'}).click();
   await page.locator('#chat-search-local').fill('直接接着聊');
   await page.locator('#chat-search-results [data-chat="locate"]').click();
   await page.locator('#history-surface .message mark').filter({hasText:'直接接着聊'}).waitFor();
   await chatNavigate(page,'back-home');
   assert.equal(await search.inputValue(),' c ');
   for(const query of ['swipe_peer','直接接着聊']){
     await search.fill(query);
     assert.equal(await page.locator('#conversation-list .search-empty').textContent(),'没有匹配的聊天');
   }
   await clear.click();
   assert.equal(await search.inputValue(),'');
   await row(room.id).waitFor();
   await search.blur();
   await page.locator('[data-tab="friends"]').click();
   const contacts=page.locator('#contact-search');
   await contacts.fill('swipe_peer');
   assert.equal(await page.locator('#contact-groups .search-empty').textContent(),'没有匹配的联系人');
   await contacts.fill('曾');
   assert.equal(await page.locator('.contact-row').count(),1);
   await contacts.fill('c');
   assert.equal(await page.locator('.contact-row').count(),1);
   await clear.click();
   assert.equal(await contacts.inputValue(),'');
   await contacts.blur();
   await page.locator('[data-tab="chats"]').click();
 });
 await check('联系人非空时保留普通列表及搜索框下的好友申请入口',async()=>{await page.locator('[data-action="tab"][data-tab="friends"]').click();await page.locator('.contact-row').waitFor();assert.equal(await page.locator('.contacts-wrap .first-conversation').count(),0);assert.equal(await page.locator('.contacts-wrap .empty-state').count(),0);await page.screenshot({path:resolve(output,'02-clean-contacts.png')});await page.locator('.contacts-page .search-box + [data-action="friend-requests"]').click();await page.getByRole('dialog').waitFor();await page.locator('[data-action="close-modal"]').click();await page.locator('[data-tab="chats"]').click();});
 await check('聊天行仅左滑从右侧显示三项，点击标为未读不误切页',async()=>{await swipe(room.id,-1);assert.deepEqual(await row(room.id).locator('.conversation-actions button').allTextContents(),['标为未读','不显示','删除']);assert.ok(Number(await row(room.id).getAttribute('data-offset'))<0);assert.equal(await page.locator('#chat-search').count(),1);await page.screenshot({path:resolve(output,'03-swipe-left.png')});await row(room.id).locator('[data-action="conversation-read"]').click();await row(room.id).locator('.unread-count').waitFor();assert.equal(await page.locator('#draft-input').count(),0);await page.reload();await row(room.id).locator('.unread-count').waitFor();});
 await check('菜单展开后向右滑只收起，不打开主页或聊天',async()=>{await swipe(room.id,-1);await swipe(room.id,1);assert.equal(await page.locator('.conversation-shell.is-open').count(),0);assert.equal(await page.locator('#chat-search').count(),1);assert.equal(await page.locator('#draft-input').count(),0);});
 await check('未展开的消息行右滑打开本人主页，没有左侧菜单',async()=>{await swipe(room.id,1);await page.locator('[data-social-action="edit-profile"]').waitFor();assert.equal(await page.locator('.conversation-actions').count(),0);await page.screenshot({path:resolve(output,'04-right-to-profile.png')});await page.locator('[data-social-action="back"]').first().click();await row(room.id).waitFor();});
 await check('消息页空白左滑切联系人，联系人右滑回消息',async()=>{await screenSwipe(-1);await page.locator('#contact-search').waitFor();assert.equal(await page.locator('#draft-input').count(),0);await screenSwipe(1);await page.locator('#chat-search').waitFor();});
 await check('消息页空白右滑打开本人主页并可返回消息',async()=>{await screenSwipe(1);await page.locator('[data-social-action="edit-profile"]').waitFor();await page.locator('[data-social-action="back"]').first().click();await page.locator('#chat-search').waitFor();});
 await check('纵向滑动和短横滑不切页、不打开聊天',async()=>{await screenSwipe(-.05,90);assert.equal(await page.locator('#chat-search').count(),1);assert.equal(await page.locator('.conversation-shell.is-open').count(),0);});
 await check('左滑后的标为已读切换正确',async()=>{await swipe(room.id,-1);const done=page.waitForResponse(r=>r.url().endsWith('/list-action')&&r.request().postDataJSON()?.action==='read');await row(room.id).locator('[data-action="conversation-read"]').click();await done;await row(room.id).locator('.unread-count').waitFor({state:'detached'});});
 await check('隐藏从列表消失，收到新消息重新出现且旧记录保留',async()=>{await swipe(room.id,-1);await row(room.id).locator('[data-action="conversation-hide"]').click();await row(room.id).waitFor({state:'detached'});const history=await api(`/conversations/${room.id}/messages`,owner);assert.equal(history.messages.length,1);await api(`/conversations/${room.id}/messages`,peer,{text:'我又来了',clientMessageId:randomUUID()},201);await row(room.id).waitFor();});
 await check('删除前确认可取消；确认后移除，刷新不会复活旧记录',async()=>{await swipe(room.id,-1);await row(room.id).locator('[data-action="conversation-delete"]').click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await row(room.id).count(),1);await swipe(room.id,-1);await row(room.id).locator('[data-action="conversation-delete"]').click();await page.locator('[data-action="confirm-delete-conversation"]').click();await row(room.id).waitFor({state:'detached'});await page.reload();await page.locator('#chat-search').waitFor();assert.equal(await row(room.id).count(),0);assert.equal((await api(`/conversations/${room.id}/messages`,owner)).messages.length,0);assert.equal((await api(`/conversations/${room.id}/messages`,peer)).messages.length,2);});
 await api(`/conversations/${room.id}/messages`,peer,{text:'新的一条',clientMessageId:randomUUID()},201);await row(room.id).waitFor();
 await check('320至430宽度三个短语完整，无省略或遮挡，关闭菜单不误开聊天',async()=>{const another=await api('/auth/register',null,{username:'list_second_peer',password:'password123'},201),request=await api('/friends/requests',owner,{userId:another.user.id});await api('/friends/requests/'+request.id+'/accept',another,{});const second=await api('/conversations/friend',owner,{userId:another.user.id});await row(second.id).waitFor();for(const width of [320,390,430]){await page.setViewportSize({width,height:844});await swipe(room.id,-1);const shell=await row(room.id).boundingBox(),actions=await row(room.id).locator('.conversation-actions').boundingBox();assert.ok(actions.width<shell.width);assert.ok(actions.x>=shell.x-1);assert.ok(actions.x+actions.width<=shell.x+shell.width+1);const buttons=await row(room.id).locator('.conversation-actions button').evaluateAll(nodes=>nodes.map(n=>{const range=document.createRange();range.selectNodeContents(n);const text=range.getBoundingClientRect(),box=n.getBoundingClientRect();return{label:n.textContent,fits:text.left>=box.left&&text.right<=box.right,ellipsis:getComputedStyle(n).textOverflow==='ellipsis'};}));assert.ok(buttons.every(b=>b.fits&&!b.ellipsis),JSON.stringify(buttons));assert.deepEqual(buttons.map(b=>b.label),['标为已读','不显示','删除']);await page.screenshot({path:resolve(output,`05-swipe-${width}.png`)});await row(second.id).locator('.conversation').focus();await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('.conversation-shell.is-open').count(),1);await page.keyboard.press('ArrowRight');assert.equal(await page.locator('.conversation-shell.is-open').count(),0);assert.equal(await page.locator('#draft-input').count(),0);}});
 await check('触屏只拖动未读角标，取消会归位，松手标为已读并保留聊天记录', async () => {
   const badge = row(room.id).locator('.unread-badge');
   const conversation = row(room.id).locator('.conversation');
   const before = await conversation.boundingBox();
   const original = await badge.boundingBox();
   const x = original.x + 34, y = original.y + original.height / 2;
   await page.touchscreen.tap(x, y);
   assert.ok(await badge.isVisible());
   const touch = await page.context().newCDPSession(page);
   try {
     const start = () => touch.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]});
     const move = () => touch.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:x-90,y:y+60}]});
     await start();
     await move();
     assert.equal(Math.round((await badge.boundingBox()).x - original.x), -90);
     assert.equal(Math.round((await badge.boundingBox()).y - original.y), 60);
     assert.deepEqual(await conversation.boundingBox(), before);
     await touch.send('Input.dispatchTouchEvent', {type:'touchCancel',touchPoints:[]});
     assert.deepEqual(await badge.boundingBox(), original);
     assert.ok(await badge.isEnabled());

     await start();
     await move();
     await api(`/conversations/${room.id}/messages`,peer,{text:'拖动时收到消息',clientMessageId:randomUUID()},201);
     await page.waitForFunction(id => document.querySelector(`.unread-badge[data-id="${id}"]`)?.textContent === '2', room.id);
     assert.equal(Math.round((await badge.boundingBox()).x - original.x), -90);
     assert.deepEqual(await conversation.boundingBox(), before);
     const saved = page.waitForResponse(r => r.url().endsWith('/list-action') && r.request().postDataJSON()?.action === 'read');
     await touch.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
     assert.ok((await saved).ok());
     await badge.waitFor({ state:'detached' });
     assert.equal(await page.locator('#chat-search').count(), 1);
     assert.equal(await page.locator('#draft-input').count(), 0);
     assert.equal(await page.locator('.conversation-shell.is-open').count(), 0);
     assert.equal((await api('/bootstrap',owner)).conversations.find(item => item.id === room.id).unreadCount, 0);
     assert.equal((await api(`/conversations/${room.id}/messages`,owner)).messages.length, 2);
     await page.reload();
     await row(room.id).waitFor();
     assert.equal(await badge.count(), 0);
   } finally {
     await touch.detach();
   }
 });
 await check('鼠标拖动松手遇到请求失败时恢复未读数，仍可用键盘标为已读', async () => {
   await api(`/conversations/${room.id}/messages`,peer,{text:'检查失败恢复',clientMessageId:randomUUID()},201);
   const badge = row(room.id).locator('.unread-badge');
   await badge.waitFor();
   const original = await badge.boundingBox();
   await page.route('**/list-action', route => route.fulfill({status:503,json:{error:{message:'暂时无法标为已读'}}}), {times:1});
   const x = original.x + 34, y = original.y + original.height / 2;
   await page.mouse.move(x,y);
   await page.mouse.down();
   await page.mouse.move(x-75,y-20,{steps:6});
   assert.equal(Math.round((await badge.boundingBox()).x - original.x), -75);
   await page.mouse.up();
   await page.getByText('暂时无法标为已读',{exact:true}).waitFor();
   assert.deepEqual(await badge.boundingBox(), original);
   assert.ok(await badge.isEnabled());
   assert.equal((await api('/bootstrap',owner)).conversations.find(item => item.id === room.id).unreadCount, 1);
   await badge.press('Enter');
   await badge.waitFor({state:'detached'});
   assert.equal((await api('/bootstrap',owner)).conversations.find(item => item.id === room.id).unreadCount, 0);
   assert.equal(await page.locator('#chat-search').count(), 1);
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors},null,2));
}catch(error){errors.push(error.stack);process.exitCode=1;console.error(error);await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{await browser?.close();await app?.close();}
