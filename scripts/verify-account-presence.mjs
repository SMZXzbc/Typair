import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/account-presence/20261018/browser');await mkdir(output,{recursive:true});
const results=[],streams=[];let app,browser,page,origin;
async function api(path,account,body,status=200){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function connect(account,id){const c=new AbortController();streams.push(c);const response=await fetch(origin+'/api/events?clientId='+id,{headers:{Authorization:'Bearer '+account.token},signal:c.signal});(async()=>{try{for await(const chunk of response.body){void chunk;}}catch{}})();return c;}
const dot=id=>page.locator(`.conversation-shell[data-id="${id}"] .friend-presence`);
try{
 app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 const owner=await api('/auth/register',null,{username:'presence_browser',password:'password123',nickname:'我'},201),peers=[];
 for(const[name,mode]of [['大曾','online'],['阿深','invisible'],['一眠','dnd']]){
   const peer=await api('/auth/register',null,{username:'presence_peer_'+peers.length,password:'password123',nickname:name},201);
   await connect(peer,'browser-peer-'+peers.length);await api('/social/profile',peer,{presenceMode:mode});
   const request=await api('/friends/requests',owner,{userId:peer.user.id});await api('/friends/requests/'+request.id+'/accept',peer,{});
   const conversation=await api('/conversations/friend',owner,{userId:peer.user.id});peers.push({peer,conversation,mode});
 }
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),owner.token);await page.goto(origin);
 await page.locator('[name="legal-age"][value="adult"]').check();
 await page.locator('#legal-privacy').check();await page.locator('#legal-terms').check();await page.locator('#legal-accept').click();
 await page.locator('#chat-search').waitFor();await page.locator('#brand-splash').waitFor({state:'detached'});
 await check('消息页同时显示在线绿点、勿扰红点，隐身不显示标记',async()=>{await dot(peers[0].conversation.id).waitFor();assert.equal(await dot(peers[0].conversation.id).getAttribute('class'),'friend-presence is-online');assert.equal(await dot(peers[1].conversation.id).count(),0);await dot(peers[2].conversation.id).waitFor();assert.equal(await dot(peers[2].conversation.id).getAttribute('class'),'friend-presence is-dnd');await page.screenshot({path:resolve(output,'01-message-statuses.png')});});
 await check('联系人沿用同一份状态，圆点位于头像右下且有暖白描边',async()=>{await page.locator('[data-tab="friends"]').click();await page.locator('.contact-row').first().waitFor();for(const{peer,mode}of peers){const avatar=page.locator(`.contact-profile[data-id="${peer.user.id}"] .friend-avatar`),badge=avatar.locator('.friend-presence');assert.equal(await badge.count(),mode==='invisible'?0:1);if(mode!=='invisible'){const {x,y}=await avatar.evaluate(n=>{const a=n.getBoundingClientRect(),b=n.querySelector('.friend-presence').getBoundingClientRect();return {x:(b.x+b.width/2-a.x)/a.width,y:(b.y+b.height/2-a.y)/a.height};});assert.ok(x>0.8&&x<0.9);assert.ok(y>0.8&&y<0.9);assert.equal(await badge.evaluate(n=>getComputedStyle(n).borderTopWidth),'2px');}}await page.screenshot({path:resolve(output,'02-contact-statuses.png')});});
 await check('切换隐身自动移除双方列表标记，刷新后仍隐藏',async()=>{await api('/social/profile',peers[0].peer,{presenceMode:'invisible'});await page.locator(`.contact-profile[data-id="${peers[0].peer.user.id}"] .friend-presence`).waitFor({state:'detached'});await page.locator('[data-tab="chats"]').click();assert.equal(await dot(peers[0].conversation.id).count(),0);await page.reload();await page.locator('#chat-search').waitFor();assert.equal(await dot(peers[0].conversation.id).count(),0);});
 await check('勿扰状态会实时恢复，在线可见范围变为仅自己后立刻撤下',async()=>{await api('/social/profile',peers[0].peer,{presenceMode:'dnd'});await dot(peers[0].conversation.id).waitFor();assert.equal(await dot(peers[0].conversation.id).getAttribute('class'),'friend-presence is-dnd');await api('/social/profile',peers[0].peer,{visibility:{online:'self'}});await dot(peers[0].conversation.id).waitFor({state:'detached'});});
 await check('切换隐身后，迟到的聊天详情不能恢复在线标记',async()=>{
   const {peer,conversation}=peers[0];await api('/social/profile',peer,{presenceMode:'online',visibility:{online:'friends'}});await dot(conversation.id).waitFor();
   let release,entered;const held=new Promise(resolve=>{entered=resolve;});
   await page.route('**/api/conversations/'+conversation.id,async route=>{const response=await route.fetch(),body=await response.text();entered();await new Promise(resolve=>{release=resolve;});await route.fulfill({response,body});});
   await page.locator(`.conversation[data-id="${conversation.id}"]`).click();await held;
   const refreshed=page.waitForResponse(r=>r.url().endsWith('/api/bootstrap'));await api('/social/profile',peer,{presenceMode:'invisible'});
   await refreshed;release();
   await page.locator('#draft-input').waitFor();assert.notEqual(await page.locator('#presence-label').textContent(),'在线');
   await page.unroute('**/api/conversations/'+conversation.id);await page.reload();await page.locator('#chat-search').waitFor();assert.equal(await dot(conversation.id).count(),0);
 });
 const category=id=>page.locator(`[data-action="settings-section"][data-section="${id}"]`);
 const settingsBack=()=>page.getByRole('button',{name:'返回设置',exact:true}).click();
 await check('设置首页只显示五类入口，当前状态真实保存并回显',async()=>{
   const tabs=page.locator('.tabs');
   assert.deepEqual(await tabs.locator('button > span:last-of-type').allTextContents(),['消息','联系人','设置']);
   await tabs.getByRole('button',{name:'设置'}).click();
   await page.getByRole('heading',{name:'设置',exact:true}).waitFor();
   assert.equal(await page.locator('button[data-tab="settings"]').getAttribute('aria-current'),'page');
   assert.equal(await page.locator('#social-modal-root,.home-plus').count(),0);
   assert.deepEqual(await page.locator('.settings-categories .settings-category > span:first-of-type').allTextContents(),['我的状态','账号与安全','同页与星光','隐私与协议','通用']);
   assert.equal(await page.locator('.settings-page [role="switch"], .settings-page [data-legal-open], .settings-page [data-action="logout"]').count(),0);
   await category('status').click();
   await page.getByRole('heading',{name:'我的状态',exact:true}).waitFor();
   assert.equal(await tabs.count(),0);
   for(const mode of ['invisible','dnd','online']){
     await page.locator(`[data-action="presence-mode"][data-mode="${mode}"]`).click();
     await page.locator(`[data-mode="${mode}"][aria-pressed="true"]`).waitFor();
     assert.equal((await api('/me',owner)).presenceMode,mode);
   }
   await page.locator('[data-mode="invisible"]').click();
   await page.locator('[data-mode="invisible"][aria-pressed="true"]').waitFor();
   await settingsBack();
   assert.ok((await category('status').innerText()).includes('隐身'));
   await page.screenshot({path:resolve(output,'03-settings.png')});
 });
 await check('分类子页保留原有设置，浏览器返回先收起覆盖层',async()=>{
   const settings=page.locator('.settings-page');
   await category('stars').click();
   const stars=settings.getByRole('switch',{name:'接收和发送星光'});
   await stars.click();await settings.locator('[data-key="knocksEnabled"][aria-checked="false"]').waitFor();
   assert.equal((await api('/same-page',owner)).preferences.knocksEnabled,false);
   await page.keyboard.press('Escape');
   await category('general').click();
   await settings.getByRole('switch',{name:'界面动画'}).click();
   await settings.locator('[data-action="toggle-animations"][aria-checked="false"]').waitFor();
   assert.equal((await api('/me',owner)).animations,false);
   await page.evaluate(()=>history.back());
   await category('general').waitFor();
   await page.evaluate(()=>history.forward());
   await settings.locator('[data-action="toggle-animations"][aria-checked="false"]').waitFor();
   await settingsBack();
   await category('privacy').click();
   await settings.getByRole('button',{name:'Typair 隐私政策'}).click();
   await page.locator('.legal-layer h1').filter({hasText:'Typair 隐私政策'}).waitFor();
   await page.evaluate(()=>history.back());
   await page.locator('.legal-layer').waitFor({state:'detached'});
   await page.getByRole('heading',{name:'隐私与协议',exact:true}).waitFor();
   await settingsBack();
   await category('security').click();
   await settings.getByRole('button',{name:'安全中心',exact:true}).click();
   await page.locator('.safety-overlay [data-safety="blocks"]').waitFor();
   await page.locator('.safety-overlay [data-safety="close"]').click();
   assert.ok(await settings.getByRole('button',{name:'退出登录',exact:true}).isVisible());
   await settingsBack();
   await page.locator('.my-identity').click();
   await page.locator('.profile-hub .chat-calendar').waitFor();
   assert.equal(await page.locator('[data-social-action="profile-more"]').count(),0);
   await page.getByRole('button',{name:'关闭个人主页'}).click();
   await category('status').waitFor();
   await page.setViewportSize({width:320,height:568});
   assert.ok(await settings.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
   assert.ok(await settings.evaluate(node=>node.scrollHeight<=node.clientHeight+1));
   assert.ok(await page.locator('.tabs').isVisible());
   await page.locator('[data-tab="friends"]').click();await page.locator('#contact-search').waitFor();
   await page.locator('[data-tab="chats"]').click();await page.locator('#chat-search').waitFor();
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors},null,2));
}catch(error){process.exitCode=1;console.error(error);await page?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,error:error.stack},null,2));}
finally{streams.forEach(c=>c.abort());await browser?.close();await app?.close();}
