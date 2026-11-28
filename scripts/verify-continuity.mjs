import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { LEGAL_VERSION } from '../server/legal.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { chatNavigate } from './chat-navigation-qa.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/continuity/20261018/browser');
await mkdir(output,{recursive:true});
const results=[],errors=[],contexts=[];let app,browser,origin;
async function record(name,fn){await fn();results.push({name,passed:true});console.log('PASS '+name);}
async function api(path,token,body){
  const r=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  const json=await r.json();assert.ok(r.ok,JSON.stringify(json));return json.data;
}
async function client(account,width=390,height=844){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,locale:'zh-CN',reducedMotion:'reduce',permissions:['clipboard-read','clipboard-write']});contexts.push(context);
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({token,version})=>{
    sessionStorage.setItem('chat-ing:single:token',token);
    localStorage.setItem('typair:legal-consent',JSON.stringify({policyVersion:version,termsVersion:version,ageBand:'adult',privacy:true,terms:true,acceptedAt:new Date().toISOString()}));
  },{token:account.token,version:LEGAL_VERSION});
  await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();
  await page.locator('[data-connection-label][data-connected="true"]').waitFor();return page;
}
async function screenshot(page,name){await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});}
try{
  app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
  const accounts=[];for(const username of ['letter_first','letter_friend','letter_small','letter_desktop'])accounts.push(await api('/auth/register',null,{username,password:'password123',nickname:'纸笺 '+username}));
  const a=await client(accounts[0]),b=await client(accounts[1]);
  const openEntry=async(page,action)=>{await page.locator('[data-action="open-actions"]').click();await page.locator('[role="menuitem"][data-action="'+action+'"]').click();};
  await record('新账号消息页只显示搜索框下的一句提示',async()=>{
    await a.locator('.empty-list-hint').filter({hasText:'点击右上角 ＋，开始聊天'}).waitFor();
    assert.equal(await a.locator('#conversation-list button,#conversation-list h2,#conversation-list .first-conversation').count(),0);
    const search=await a.locator('#chat-search').boundingBox(),hint=await a.locator('.empty-list-hint').boundingBox();assert.ok(hint.y>search.y+search.height&&hint.y<search.y+search.height+90);
    await screenshot(a,'01-minimal-messages');
  });
  await record('没有联系人时也有好友申请入口，复制 ID 从加号入口使用',async()=>{
    await a.locator('[data-action="tab"][data-tab="friends"]').click();await a.locator('.empty-list-hint').filter({hasText:'去找找你的朋友吧。'}).waitFor();assert.equal(await a.locator('#contact-groups button,#contact-groups h2').count(),0);await screenshot(a,'02-minimal-contacts');
    await a.locator('.contacts-page .search-box + [data-action="friend-requests"]').click();
    await a.getByText('暂时没有新的好友申请。',{exact:true}).waitFor();
    await a.locator('[data-action="close-modal"]').click();
    await a.locator('#contact-search').fill('不存在的朋友');await a.locator('.search-empty').filter({hasText:'没有匹配的联系人'}).waitFor();assert.equal(await a.locator('.empty-list-hint').count(),0);await a.locator('#contact-search').fill('');await a.locator('.empty-list-hint').waitFor();
    await openEntry(a,'find-friend');await a.locator('[data-action="copy-my-id"]').click();assert.equal(await a.evaluate(()=>navigator.clipboard.readText()),'letter_first');await a.locator('[data-action="close-modal"]').click();await a.locator('[data-action="tab"][data-tab="chats"]').click();
  });
  await record('通过右上角加号查找和申请好友，空页维持简洁提示',async()=>{
    await openEntry(a,'find-friend');await a.locator('#find-input').fill('letter_friend');await a.locator('#find-form').getByRole('button').click();await a.locator('[data-action="request-friend"][data-id="'+accounts[1].user.id+'"]').click();
    await a.locator('#user-results').getByText('已申请',{exact:true}).waitFor();await a.locator('[data-action="close-modal"]').click();await a.locator('.empty-list-hint').waitFor();await screenshot(a,'03-request-sent');
  });
  await record('联系人角标实时更新，接受或拒绝后减少',async()=>{
    const friendsTab = '[data-action="tab"][data-tab="friends"]';
    const badge = `${friendsTab} .tab-icon .tab-badge`;
    await b.locator(`${badge}:text-is("1")`).waitFor();
    assert.equal(await a.locator(badge).count(),0);
    await b.locator(friendsTab).click();
    const requests = b.locator('.contacts-page .search-box + [data-action="friend-requests"]');
    await requests.getByText('1 条待处理',{exact:true}).waitFor();
    await b.locator('#contact-search').fill('搜索时收到申请');
    await b.locator('#contact-search').evaluate(node => { window.originalContactSearch = node; });
    const extra = await api('/friends/requests',accounts[2].token,{userId:accounts[1].user.id});
    await requests.getByText('2 条待处理',{exact:true}).waitFor();
    assert.equal(await b.locator('#contact-search').evaluate(node => node === window.originalContactSearch && node.value === '搜索时收到申请'),true);
    await b.locator('#contact-search').fill('');
    await b.locator('#contact-search').blur();
    await b.locator(`${badge}:text-is("2")`).waitFor();
    await requests.click();
    await b.locator(`[data-action="reject-request"][data-id="${extra.id}"]`).click();
    await b.locator(`${badge}:text-is("1")`).waitFor();
    await b.locator('[data-action="accept-request"]').click();
    await b.locator(badge).waitFor({state:'detached'});
    await b.locator('[data-action="close-modal"]').click();
    await b.locator('.contact-row').waitFor();
    await b.locator('[data-action="tab"][data-tab="chats"]').click();
    await a.locator('.conversation').waitFor();await b.locator('.conversation').waitFor();assert.equal(await a.locator('.empty-list-hint').count(),0);
    await a.locator('[data-action="tab"][data-tab="friends"]').click();await a.locator('.contact-row').waitFor();assert.equal(await a.locator('.empty-list-hint').count(),0);await a.locator('[data-action="tab"][data-tab="chats"]').click();
  });
  await record('首次对话能发送消息，并返回正常消息列表',async()=>{
    await a.locator('.conversation').click();await a.locator('#draft-input').fill('这是一封正式的纸笺');await a.locator('[data-action="send"]').click();await chatNavigate(a,'back-home');await a.locator('.conversation').filter({hasText:'这是一封正式的纸笺'}).waitFor();await screenshot(a,'04-first-message');
  });
  await record('窄屏和桌面保留单行提示、导航及加号中的房间入口',async()=>{
    for(const [account,width,height,label]of [[accounts[2],320,640,'05-small'],[accounts[3],1280,900,'06-desktop']]){
      const page=await client(account,width,height);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const hint=await page.locator('.empty-list-hint').boundingBox(),nav=await page.locator('nav[aria-label="主导航"]').boundingBox();assert.ok(hint.height<=22&&hint.y+hint.height<nav.y);await screenshot(page,label);
      await openEntry(page,'join-room');await page.locator('#join-form').waitFor();await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="tab"][data-tab="friends"]').click();await page.locator('.empty-list-hint').filter({hasText:'去找找你的朋友吧。'}).waitFor();
    }
  });
  assert.deepEqual(errors,[]);
}catch(error){errors.push(error.stack||String(error));process.exitCode=1;console.error(error);}
finally{
  await writeFile(resolve(output,'report.json'),JSON.stringify({status:errors.length?'failed':'passed',passed:results.length,results,errors},null,2));
  for(const context of contexts)await context.close().catch(()=>{});await browser?.close();await app?.close();
}
