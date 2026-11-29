import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {seedChatSession} from './chat-navigation-qa.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/same-page/20261018/browser');await mkdir(output,{recursive:true});
const results=[],errors=[],contexts=[];let app,browser,origin,frameSample;
async function check(name,fn){await fn();results.push({name,passed:true});console.log('PASS '+name);}
async function api(path,account,body){const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});contexts.push(context);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await seedChatSession(page,account.token);
  await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();await page.locator('[data-connection-label][data-connected="true"]').waitFor();return page;}
async function open(page,id){await page.locator(`[data-action="open-conversation"][data-id="${id}"]`).click();await page.locator('#draft-input').waitFor();}
const back = page => page.getByRole('button',{name:'返回上一级',exact:true});
async function openInbox(page){
  await page.getByRole('button',{name:'互动设置',exact:true}).click();
  const settings=page.locator('.same-page-sheet .same-page-settings');
  await settings.waitFor();
  assert.deepEqual(await settings.locator('.settings-row').allTextContents(),['同页邀请提醒','接收和发送星光','星光触感']);
}
async function photo(page,name){await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});}
async function ready(page){await page.waitForFunction(()=>document.querySelector('#presence')?.classList.contains('together'));}
async function holdStars(page){const p=await page.evaluate(()=>{const panel=document.getElementById('peer-panel').getBoundingClientRect(),text=document.getElementById('peer-text').getBoundingClientRect(),readingArea=document.getElementById('chat-peer-scroll').getBoundingClientRect();return{x:panel.left+panel.width*.65,y:(text.bottom+readingArea.bottom)/2};});await page.mouse.move(p.x,p.y);await page.mouse.down();await page.waitForTimeout(650);await page.mouse.up();}
try{
  app=await createApp({dbPath:':memory:',inviteCooldownMs:100});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
  const runtime=browserRuntime();browser=await runtime.chromium.launch({headless:true,executablePath:runtime.executablePath,chromiumSandbox:true});
  const accounts=[];for(const username of ['invite_owner','invite_guest','invite_third'])accounts.push(await api('/auth/register',null,{username,password:'password123',nickname:username==='invite_owner'?'小雨':username==='invite_guest'?'小舟':'小林'}));
  const [owner,guest,third]=accounts;
  for(const account of [owner,third]){const request=await api('/friends/requests',account,{userId:guest.user.id});await api(`/friends/requests/${request.id}/accept`,guest,{});}
  const conversation=await api('/conversations/friend',owner,{userId:guest.user.id}),other=await api('/conversations/friend',third,{userId:guest.user.id});
  const a=await client(owner),b=await client(guest);await open(a,conversation.id);
  await check('聊天和聊天记录左上角逐级返回，保留草稿并回到实际来源',async()=>{
    assert.equal(await a.getByRole('button',{name:'互动设置',exact:true}).count(),0);
    await a.locator('#draft-input').fill('未发送的草稿');
    await a.getByRole('button',{name:'聊天记录',exact:true}).click();
    await a.locator('#history-surface').waitFor();
    await back(a).click();
    assert.equal(await a.locator('#draft-input').inputValue(),'未发送的草稿');
    await back(a).click();
    await a.locator('#chat-search').waitFor();
    await a.locator('[data-tab="friends"]').click();
    await a.locator(`[data-action="chat-friend"][data-id="${guest.user.id}"]`).click();
    await a.locator('#draft-input').waitFor();
    await back(a).click();
    await a.locator('#contact-search').waitFor();
    await a.locator('[data-tab="chats"]').click();
    await open(a,conversation.id);
  });
  await check('好友聊天可发送同页邀请，对方收到提示但不会自动跳页',async()=>{
    await a.locator('#draft-input').fill('这一句还没有说完');await a.evaluate(()=>{window.originalDraft=document.querySelector('#draft-input');});
    await a.locator('.chat-header-actions [data-same-page="invite"]').click();
    await b.locator('.same-page-banner').waitFor();assert.equal(await b.locator('#draft-input').count(),0);assert.equal(await a.evaluate(()=>window.originalDraft===document.querySelector('#draft-input')),true);await photo(b,'01-invitation');
    await a.keyboard.press('Escape');
  });
  await check('接受邀请后进入指定聊天，原有草稿完整保留',async()=>{
    await b.locator('.same-page-banner [data-same-page="accept"]').click();await b.locator('#draft-input').waitFor();
    await ready(a);await ready(b);
    assert.equal(await a.locator('#draft-input').inputValue(),'这一句还没有说完');await photo(b,'02-same-page');
  });
  await check('轻敲不抢输入焦点、不重建输入框、不改变双区尺寸或消息条数',async()=>{
    await a.locator('#draft-input').focus();await b.locator('#draft-input').fill('我在听，你慢慢说');
    const before=await a.evaluate(()=>{window.originalDraft=document.querySelector('#draft-input');return ['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.y,r.height];});});
    const requests=[];b.on('request',request=>requests.push(request.url()));
    await holdStars(a);await b.locator('.paper-stars-layer.stars-received .paper-star-static,.paper-stars-layer.stars-received .paper-star-particle').first().waitFor();
    assert.equal(await a.evaluate(()=>document.activeElement===window.originalDraft&&document.querySelector('#draft-input')===window.originalDraft),true);
    assert.equal(await a.locator('#draft-input').inputValue(),'这一句还没有说完');assert.equal(await b.locator('#draft-input').inputValue(),'我在听，你慢慢说');
    assert.deepEqual(await a.evaluate(()=>['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.y,r.height];})),before);
    assert.equal(requests.some(url=>url.endsWith('/bootstrap')),false);assert.equal((await api(`/conversations/${conversation.id}/messages`,owner)).messages.length,0);
    await photo(b,'03-paper-knock');
  });
  await check('输入期间收到另一位好友邀请，输入节点、选区及焦点保持稳定',async()=>{
    await b.locator('#draft-input').focus();await b.evaluate(()=>{window.guestDraft=document.querySelector('#draft-input');window.guestDraft.setSelectionRange(2,5);});
    const invite=await api(`/conversations/${other.id}/same-page-invites`,third,{clientKey:'third-invite'});await b.locator('.same-page-banner').waitFor();
    assert.deepEqual(await b.evaluate(()=>({same:window.guestDraft===document.querySelector('#draft-input'),focus:document.activeElement===window.guestDraft,start:window.guestDraft.selectionStart,end:window.guestDraft.selectionEnd})),{same:true,focus:true,start:2,end:5});
    await b.locator('.same-page-banner [data-same-page="ignore"]').click();await b.locator('.same-page-banner').waitFor({state:'detached'});
    assert.equal((await api('/same-page',third)).outgoing.find(item=>item.id===invite.id).status,'pending');
  });
  await check('关闭邀请提醒后不弹出，仍可从邀请列表查看，轻敲开关跨端生效',async()=>{
    await back(b).click();
    await b.locator('.my-identity').click();
    await b.getByRole('button',{name:'设置',exact:true}).click();
    await openInbox(b);
    await b.locator('.same-page-sheet [data-key="inviteAlerts"]').click();await b.locator('.same-page-sheet [data-key="inviteAlerts"][aria-checked="false"]').waitFor();
    await b.locator('.same-page-sheet [data-key="knocksEnabled"]').click();await b.locator('.same-page-sheet [data-key="knocksEnabled"][aria-checked="false"]').waitFor();
    assert.equal((await api('/same-page',guest)).preferences.knocksEnabled,false);await photo(b,'04-interaction-settings');
    await b.locator('.same-page-sheet [data-same-page="close"]').click();assert.equal(await b.locator('.paper-stars-hint').count(),0);
    await api(`/conversations/${other.id}/same-page-invites`,third,{clientKey:'muted-third'});
    await b.waitForFunction(async()=>{const token=sessionStorage.getItem('chat-ing:single:token');const value=await fetch('/api/same-page',{headers:{Authorization:'Bearer '+token}}).then(r=>r.json());return value.data.incoming.length===1;});
    assert.equal(await b.locator('.same-page-banner').count(),0);
    await openInbox(b);await b.locator('.same-page-sheet .same-page-card').waitFor();await b.locator('.same-page-sheet [data-same-page="close"]').click();
    await b.getByRole('button',{name:'返回我的主页'}).click();
    await b.getByRole('button',{name:'关闭个人主页'}).click();
    await open(b,conversation.id);
    await ready(b);
    assert.equal(await b.locator('#draft-input').inputValue(),'我在听，你慢慢说');
    await b.evaluate(()=>{window.guestDraft=document.querySelector('#draft-input');});
  });
  await check('短屏和大屏下轻敲入口与发送按钮保持可见，没有横向溢出',async()=>{
    for(const [width,height]of [[320,500],[390,400],[430,844]]){await a.setViewportSize({width,height});await a.locator('#draft-input').focus();const geometry=await a.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,send:document.getElementById('send-button').getBoundingClientRect().bottom,height:innerHeight}));assert.equal(geometry.overflow,false);assert.ok(geometry.send<=geometry.height+1);await photo(a,`05-layout-${width}-${height}`);}
  });
  await check('正常动效下轻敲与连续中文输入可以同时进行',async()=>{
    await api('/same-page/preferences',guest,{knocksEnabled:true});await b.emulateMedia({reducedMotion:'no-preference'});
    await ready(a);await a.waitForTimeout(4100);await b.locator('#draft-input').focus();
    const sampling=b.evaluate(()=>new Promise(resolve=>{const gaps=[];let previous=performance.now(),start=previous;function frame(at){gaps.push(at-previous);previous=at;if(at-start<1200)requestAnimationFrame(frame);else resolve({frames:gaps.length,averageMs:gaps.reduce((a,b)=>a+b,0)/gaps.length,maxGapMs:Math.max(...gaps)});}requestAnimationFrame(frame);}));
    await holdStars(a);await b.locator('.paper-stars-layer.stars-received .paper-star-particle').first().waitFor();
    await b.locator('#draft-input').pressSequentially(' 我一直在听，我们慢慢把这句话写完。',{delay:12});
    frameSample=await sampling;assert.ok(frameSample.frames>10);assert.ok((await b.locator('#draft-input').inputValue()).includes('我们慢慢把这句话写完'));
    assert.equal(await b.evaluate(()=>window.guestDraft===document.querySelector('#draft-input')),true);
  });
  assert.deepEqual(errors,[]);
}catch(error){errors.push(error.stack||String(error));process.exitCode=1;console.error(error);}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify({status:errors.length?'failed':'passed',passed:results.length,results,errors,frameSample,scope:'Browser viewport, animation and focus checks. Physical HarmonyOS IME, haptics and frame-rate require device testing.'},null,2));for(const context of contexts)await context.close().catch(()=>{});await browser?.close();await app?.close();}
