import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {chatNavigate,seedChatSession} from './chat-navigation-qa.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/paper-stars/20261018/browser');await mkdir(output,{recursive:true});
const checks=[],errors=[],contexts=[];let app,browser,origin;
async function check(name,operation){await operation();checks.push({name,passed:true});console.log('PASS '+name);}
async function api(path,account,body){const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));await seedChatSession(page,account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();return page;}
async function together(a,b){await a.waitForFunction(()=>document.querySelector('#presence')?.classList.contains('together'));await b.waitForFunction(()=>document.querySelector('#presence')?.classList.contains('together'));}
async function point(page){return page.evaluate(()=>{const panel=document.getElementById('peer-panel').getBoundingClientRect(),text=document.getElementById('peer-text').getBoundingClientRect(),readingArea=document.getElementById('chat-peer-scroll').getBoundingClientRect();const y=(Math.max(text.bottom+15,readingArea.top+8)+readingArea.bottom-10)/2;if(y<=text.bottom+10)throw new Error('no blank paper');return{x:panel.left+panel.width*.67,y};});}
async function hold(page,duration=650){const p=await point(page);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.waitForTimeout(duration);await page.mouse.up();return p;}
async function pause(page){await page.waitForTimeout(4100);}
try{
  // An intentionally different server clock must not suppress live effects.
  app=await createApp({dbPath:':memory:',env:{},samePageNow:()=>Date.now()+60000});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
  const runtime=browserRuntime();browser=await runtime.chromium.launch({headless:true,executablePath:runtime.executablePath,chromiumSandbox:true});
  const owner=await api('/auth/register',null,{username:'paper_star_owner',nickname:'小岚',password:'password123'}),guest=await api('/auth/register',null,{username:'paper_star_guest',nickname:'小曾',password:'password123'});
  const request=await api('/friends/requests',owner,{userId:guest.user.id});await api(`/friends/requests/${request.id}/accept`,guest,{});
  const conversation=await api('/conversations/friend',owner,{userId:guest.user.id});
  await api(`/conversations/${conversation.id}/messages`,guest,{text:'你有空的时候，就来这页坐一会儿。',clientMessageId:'star-test-message'});
  const a=await client(owner),b=await client(guest);
  for(const page of[a,b]){await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await page.locator('#draft-input').waitFor();}
  await together(a,b);const starRequests=[];a.on('request',request=>{if(request.url().endsWith('/paper-knock'))starRequests.push(request.postDataJSON());});
  await check('聊天页省略展开阅读，空白纸页仍可送出星光',async()=>{
    assert.equal(await a.locator('[data-chat="reply"],[data-chat="react-menu"],[data-chat="reaction"],.paper-knock').count(),0);
    assert.equal(await a.locator('[data-chat="expand-peer"]').count(),0);assert.equal(await a.locator('.paper-stars-hint').count(),1);
  });
  await check('短按和长按过程中的滑动均不会发送星光',async()=>{
    await hold(a,180);await a.waitForTimeout(500);assert.equal(starRequests.length,0);
    const p=await point(a);await a.mouse.move(p.x,p.y);await a.mouse.down();await a.mouse.move(p.x,p.y+20,{steps:3});await a.waitForTimeout(650);await a.mouse.up();assert.equal(starRequests.length,0);
  });
  await check('长按550毫秒同步星光落点，保留输入节点、文字、光标、焦点和双区尺寸',async()=>{
    await a.locator('#draft-input').fill('这一句还没有说完');await a.evaluate(()=>{window.paperDraft=document.getElementById('draft-input');window.paperDraft.setSelectionRange(2,5);});
    const before=await a.evaluate(()=>['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return[r.y,r.height];}));
    const network=[];b.on('request',request=>network.push(request.url()));
    await hold(a);await b.locator('#self-panel .paper-stars-layer.stars-received .paper-star-particle').first().waitFor();
    assert.equal(starRequests.length,1);const point=starRequests[0].point;assert.ok(point.x>.6&&point.x<.75);
    const received=b.locator('#self-panel .paper-stars-layer');assert.equal(Number(await received.getAttribute('data-x')),point.x);assert.equal(Number(await received.getAttribute('data-y')),point.y);
    assert.deepEqual(await a.evaluate(()=>({same:document.getElementById('draft-input')===window.paperDraft,focus:document.activeElement===window.paperDraft,start:window.paperDraft.selectionStart,end:window.paperDraft.selectionEnd,text:window.paperDraft.value})),{same:true,focus:true,start:2,end:5,text:'这一句还没有说完'});
    assert.deepEqual(await a.evaluate(()=>['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return[r.y,r.height];})),before);
    assert.equal(network.some(url=>url.endsWith('/bootstrap')),false);assert.equal((await api(`/conversations/${conversation.id}/messages`,owner)).messages.length,1);
    await a.screenshot({path:resolve(output,'sender-stars.png'),fullPage:true});await b.screenshot({path:resolve(output,'receiver-stars.png'),fullPage:true});
    assert.equal(await a.locator('.paper-stars-hint').count(),0);
  });
  await check('连续长按受四秒冷却限制，动画散去后移除粒子',async()=>{
    await hold(a);assert.equal(starRequests.length,1);await a.waitForTimeout(1500);assert.equal(await a.locator('.paper-star-particle').count(),0);assert.equal(await b.locator('.paper-star-particle').count(),0);
  });
  await pause(a);
  await check('正文长按保留阅读行为，不触发星光',async()=>{
    const rect=await a.locator('#peer-text').boundingBox();await a.mouse.move(rect.x+30,rect.y+15);await a.mouse.down();await a.waitForTimeout(650);await a.mouse.up();assert.equal(starRequests.length,1);
  });
  await check('减少动态效果时仅显示静态星光',async()=>{
    await b.emulateMedia({reducedMotion:'reduce'});await hold(a);await b.locator('.paper-star-static').waitFor();assert.equal(starRequests.length,2);assert.equal(await b.locator('.paper-star-particle').count(),0);
  });
  await pause(a);
  await check('关闭星光后不接收互动，并保留好友消息记录',async()=>{
    await api('/same-page/preferences',guest,{knocksEnabled:false});await b.waitForTimeout(200);await hold(a);await b.waitForTimeout(300);assert.equal(await b.locator('.paper-star-particle,.paper-star-static').count(),0);assert.equal((await api(`/conversations/${conversation.id}/messages`,owner)).messages.length,1);
    await api('/same-page/preferences',guest,{knocksEnabled:true});
  });
  await check('记录页长按菜单也没有回复、回应入口，复制功能保留',async()=>{
    await a.keyboard.press('Escape');await chatNavigate(a,'show-history');await a.locator('#history-surface .message').first().waitFor();
    const entry=a.locator('#history-surface .message').first(),box=await entry.boundingBox();await a.mouse.move(box.x+box.width/2,box.y+box.height/2);await a.mouse.down();await a.waitForTimeout(620);await a.mouse.up();
    await a.locator('[data-chat="copy-history-text"]').waitFor();assert.equal(await a.locator('[data-chat="reply"],[data-chat="react-menu"],[data-chat="reaction"]').count(),0);
  });
  await a.keyboard.press('Escape');await chatNavigate(a,'back-live');await a.locator('#draft-input').waitFor();await together(a,b);
  await check('320至430宽度无横向溢出，发送入口保持可用',async()=>{
    for(const[width,height]of[[320,500],[390,400],[430,844]]){await a.setViewportSize({width,height});await a.waitForTimeout(80);const box=await a.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,bottom:document.getElementById('send-button').getBoundingClientRect().bottom,height:innerHeight}));assert.equal(box.overflow,false);assert.ok(box.bottom<=box.height+1);await a.screenshot({path:resolve(output,`layout-${width}-${height}.png`),fullPage:true});}
  });
  await check('双方同时长按各自保留发出和收到的星星，服务器时钟偏差一分钟也可显示',async()=>{
    await a.setViewportSize({width:390,height:844});await b.emulateMedia({reducedMotion:'no-preference'});await pause(a);await together(a,b);
    await Promise.all([hold(a),hold(b)]);
    for(const page of[a,b]){
      await page.locator('#peer-panel .paper-star-particle').first().waitFor();
      await page.locator('#self-panel .paper-star-particle').first().waitFor();
      assert.equal(await page.locator('.paper-star-particle').count(),12);
    }
  });
  assert.deepEqual(errors,[]);await writeFile(resolve(output,'verification.json'),JSON.stringify({passed:checks.length,failed:0,checks,errors},null,2));console.log(JSON.stringify({passed:checks.length,failed:0,output}));
}catch(error){await writeFile(resolve(output,'failure.txt'),error.stack||String(error));throw error;}
finally{for(const context of contexts)await context.close();await browser?.close();await app?.close();}
