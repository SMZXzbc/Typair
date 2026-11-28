import assert from'node:assert/strict';import{mkdir,writeFile}from'node:fs/promises';import{resolve}from'node:path';import{createApp}from'../server/app.mjs';import{browserRuntime}from'./browser-runtime.mjs';import{chatNavigate}from'./chat-navigation-qa.mjs';
import {LEGAL_VERSION} from '../server/legal.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/emotion-play/20261018/browser');await mkdir(output,{recursive:true});const results=[],errors=[],contexts=[];let app,browser,a,b,base,aa,bb,room;
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function api(path,user,body,status=200){const r=await fetch(base+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(user?{Authorization:'Bearer '+user.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j.data;}
async function client(user){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  contexts.push(ctx);
  const page=await ctx.newPage();page.setDefaultTimeout(6000);page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({token,version})=>{
    sessionStorage.setItem('chat-ing:single:token',token);
    localStorage.setItem('typair:legal-consent',JSON.stringify({policyVersion:version,termsVersion:version,ageBand:'adult',privacy:true,terms:true,acceptedAt:new Date().toISOString()}));
  },{token:user.token,version:LEGAL_VERSION});
  await page.goto(base);await page.locator('#brand-splash').waitFor({state:'detached'});
  await page.locator(`[data-action=open-conversation][data-id="${room.id}"]`).click();
  await page.locator('#draft-input').waitFor();return page;
}
async function settle(page){await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.playState==='running'&&a.effect.getTiming().iterations!==Infinity&&a.effect.getTiming().duration<400).map(a=>a.finished.catch(()=>{})));});}
async function send(page,id){await page.locator('[data-chat=emoji]').click();await page.locator(`[data-chat=category][data-category="${id.startsWith('jelly-')?'jelly':'doodle'}"]`).click();await page.locator(`.chat-sticker-grid [data-chat=sticker-preview][data-sticker="${id}"]`).click();await page.locator('[data-chat=direct-sticker]').click();}
async function touch(cdp,type,x,y){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:/End|Cancel/.test(type)?[]:[{x,y,id:1}]});}
async function backLive(page){await chatNavigate(page,'show-history');await chatNavigate(page,'back-live');}
try{app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');base='http://127.0.0.1:'+port;aa=await api('/auth/register',null,{username:'emotion_alpha',nickname:'小曾',password:'password123'},201);bb=await api('/auth/register',null,{username:'emotion_bravo',nickname:'大曾',password:'password123'},201);const req=await api('/friends/requests',aa,{userId:bb.user.id});await api(`/friends/requests/${req.id}/accept`,bb,{});room=await api('/conversations/friend',aa,{userId:bb.user.id});const runtime=browserRuntime();browser=await runtime.chromium.launch({headless:true,executablePath:runtime.executablePath});a=await client(aa);b=await client(bb);await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
await check('面板只有果冻和涂鸦，预览直接送出保留双方实时草稿',async()=>{
  await a.locator('#draft-input').fill('我在这里写，你在那边看。');await b.locator('#draft-input').fill('我也还没说完');
  await a.locator('#draft-input').blur();await b.locator('#draft-input').blur();
  await a.locator('[data-chat=emoji]').click();
  const picker=a.locator('#emoji-tray');
  assert.deepEqual(await picker.locator('.chat-picker-tabs button').allTextContents(),['软糯果冻','手绘涂鸦','收起']);
  assert.equal(await picker.locator('input,.chat-sticker-quick').count(),0);
  assert.equal(await picker.locator('[data-sticker]').count(),24);
  assert.equal(await picker.locator('[data-sticker^=jelly-]').count(),24);
  await picker.getByRole('button',{name:'手绘涂鸦',exact:true}).click();
  assert.equal(await picker.locator('[data-sticker^=doodle-]').count(),24);
  assert.equal(await picker.locator('[data-category=doodle]').getAttribute('aria-pressed'),'true');
  await picker.getByRole('button',{name:'软糯果冻',exact:true}).click();
  assert.equal(await picker.locator('[data-sticker^=jelly-]').count(),24);
  await a.screenshot({path:resolve(output,'01-sticker-packs.png')});
  await picker.locator('[data-sticker="jelly-hug"]').click();await a.locator('[data-chat=direct-sticker]').click();
  await b.locator('.quote-reveal img[role=button]').waitFor();
  assert.equal(await a.locator('#draft-input').inputValue(),'我在这里写，你在那边看。');
  assert.equal(await b.locator('#draft-input').inputValue(),'我也还没说完');
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM chat_sticker_interactions WHERE action='catch'").get().n,0);
});
await check('真正点按才显示已接住，长按可按弧线回送且历史只保留一张',async()=>{const img=b.locator('.quote-reveal img[role=button]');await img.click();await a.locator('.quote-reveal-label').filter({hasText:'已接住'}).waitFor();assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM chat_sticker_interactions WHERE action='catch'").get().n,1);const cdp=await b.context().newCDPSession(b),r=await img.boundingBox();await touch(cdp,'touchStart',r.x+r.width/2,r.y+r.height/2);await b.locator('.quote-drag-ghost').waitFor();const target=await b.locator('#peer-panel').boundingBox();for(let i=1;i<=16;i++){const t=i/16;await touch(cdp,'touchMove',r.x+r.width/2+(target.x+target.width*.7-r.x-r.width/2)*t+Math.sin(Math.PI*t)*35,r.y+r.height/2+(target.y+target.height*.6-r.y-r.height/2)*t);}await touch(cdp,'touchEnd');await a.locator('.quote-flight').waitFor();await a.screenshot({path:resolve(output,'02-return-flight.png')});await a.waitForTimeout(120);assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n,1);assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM chat_sticker_interactions WHERE action='return'").get().n,1);});
await check('连续送出与拖入自己区域不挤压对方，按钮和输入保持可用',async()=>{await a.waitForTimeout(2200);const cdp=await a.context().newCDPSession(a);await a.locator('[data-chat=emoji]').click();await settle(a);const source=a.locator('.chat-sticker-grid [data-sticker="jelly-happy"]');await source.scrollIntoViewIfNeeded();const r=await source.boundingBox();await touch(cdp,'touchStart',r.x+r.width/2,r.y+r.height/2);await a.locator('.quote-drag-ghost').waitFor();await a.waitForTimeout(200);const before=await a.locator('#peer-panel').boundingBox(),own=await a.locator('#self-panel').boundingBox();await touch(cdp,'touchMove',own.x+own.width*.5,own.y+own.height*.55);const during=await a.locator('#peer-panel').boundingBox();assert.ok(Math.abs(before.height-during.height)<2,JSON.stringify({before,during}));await a.screenshot({path:resolve(output,'03-safe-landing.png')});await touch(cdp,'touchEnd');await a.locator('[data-chat=emoji]').click();await a.locator('.chat-sticker-grid').waitFor();await a.locator('[data-chat=close-picker]').click();await a.locator('#draft-input').fill('动画时仍可继续写');await a.locator('#draft-input').blur();await b.locator('#peer-text').filter({hasText:'动画时仍可继续写'}).waitFor();});
await check('同时送来同一情绪，实际轨迹相遇才出现轻碰反馈',async()=>{await a.waitForTimeout(2200);const trail=[{x:.1,y:.8},{x:.5,y:.5},{x:.9,y:.2}],other=[{x:.9,y:.8},{x:.5,y:.5},{x:.1,y:.2}];await Promise.all([api('/conversations/'+room.id+'/messages',aa,{text:'',stickerId:'jelly-ok',placement:{x:.7,y:.6,target:'recipient',trail},clientMessageId:crypto.randomUUID()},201),api('/conversations/'+room.id+'/messages',bb,{text:'',stickerId:'jelly-ok',placement:{x:.3,y:.6,target:'recipient',trail:other},clientMessageId:crypto.randomUUID()},201)]);await a.locator('.quote-meet-spark').first().waitFor();await a.screenshot({path:resolve(output,'04-simultaneous-meeting.png')});});
await check('文字占满时使用留白角落，历史回看不会重播表情',async()=>{await a.waitForTimeout(2200);await b.locator('#draft-input').fill('先把很长的一段话写在这里。'.repeat(30));await b.locator('#draft-input').blur();await send(a,'doodle-hug');await b.locator('.quote-reveal.is-compact').waitFor();await b.screenshot({path:resolve(output,'04-full-paper-corner.png')});await backLive(b);assert.equal(await b.locator('.quote-reveal').count(),0);});
await check('减弱动画模式使用短暂渐显，表情轻触感可关闭',async()=>{await a.waitForTimeout(2200);await b.emulateMedia({reducedMotion:'reduce'});await a.locator('[data-chat=pen]').click();await a.locator('[data-chat=writing-settings]').click();await a.locator('[data-chat=sticker-haptics]').click();await a.locator('[data-chat=sticker-haptics]').filter({hasText:'已关闭'}).waitFor();await a.locator('[data-chat=close-chat-modal]').click();await send(a,'jelly-goodnight');await b.locator('.quote-reveal').waitFor();assert.equal(await b.locator('.quote-flight').count(),0);await b.waitForTimeout(1500);assert.equal(await b.locator('.quote-reveal').count(),0);});
await check('320宽度无横向溢出，所有表情按钮可用',async()=>{await a.setViewportSize({width:320,height:700});await a.locator('[data-chat=emoji]').click();await settle(a);assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await a.screenshot({path:resolve(output,'05-narrow-picker.png')});});
assert.deepEqual(errors,[]);results.push({name:'无未捕获浏览器异常',passed:true});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors,scope:'Isolated real HTTP/SSE, two Chromium touch clients; native OS drag and haptic hardware await user verification.'},null,2));}
catch(e){process.exitCode=1;console.error(e);errors.push(e.stack);await a?.screenshot({path:resolve(output,'failure.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{for(const c of contexts)await c.close();await browser?.close();await app?.close();}
