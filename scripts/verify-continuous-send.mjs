import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {LEGAL_VERSION} from '../server/legal.mjs';
import {browserRuntime} from './browser-runtime.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/continuous-send/browser');await mkdir(output,{recursive:true});
const results=[],errors=[];let app,browser,a,b,origin,conversation,release=null;
async function api(path,account,body,status=200){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(account?{Authorization:'Bearer '+account.token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
const input=p=>p.locator('#draft-input'),send=p=>p.locator('#send-button');
async function peer(text){await b.waitForFunction(value=>document.getElementById('peer-text')?.textContent===value,text);}
async function count(n){for(let i=0;i<120;i++){const rows=app.db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY seq').all(conversation.id);if(rows.length===n)return rows;await new Promise(r=>setTimeout(r,25));}throw new Error('message count '+n+' missing');}
try{
  app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin='http://127.0.0.1:'+port;
  const aa=await api('/auth/register',null,{username:'continuous_a',password:'password123'},201),bb=await api('/auth/register',null,{username:'continuous_b',password:'password123'},201);
  const request=await api('/friends/requests',aa,{userId:bb.user.id});await api('/friends/requests/'+request.id+'/accept',bb,{});conversation=await api('/conversations/friend',aa,{userId:bb.user.id});
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true});
  const consent = {policyVersion:LEGAL_VERSION,termsVersion:LEGAL_VERSION,ageBand:'adult',privacy:true,terms:true,acceptedAt:new Date().toISOString()};
  async function client(account) {
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'zh-CN'});
    const page=await context.newPage();
    page.setDefaultTimeout(9000);page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(({token,consent})=>{
      sessionStorage.setItem('chat-ing:single:token',token);
      localStorage.setItem('typair:legal-consent',JSON.stringify(consent));
    },{token:account.token,consent});
    await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});
    await page.locator('[data-action="open-conversation"][data-id="'+conversation.id+'"]').click();
    await input(page).waitFor();
    return page;
  }
  a=await client(aa);b=await client(bb);await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
  const pattern='**/api/conversations/'+conversation.id+'/messages';let hold=false,reject=false,unknown=false,submitted=[];
  await a.route(pattern,async route=>{if(route.request().method()!=='POST')return route.continue();submitted.push(route.request().postDataJSON());if(reject){reject=false;return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:{code:'TEST_REJECT',message:'测试明确拒绝'}})});}if(unknown){unknown=false;return route.abort('failed');}if(hold){hold=false;await new Promise(r=>release=r);}await route.continue();});
  await check('发送保留新稿和实时共享，确认后收起待发摘要并释放编辑空间',async()=>{
    const outgoing=a.locator('#chat-outgoing');
    const idleY=await input(a).evaluate(node=>node.getBoundingClientRect().top);
    assert.ok(await outgoing.isHidden());
    await input(a).fill('第一句已经提交');await input(a).evaluate(n=>window.continuousInput=n);hold=true;await send(a).click();await a.waitForFunction(()=>document.getElementById('draft-input').value==='');
    await outgoing.getByText('发送中',{exact:true}).waitFor();
    await input(a).fill('第二句正在写');await peer('第二句正在写');assert.equal(await input(a).evaluate(n=>n===window.continuousInput),true);
    release();await count(1);await outgoing.waitFor({state:'hidden'});
    assert.equal(await outgoing.textContent(),'');
    assert.ok(Math.abs(await input(a).evaluate(node=>node.getBoundingClientRect().top)-idleY)<1);
    await peer('第二句正在写');assert.equal(await input(a).inputValue(),'第二句正在写');
  });
  await check('顺序队列不锁住第三句，快速双击不会重复提交',async()=>{
    hold=true;await send(a).click();await input(a).fill('第三句进入队列');await send(a).click();await input(a).fill('第四句仍在起草');await peer('第四句仍在起草');release();const rows=await count(3);assert.deepEqual(rows.map(r=>r.text),['第一句已经提交','第二句正在写','第三句进入队列']);await peer('第四句仍在起草');
    await send(a).dblclick({delay:30});await count(4);assert.equal(await input(a).inputValue(),'');assert.equal(await a.locator('#chat-next:not([hidden])').count(),0);
  });
  await check('未确认的旧句独立重试，复用标识且不吞掉新草稿',async()=>{
    unknown=true;await input(a).fill('需要重试的句子');await send(a).click();await a.locator('[data-chat="retry-sentence"]').waitFor();const id=submitted.at(-1).clientMessageId;await input(a).fill('重试期间的新稿');await a.locator('[data-chat="retry-sentence"]').click();await count(5);assert.equal(submitted.at(-1).clientMessageId,id);assert.equal(await input(a).inputValue(),'重试期间的新稿');await peer('重试期间的新稿');
  });
  await check('明确失败后主动编辑，先保存新稿，重发后恢复原草稿',async()=>{
    reject=true;await input(a).fill('被明确拒绝的句子');await send(a).click();await a.locator('[data-chat="edit-sentence"]').waitFor();await input(a).fill('暂存的新草稿');await a.locator('[data-chat="edit-sentence"]').click();assert.equal(await input(a).inputValue(),'被明确拒绝的句子');await input(a).fill('修正后的句子');await send(a).click();await count(6);assert.equal(await input(a).inputValue(),'暂存的新草稿');await peer('暂存的新草稿');
  });
  await check('多行、空行和组合表情完整显示，上翻暂停跟随，点新内容回到输入位置',async()=>{
    const lines='第一行\n第二行\n第三行\n第四行👩🏽‍💻\n第五行\n第六行\n第七行\n第八行\n第九行\n第十行\n';await input(a).fill(lines);await peer(lines);await b.waitForTimeout(130);
    const scroller=b.locator('#chat-peer-scroll');assert.ok(await scroller.evaluate(n=>n.scrollHeight>n.clientHeight));await scroller.evaluate(n=>{n.scrollTop=0;n.dispatchEvent(new Event('scroll'));});
    await input(a).fill(lines+'第十一行');await peer(lines+'第十一行');await b.locator('#chat-new-peer').waitFor({state:'visible'});assert.ok(await scroller.evaluate(n=>n.scrollTop<2));await b.locator('#chat-new-peer').click();await b.waitForTimeout(100);assert.ok(await scroller.evaluate(n=>n.scrollTop>20));
    assert.equal(await b.locator('[data-chat="expand-peer"]').count(),0);await b.screenshot({path:resolve(output,'multiline-reading.png')});
  });
  await check('中文组合输入不泄露拼音，发送后新稿不继承标记，键盘焦点仍在输入框',async()=>{
    await input(a).fill('确认前的汉字');await peer('确认前的汉字');await input(a).evaluate(n=>{n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));n.value+='wo xiang ni';n.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));});await a.waitForTimeout(160);assert.equal(await b.locator('#peer-text').textContent(),'确认前的汉字');await input(a).evaluate(n=>{n.value='确认后的汉字';n.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'汉字'}));});await peer('确认后的汉字');await send(a).click();await count(7);assert.equal(await input(a).inputValue(),'');assert.equal(await input(a).evaluate(n=>document.activeElement===n),true);assert.equal(await a.locator('#draft-mirror .text-mark').count(),0);
  });
  await check('窄屏与键盘高度下没有横向溢出，输入和发送按钮始终可用',async()=>{
    for(const [width,height]of[[320,430],[390,500],[430,900]]){await a.setViewportSize({width,height});await input(a).fill('新稿\n第二行\n第三行');const r=await a.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,input:document.getElementById('draft-input').getBoundingClientRect().height,bottom:document.getElementById('send-button').getBoundingClientRect().bottom,height:innerHeight}));assert.ok(r.scroll<=r.width+1,JSON.stringify(r));assert.ok(r.input>=24,JSON.stringify(r));assert.ok(r.bottom<=r.height+1,JSON.stringify(r));}await a.screenshot({path:resolve(output,'continuous-editor.png')});
  });
  assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors},null,2));
}catch(error){console.error(error);process.exitCode=1;errors.push(error.stack);await a?.screenshot({path:resolve(output,'failure-a.png')}).catch(()=>{});await b?.screenshot({path:resolve(output,'failure-b.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{release?.();await browser?.close();await app?.close();}
