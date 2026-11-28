import { chatNavigate } from './chat-navigation-qa.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createQaReport } from './qa-harness.mjs';

const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || `artifacts/quote-reveal/${Date.now()}`);
const results = [], errors = [], observations = [], contexts = [];
const report = await createQaReport(resolve(output,'report.json'), { results, errors });
let app, browser, origin, a, b, aa, bb, room;
async function api(path, account, body) {
  const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;
}
async function record(name, operation) {
  report.setStep(name);
  try { await operation(); results.push({name,passed:true}); console.log('PASS '+name); }
  catch(error){results.push({name,passed:false,error:error.stack});process.exitCode=1;console.error('FAIL '+name+'\n'+error.stack);await b?.screenshot({path:resolve(output,`failure-${results.length}.png`)}).catch(()=>{});}
  await report.write('running',{observations});
}
async function client(account) {
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'no-preference'});contexts.push(context);
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/events')page.clientId=url.searchParams.get('clientId');});
  await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),account.token);
  await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator('#chat-search').waitFor();await page.locator('[data-connection-label][data-connected="true"]').waitFor();
  await page.locator(`[data-action="open-conversation"][data-id="${room.id}"]`).click();await page.locator('#draft-input').waitFor();return page;
}
async function together(){await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();await b.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();}
async function liveEffect(id='doodle-hug') { await api(`/conversations/${room.id}/live-reaction`,aa,{clientId:a.clientId,emoji:id});await b.locator('.quote-reveal img').waitFor(); }
async function clearByHistory() { await chatNavigate(b, 'show-history');await b.locator('#history-surface').waitFor();assert.equal(await b.locator('.quote-reveal').count(),0);await chatNavigate(b, 'back-live');await together(); }
try {
  await mkdir(output,{recursive:true});app=await createApp({dbPath:':memory:'});const address=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${address.port}`;
  aa=await api('/auth/register',null,{username:'quote_sender',nickname:'小月',password:'quote-test-2026'});bb=await api('/auth/register',null,{username:'quote_recipient',nickname:'小云',password:'quote-test-2026'});
  room=await api('/rooms',aa,{privacyVersion:1,});await api('/rooms/join',bb,{privacyVersion:1,inviteCode:room.inviteCode});
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true});
  a=await client(aa);b=await client(bb);await together();
  await record('真实网页预览与正式发送接入双方柔光圈，接收者草稿和焦点不变',async()=>{
    await b.locator('#draft-input').fill('我在这里');await b.locator('#draft-input').evaluate(n=>{n.focus();n.setSelectionRange(2,2);});
    await a.locator('[data-chat="emoji"]').click();await a.locator('[data-chat="category"][data-category="doodle"]').click();await a.locator('[data-chat="sticker-preview"][data-sticker="doodle-hug"]').click();await a.locator('[data-chat="attach-sticker"]').click();await a.locator('#send-button').click();
    await b.locator('#self-panel .quote-reveal').waitFor();await a.locator('#peer-panel .quote-reveal').waitFor();
    const preserved=await b.locator('#draft-input').evaluate(n=>({text:n.value,start:n.selectionStart,end:n.selectionEnd,focused:document.activeElement===n}));assert.deepEqual(preserved,{text:'我在这里',start:2,end:2,focused:true});
    assert.equal((await api(`/conversations/${room.id}/messages`,aa)).messages.length,1);
    const geometry=await b.evaluate(()=>{const panel=document.querySelector('#self-panel'),input=document.querySelector('#draft-input'),effect=document.querySelector('.quote-reveal');return{panel:panel.getBoundingClientRect().toJSON(),input:input.getBoundingClientRect().toJSON(),effect:effect.getBoundingClientRect().toJSON(),compact:effect.classList.contains('is-compact')};});observations.push({geometry});
  });
  await record('850ms原地清晰、随后750ms单次柔光，2.2秒停留与550ms淡出',async()=>{
    const timing=await b.evaluate(()=>{
      const node=document.querySelector('.quote-reveal'),img=node.querySelector('img'),ring=node.querySelector('i');
      const animations=document.getAnimations().filter(a=>node.contains(a.effect?.target));animations.forEach(a=>a.pause());
      const image=animations.find(a=>a.effect.target===img),halo=animations.find(a=>a.effect.target===ring);
      const points=[0,400,850,1225,1600,3050,3500].map(time=>{animations.forEach(a=>a.currentTime=time);const style=getComputedStyle(img),rs=getComputedStyle(ring);return{time,opacity:Number(style.opacity),blur:style.filter,transform:style.transform,halo:Number(rs.opacity),rect:img.getBoundingClientRect().toJSON()};});
      return{imageTiming:image.effect.getTiming(),ringTiming:halo.effect.getTiming(),frames:image.effect.getKeyframes(),points};
    });
    observations.push({timing});assert.equal(timing.imageTiming.duration,3600);assert.equal(timing.ringTiming.delay,850);assert.equal(timing.ringTiming.duration,750);
    assert.ok(timing.points[0].opacity===0&&timing.points[1].opacity>0&&timing.points[1].opacity<1);assert.equal(timing.points[2].opacity,1);assert.ok(['none','blur(0px)'].includes(timing.points[2].blur));assert.equal(timing.points[2].halo,0);assert.ok(timing.points[3].halo>.6);assert.equal(timing.points[4].halo,0);assert.equal(timing.points[5].opacity,1);assert.ok(timing.points[6].opacity<.2);
    assert.ok(timing.frames.every(f=>!String(f.transform).includes('translate')));
    await b.evaluate(()=>{const n=document.querySelector('.quote-reveal');document.getAnimations().filter(a=>n.contains(a.effect?.target)).forEach(a=>a.currentTime=1225);});
    await b.screenshot({path:resolve(output,'recipient-doodle-halo.png')});
    try {
      // Mobile keyboards may resize only VisualViewport, without window.resize.
      await b.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>440});visualViewport.dispatchEvent(new Event('resize'));});
      await b.locator('.quote-reveal.is-compact').waitFor();
    } finally { await b.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));}); }
    await clearByHistory();
    assert.equal(await b.locator('.quote-reveal').count(),0,'history return replayed old effect');
  });
  await record('此刻送出不增加历史，重复心意合并×2，不重启渐显',async()=>{
    const count=(await api(`/conversations/${room.id}/messages`,aa)).messages.length;
    await liveEffect();await b.evaluate(()=>{window.__oldReveal=document.querySelector('.quote-reveal');window.__oldRevealAnimations=document.getAnimations().filter(a=>window.__oldReveal.contains(a.effect?.target));});
    await b.waitForTimeout(1250);await liveEffect();await b.locator('.quote-reveal-count').filter({hasText:'×2'}).waitFor();
    assert.equal(await b.evaluate(()=>window.__oldReveal===document.querySelector('.quote-reveal')),true);assert.equal((await api(`/conversations/${room.id}/messages`,aa)).messages.length,count);
    await b.waitForTimeout(1250);await liveEffect('doodle-thanks');await b.locator('.quote-reveal img[src$="doodle-thanks.png"]').waitFor();
    assert.equal(await b.locator('.quote-reveal').count(),1);assert.equal(await b.evaluate(()=>window.__oldRevealAnimations.every(a=>a.playState==='idle')),true);await clearByHistory();
  });
  await record('长草稿和键盘紧凑空间使用角落提示，输入可点击且无横向溢出',async()=>{
    await b.setViewportSize({width:320,height:440});await b.locator('#draft-input').fill('正在输入的文字。'.repeat(60));await b.locator('#draft-input').focus();await b.waitForTimeout(1250);await liveEffect('doodle-listening');await b.locator('.quote-reveal.is-compact').waitFor();
    const safe=await b.evaluate(()=>{const input=document.querySelector('#draft-input'),r=input.getBoundingClientRect(),node=document.querySelector('.quote-reveal'),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{focused:document.activeElement===input,hit:hit===input,pointerEvents:getComputedStyle(node).pointerEvents,overflow:document.documentElement.scrollWidth>innerWidth};});assert.deepEqual(safe,{focused:true,hit:true,pointerEvents:'none',overflow:false});
    await b.screenshot({path:resolve(output,'compact-keyboard-halo.png')});await clearByHistory();await b.setViewportSize({width:390,height:844});await b.locator('#draft-input').fill('');
  });
  await record('减少动态仅淡显，关闭动画立即清理当前效果',async()=>{
    await b.emulateMedia({reducedMotion:'reduce'});await b.waitForFunction(()=>document.body.dataset.motion==='off');await b.waitForTimeout(1250);await liveEffect('doodle-cuddle');
    const reduced=await b.evaluate(()=>{const n=document.querySelector('.quote-reveal'),animations=document.getAnimations().filter(a=>n.contains(a.effect?.target));return animations.map(a=>({target:a.effect.target.tagName,timing:a.effect.getTiming(),frames:a.effect.getKeyframes()}));});observations.push({reduced});
    const image=reduced.find(a=>a.target==='IMG');assert.equal(image.timing.duration,3100);assert.ok(image.frames.every(f=>f.filter==='none'&&['none','scale(1)'].includes(f.transform)));
    await clearByHistory();await b.emulateMedia({reducedMotion:'no-preference'});await b.waitForTimeout(1250);await liveEffect();await b.emulateMedia({reducedMotion:'reduce'});await b.waitForFunction(()=>document.querySelectorAll('.quote-reveal').length===0);
  });
  await record('页面后台、离开、掉线均清理，不在恢复和历史重放',async()=>{
    await b.emulateMedia({reducedMotion:'no-preference'});await b.waitForTimeout(1250);await liveEffect();
    await b.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});assert.equal(await b.locator('.quote-reveal').count(),0);
    await b.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await together();await b.waitForTimeout(1250);await liveEffect();
    await b.context().setOffline(true);await b.waitForFunction(()=>document.querySelectorAll('.quote-reveal').length===0);await b.context().setOffline(false);await together();assert.equal(await b.locator('.quote-reveal').count(),0);
    await b.waitForTimeout(1250);await liveEffect();await chatNavigate(b, 'back-home');assert.equal(await b.locator('.quote-reveal').count(),0);
  });
  await record('装饰层同一事件重复投递只出现一次且最多两个目标',async()=>{
    const checked=await a.evaluate(async()=>{
      const {StickerReveal}=await import('/sticker-reveal.js');const controller=new StickerReveal({motion:{sync:()=>true},escape:value=>value});const one=document.querySelector('#peer-panel'),two=document.querySelector('#self-panel');
      controller.show({root:one,stickerId:'jelly-hug',source:'小月',eventId:'unit-1'});controller.show({root:one,stickerId:'jelly-hug',source:'小月',eventId:'unit-1'});
      const count=controller.slots.get(one).count;controller.show({root:two,stickerId:'doodle-hug',source:'小云',eventId:'unit-2'});const size=controller.slots.size;controller.clear();return{count,size,remaining:controller.slots.size};
    });assert.deepEqual(checked,{count:1,size:2,remaining:0});
  });
  await record('无未捕获浏览器异常',async()=>assert.deepEqual(errors,[]));
} catch(error){process.exitCode=1;errors.push(error.stack);console.error(error);}
finally {
  for(const c of contexts)await c.close();await browser?.close();await app?.close();report.complete();await report.write(process.exitCode?'failed':'passed',{observations,notes:'Actual Chromium Web UI and real isolated HTTP/SSE. No physical phone feature test. Animation timings inspected from browser animations; not a hardware frame-rate benchmark.'});
}
