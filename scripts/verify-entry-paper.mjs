import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {createQaReport,holdFirstResponse} from './qa-harness.mjs';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/entry-paper/browser');
await mkdir(output,{recursive:true});
const results=[],errors=[],contexts=new Set();
const report=await createQaReport(resolve(output,'verification.json'),{results,errors});
let service,browser,origin;
function observe(){
  window.entryFrames=[];
  const begun=performance.now();
  const frame=()=>{
    const layer=document.querySelector('#brand-splash'),word=layer?.querySelector('.splash-wordmark');
    const box=word?.getBoundingClientRect();
    window.entryFrames.push({at:performance.now()-begun,phase:layer?.dataset.phase||'finished',elapsed:Number(layer?.dataset.elapsed||0),
      travel:Number(layer?.dataset.travel||0),shift:Number(layer?.dataset.shift||0),opacity:layer?Number(getComputedStyle(layer).opacity):0,
      word:box?{x:box.x,y:box.y,width:box.width,height:box.height}:null,
      quotes:['splash-quote-one','splash-quote-two'].map(id=>document.getElementById(id)?.getAttribute('transform')),
      animations:document.getAnimations().filter(a=>a.effect?.target?.isConnected).map(a=>({
        target:a.effect.target.className?.baseVal??a.effect.target.className,
        frames:a.effect.getKeyframes().map(f=>({opacity:f.opacity,transform:f.transform}))
      }))});
    if(performance.now()-begun<10000)requestAnimationFrame(frame);
  };requestAnimationFrame(frame);
}
async function client({size={width:390,height:844},reducedMotion='no-preference',token,video=false}={}){
  const context=await browser.newContext({viewport:size,reducedMotion,locale:'zh-CN',...(video?{recordVideo:{dir:resolve(output,'video'),size}}:{})});
  contexts.add(context);await context.addInitScript(observe);
  if(token)await context.addInitScript(value=>sessionStorage.setItem('chat-ing:single:token',value),token);
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));return page;
}
async function close(page){const context=page.context();await context.close();contexts.delete(context);}
async function finished(page){await page.locator('#brand-splash').waitFor({state:'detached'});}
async function shot(page,name){await page.screenshot({path:resolve(output,`${name}.png`)});}
async function record(name,run){report.setStep(name);const detail=await run();results.push({name,passed:true,...(detail?{detail}:{})});await report.write('running');console.log(`PASS ${name}`);}
async function api(path,body,token){const r=await fetch(`${origin}/api${path}`,{method:token?'PATCH':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});assert.ok(r.ok);return(await r.json()).data;}

try{
  service=await createApp({dbPath:':memory:'});const {port}=await service.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
  const account=await api('/auth/register',{username:'entry_motion',password:'password123',nickname:'动效验证'});
  await record('原尺寸图标、双引号拉伸、底部字标升至真实登录页左上角',async()=>{
    const page=await client({video:true}),video=page.video();await page.goto(origin,{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('#brand-slogan').count(),0);
    await page.waitForFunction(()=>Number(document.querySelector('#brand-splash')?.dataset.elapsed)>1300);
    const initial=await page.locator('.splash-icon').boundingBox();assert.ok(Math.abs(initial.width-140.4)<1);await shot(page,'01-large-icon');
    await page.waitForFunction(()=>Number(document.querySelector('#brand-splash')?.dataset.travel)>.3);await shot(page,'02-wordmark-travel');
    await finished(page);await shot(page,'03-login');
    const frames=await page.evaluate(()=>window.entryFrames),live=frames.filter(f=>f.word);
    assert.ok(live.some(f=>f.shift>1&&f.shift<14));
    for(const index of [0,1])assert.ok(new Set(live.map(f=>f.quotes[index])).size>8);
    const traveling=live.filter(f=>f.travel>0&&f.travel<1);assert.ok(traveling.length>12);
    assert.ok(traveling[0].word.y>traveling.at(-1).word.y+300);
    const end=live.findLast(f=>f.travel===1),target=await page.locator('.auth-brand img').boundingBox();
    for(const key of ['x','y','width','height'])assert.ok(Math.abs(end.word[key]-target[key])<1,`${key} landing drift`);
    assert.ok(live.some(f=>f.phase==='entering'&&f.opacity>0&&f.opacity<1));
    assert.ok(live.at(-1).elapsed>=3850&&live.at(-1).elapsed<4300);
    await writeFile(resolve(output,'startup-timeline.json'),JSON.stringify(frames,null,2));
    await close(page);await video.saveAs(resolve(output,'startup.webm'));
  });
  await record('登录成功前只在按钮内反馈，成功后表单退出、消息页轻入，失败保持原表单',async()=>{
    const page=await client();await page.goto(origin);await finished(page);
    const brandBefore=await page.locator('.auth-brand img').evaluate(el=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
    await page.getByLabel('账号',{exact:true}).fill('entry_motion');await page.getByLabel('密码',{exact:true}).fill('password123');
    const held=await holdFirstResponse(page,'**/api/auth/login');
    try{
      await page.locator('#auth-submit').click();await held.held();
      assert.equal(await page.locator('.auth-body').evaluate(el=>getComputedStyle(el).opacity),'1');
      assert.equal(await page.locator('#chat-search').count(),0);assert.ok(await page.locator('.auth-submit-working').isVisible());
      assert.equal(await page.locator('#auth-submit').isDisabled(),true);await shot(page,'04-login-waiting');
      await held.release();await page.locator('#chat-search').waitFor();
      const brandAfter=await(await page.waitForFunction(()=>{const r=document.querySelector('.home-wordmark')?.getBoundingClientRect();return r?.width>0?{x:r.x,y:r.y,width:r.width,height:r.height}:false;})).jsonValue();
      for(const key of ['x','y','width','height'])assert.ok(Math.abs(brandBefore[key]-brandAfter[key])<1,`login brand ${key} drift`);
      await page.waitForFunction(()=>window.entryFrames.some(f=>f.animations.some(a=>String(a.target).includes('messages-page'))));
      const frames=await page.evaluate(()=>window.entryFrames);
      assert.ok(frames.some(f=>f.animations.some(a=>a.target==='auth-body'&&a.frames.some(k=>k.transform==='translateY(-6px)'))));
      assert.ok(frames.some(f=>f.animations.some(a=>String(a.target).includes('messages-page')&&a.frames.some(k=>k.transform==='translateY(6px)'))));
      assert.ok(!frames.some(f=>f.animations.some(a=>String(a.target).includes('home-wordmark'))));
      await page.waitForFunction(()=>!document.getAnimations().some(a=>String(a.effect?.target?.className).includes('messages-page')));await shot(page,'05-home');
    }finally{await held.dispose();await close(page);}
    const failure=await client({reducedMotion:'reduce'});await failure.goto(origin);await finished(failure);
    await failure.getByLabel('账号',{exact:true}).fill('entry_motion');await failure.getByLabel('密码',{exact:true}).fill('wrongpass123');
    await failure.locator('#auth-submit').click();await failure.waitForFunction(()=>document.querySelector('#auth-error')?.textContent);
    assert.equal(await failure.locator('.auth-body').evaluate(el=>getComputedStyle(el).opacity),'1');assert.equal(await failure.locator('#chat-search').count(),0);await close(failure);
  });
  await record('减少动态和关闭账号动画都不播放登录位移，启动层可按时退出',async()=>{
    const page=await client({reducedMotion:'reduce'});await page.goto(origin);await finished(page);
    const frames=await page.evaluate(()=>window.entryFrames);assert.ok(frames.filter(f=>f.word).every(f=>f.travel===0&&f.shift===0));
    assert.ok(frames.find(f=>f.phase==='finished'&&f.at>100)?.at<1200);await close(page);
    await api('/me',{animations:false},account.token);
    const disabled=await client({reducedMotion:'reduce'});await disabled.goto(origin);await finished(disabled);await disabled.emulateMedia({reducedMotion:'no-preference'});
    await disabled.getByLabel('账号',{exact:true}).fill('entry_motion');await disabled.getByLabel('密码',{exact:true}).fill('password123');
    await disabled.locator('#auth-submit').click();await disabled.locator('#chat-search').waitFor();
    assert.equal(await disabled.locator('body').getAttribute('data-motion'),'off');
    const observed=await disabled.evaluate(()=>window.entryFrames);assert.ok(!observed.some(f=>f.animations.some(a=>a.target==='auth-body')));await close(disabled);
  });
  await record('320px、键盘短屏与桌面均保持原图标比例并可进入表单',async()=>{
    for(const size of [{width:320,height:568},{width:390,height:420},{width:1280,height:800}]){
      const page=await client({size,reducedMotion:'reduce'});await page.goto(origin,{waitUntil:'domcontentloaded'});
      const layout=await page.locator('#brand-splash').evaluate(el=>{const a=el.querySelector('.splash-icon').getBoundingClientRect(),b=el.getBoundingClientRect();return {icon:a.width,expected:Math.min(160,b.width*.36,b.height*.20),scroll:document.documentElement.scrollWidth,width:innerWidth};});
      assert.ok(Math.abs(layout.icon-layout.expected)<1);assert.ok(layout.scroll<=layout.width+1);await finished(page);await close(page);
    }
  });
  await record('慢网恢复会话与图像加载失败不会卡住启动层或清除凭据',async()=>{
    const page=await client({token:account.token,reducedMotion:'reduce'});await page.route('**/typair-wordmark.svg',route=>route.abort());
    const held=await holdFirstResponse(page,'**/api/me');
    try{
      await page.goto(origin);await held.held();await finished(page);
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('chat-ing:single:token')),account.token);
      await held.release();await page.locator('#chat-search').waitFor();assert.equal(await page.locator('#brand-splash').count(),0);
    }finally{await held.dispose();await close(page);}
  });
  await record('页面隐藏结束启动，返回后与登录注册切换均不重播',async()=>{
    const page=await client();await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>dispatchEvent(new Event('pagehide')));await finished(page);
    await page.evaluate(()=>dispatchEvent(new Event('pageshow')));
    await page.locator('[data-mode="register"]').click();assert.equal(await page.locator('.auth-heading').count(),0);
    assert.ok(!(await page.locator('.auth-page').textContent()).includes('从一句你好开始'));await page.locator('.auth-back').click();
    assert.equal(await page.locator('.auth-heading').textContent(),'你好，幸会。');assert.equal(await page.locator('#brand-splash').count(),0);await close(page);
  });
  await record('启动和登录没有未处理的 JavaScript 异常',async()=>assert.deepEqual(errors,[]));
}catch(error){results.push({name:report.currentStep,passed:false,error:error.stack});console.error(error);process.exitCode=1;}
finally{await Promise.allSettled([...contexts].map(c=>c.close()));await browser?.close();await service?.close();report.complete();await report.write(process.exitCode?'failed':'passed',{limitations:['浏览器动画与原生控制器验证不能替代真机帧率和系统键盘验收。']});}
